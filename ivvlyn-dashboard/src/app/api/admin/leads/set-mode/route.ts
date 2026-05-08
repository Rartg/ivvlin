import { NextResponse } from "next/server";
import {
  buildLeadTakeoverPatch,
  syncLatestConversationTakeoverMetadata,
  updateLeadTakeoverByLeadId,
} from "@/lib/leads/takeover-patch";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export async function POST(req: Request) {
  const formData = await req.formData();
  const leadId = String(formData.get("leadId") ?? "");
  const mode = formData.get("mode");
  const redirectTo = String(formData.get("redirectTo") ?? "/admin/leads");

  if (!leadId || (mode !== "ai" && mode !== "human")) {
    return NextResponse.redirect(new URL(`${redirectTo}${redirectTo.includes("?") ? "&" : "?"}bulk=invalid`, req.url), 303);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(new URL(`${redirectTo}${redirectTo.includes("?") ? "&" : "?"}bulk=env`, req.url), 303);
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const session = sessionData.session;
  if (!session) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", session.user.id)
    .maybeSingle();
  const role = (profile as { role?: string | null } | null)?.role ?? "client";
  if (role !== "admin") {
    return NextResponse.redirect(new URL(`${redirectTo}${redirectTo.includes("?") ? "&" : "?"}bulk=forbidden`, req.url), 303);
  }

  const svc = createServiceRoleClient();
  if (!svc) {
    return NextResponse.redirect(new URL(`${redirectTo}${redirectTo.includes("?") ? "&" : "?"}bulk=error`, req.url), 303);
  }
  const patch = buildLeadTakeoverPatch(mode);
  const result = await updateLeadTakeoverByLeadId(svc, leadId, patch);
  if (!result.ok) {
    return NextResponse.redirect(new URL(`${redirectTo}${redirectTo.includes("?") ? "&" : "?"}bulk=error`, req.url), 303);
  }
  await syncLatestConversationTakeoverMetadata(svc, result.client_id, result.lead_id, mode);

  return NextResponse.redirect(new URL(`${redirectTo}${redirectTo.includes("?") ? "&" : "?"}bulk=ok_single`, req.url), 303);
}

