import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { getClientProfileForUser } from "@/lib/inbox/assert-client-lead";
import { appendRescheduleHistory } from "@/lib/site-visits/reschedule-history";
import { triggerVisitAction, type VisitActionKind } from "@/lib/site-visits/trigger-visit-action";

type Body = {
  action?: VisitActionKind;
  scheduled_at?: string;
  send_message?: boolean;
};

const ALLOWED: VisitActionKind[] = ["no_show", "reschedule", "complete", "demo_no_show"];

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: visitId } = await ctx.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false, message: "Server error" }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid JSON" }, { status: 400 });
  }

  const action = body.action;
  if (!action || !ALLOWED.includes(action)) {
    return NextResponse.json({ ok: false, message: "Invalid action" }, { status: 400 });
  }

  if (action === "reschedule" && !body.scheduled_at?.trim()) {
    return NextResponse.json({ ok: false, message: "scheduled_at required for reschedule" }, { status: 400 });
  }

  const db = createServiceRoleClient() ?? supabase;
  const { data: visitRow } = await db
    .from("site_visits")
    .select("id, lead_id, client_id, status, scheduled_at, reschedule_count, reschedule_history")
    .eq("id", visitId)
    .eq("client_id", prof.clientId)
    .maybeSingle();

  if (!visitRow) {
    return NextResponse.json({ ok: false, message: "Visit not found" }, { status: 404 });
  }

  const visit = visitRow as {
    id: string;
    lead_id: string;
    status: string | null;
    scheduled_at: string;
    reschedule_count: number | null;
    reschedule_history: unknown;
  };

  const newAt = body.scheduled_at?.trim();

  // Persist reschedule immediately so refresh shows the correct slot (n8n webhook is async).
  if (action === "reschedule" && newAt) {
    const from = visit.scheduled_at;
    const count = (visit.reschedule_count ?? 0) + 1;
    const history = appendRescheduleHistory(visit.reschedule_history, from, newAt, "dashboard");
    const now = new Date().toISOString();

    const { error: visitErr } = await db
      .from("site_visits")
      .update({
        status: "confirmed",
        scheduled_at: newAt,
        rescheduled_at: now,
        reschedule_count: count,
        reschedule_history: history,
        no_show_message_sent: false,
        updated_at: now,
      })
      .eq("id", visitId);

    if (visitErr) {
      return NextResponse.json({ ok: false, message: visitErr.message }, { status: 500 });
    }

    await db
      .from("leads")
      .update({ stage: "site_visit_booked", next_follow_up: newAt, last_contact_at: now })
      .eq("lead_id", visit.lead_id);
  }

  const result = await triggerVisitAction({
    action,
    visit_id: visit.id,
    lead_id: visit.lead_id,
    scheduled_at: newAt,
    send_message: body.send_message,
  });

  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.error ?? "Action failed" }, { status: 502 });
  }

    return NextResponse.json({
    ok: true,
    action,
    visit_id: visit.id,
    scheduled_at: action === "reschedule" ? newAt : undefined,
    reschedule_count:
      action === "reschedule" ? (visit.reschedule_count ?? 0) + 1 : visit.reschedule_count ?? undefined,
    reschedule_history: action === "reschedule" && newAt
      ? appendRescheduleHistory(visit.reschedule_history, visit.scheduled_at, newAt, "dashboard")
      : undefined,
    message_sent: result.message_sent,
    message_preview: result.message_preview,
  });
}
