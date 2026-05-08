import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import {
  buildLeadTakeoverPatch,
  syncLatestConversationTakeoverMetadata,
  updateLeadTakeoverByLeadId,
} from "@/lib/leads/takeover-patch";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase is not configured" }, { status: 500 });
    }

    const body = (await req.json().catch(() => null)) as {
      lead_ids?: string[];
      mode?: string;
      assigned_to?: string;
    } | null;

    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const { lead_ids, mode, assigned_to } = body;

    if (!lead_ids || !Array.isArray(lead_ids) || lead_ids.length === 0) {
      return NextResponse.json({ error: "lead_ids required" }, { status: 400 });
    }

    if (!mode || !["ai", "human"].includes(mode)) {
      return NextResponse.json({ error: "mode must be ai or human" }, { status: 400 });
    }

    const svc = createServiceRoleClient();
    if (!svc) {
      return NextResponse.json({ error: "Service role not configured" }, { status: 503 });
    }

    let updated = 0;
    const failed: string[] = [];
    for (const leadId of lead_ids) {
      const patch = buildLeadTakeoverPatch(mode as "ai" | "human", {
        ...(mode === "human" && assigned_to ? { assigned_to } : {}),
      });
      const result = await updateLeadTakeoverByLeadId(svc, leadId, patch);
      if (!result.ok) {
        failed.push(leadId);
        continue;
      }
      await syncLatestConversationTakeoverMetadata(svc, result.client_id, result.lead_id, mode as "ai" | "human");
      updated += 1;
    }

    return NextResponse.json({
      success: true,
      updated,
      failed,
      mode,
    });
  } catch (err) {
    console.error("Bulk mode route error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

