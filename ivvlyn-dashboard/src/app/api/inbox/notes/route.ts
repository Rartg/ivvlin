import { NextResponse } from "next/server";
import { getClientProfileForUser } from "@/lib/inbox/assert-client-lead";
import { resolveLeadRef } from "@/lib/inbox/resolve-lead-ref";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  const url = new URL(req.url);
  const leadKey = url.searchParams.get("lead_id")?.trim() ?? "";
  if (!leadKey) return NextResponse.json({ ok: false, message: "lead_id required" }, { status: 400 });

  const leadRef = await resolveLeadRef(supabase, prof.clientId, leadKey);
  if (!leadRef) return NextResponse.json({ ok: false, message: "Not found" }, { status: 404 });

  const { data, error } = await supabase
    .from("inbox_notes")
    .select("id, created_at, body, author_user_id")
    .eq("client_id", prof.clientId)
    .eq("lead_id", leadRef.uuid)
    .order("created_at", { ascending: false })
    .limit(80);

  if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });

  const authorIds = [
    ...new Set(
      (data ?? [])
        .map((n) => (n as { author_user_id?: string }).author_user_id)
        .filter(Boolean) as string[],
    ),
  ];
  const nameById = new Map<string, string>();
  if (authorIds.length) {
    const { data: authors } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", authorIds);
    for (const a of authors ?? []) {
      const row = a as { id: string; full_name: string | null; email: string | null };
      nameById.set(row.id, row.full_name?.trim() || row.email?.trim() || "Team member");
    }
  }

  const notes = (data ?? []).map((n) => {
    const row = n as { author_user_id?: string; author_id?: string };
    const authorId = row.author_user_id ?? row.author_id ?? "";
    return {
      ...n,
      author_id: authorId,
      author_name: nameById.get(authorId) ?? "Team member",
    };
  });
  return NextResponse.json({ ok: true, notes, lead_uuid: leadRef.uuid });
}

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false }, { status: 401 });

  const prof = await getClientProfileForUser(supabase, userData.user.id);
  if ("error" in prof) return NextResponse.json({ ok: false, message: prof.error }, { status: prof.status });

  const body = (await req.json().catch(() => null)) as { lead_id?: string; body?: string } | null;
  const leadKey = String(body?.lead_id ?? "").trim();
  const text = String(body?.body ?? "").trim();
  if (!leadKey || !text) return NextResponse.json({ ok: false, message: "lead_id and body required" }, { status: 400 });

  const leadRef = await resolveLeadRef(supabase, prof.clientId, leadKey);
  if (!leadRef) return NextResponse.json({ ok: false, message: "Not found" }, { status: 404 });

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("inbox_notes")
    .insert({
      client_id: prof.clientId,
      lead_id: leadRef.uuid,
      author_user_id: userData.user.id,
      body: text,
      is_internal: true,
      updated_at: now,
    })
    .select("id, created_at, body, author_user_id")
    .single();

  if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  const row = data as { author_user_id?: string };
  const { data: author } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", userData.user.id)
    .maybeSingle();
  const authorRow = author as { full_name?: string | null; email?: string | null } | null;
  const author_name = authorRow?.full_name?.trim() || authorRow?.email?.trim() || "You";
  return NextResponse.json({
    ok: true,
    note: {
      ...data,
      author_id: row.author_user_id,
      author_name,
    },
  });
}
