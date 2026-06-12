import type { Channel, Lead, LeadStage, LeadStatus } from "@/lib/types";

type LeadRow = Record<string, unknown>;

function asChannel(v: unknown): Channel {
  const c = String(v ?? "whatsapp").toLowerCase();
  if (c === "instagram" || c === "facebook" || c === "sms" || c === "email" || c === "whatsapp") return c;
  return "whatsapp";
}

function asLeadStatus(v: unknown): LeadStatus {
  const s = String(v ?? "new").toLowerCase();
  if (["new", "hot", "warm", "cold", "lost", "closed"].includes(s)) return s as LeadStatus;
  return "new";
}

function asLeadStage(v: unknown): LeadStage {
  const s = String(v ?? "new").toLowerCase();
  const ok = [
    "new",
    "contacted",
    "qualified",
    "visit_scheduled",
    "visited",
    "negotiating",
    "closed_won",
    "closed_lost",
    "site_visit_booked",
    "site_visit_completed",
    "site_visit_no_show",
    "visit_time_collected",
    "visit_day_collected",
    "visit_push",
    "budget_received",
    "configuration_sent",
  ];
  if (ok.includes(s)) return s as LeadStage;
  return "new";
}

/** Map a `public.leads` row to the dashboard `Lead` shape (live schema uses `primary_source`, `last_contact_at`, etc.). */
export function mapDbLeadRowToLead(r: LeadRow, clientId: string): Lead {
  const ch = asChannel(r.channel);
  const nextFu = r.next_follow_up ? String(r.next_follow_up) : null;
  return {
    id: String(r.id ?? ""),
    created_at: String(r.created_at ?? new Date().toISOString()),
    client_id: clientId,
    lead_id: String(r.lead_id ?? ""),
    name: (r.name as string) ?? null,
    phone: (r.phone as string) ?? null,
    email: (r.email as string) ?? null,
    source: (r.primary_source as string) ?? (r.sources as string) ?? null,
    channel: ch,
    instagram_psid: (r.instagram_psid as string) ?? null,
    instagram_username: null,
    preferred_channel: ch,
    message: (r.message as string) ?? null,
    budget: (r.budget as string) ?? null,
    bhk_preference: (r.bhk_preference as string) ?? null,
    location_preference: (r.location_preference as string) ?? null,
    score: typeof r.score === "number" ? r.score : r.score != null ? Number(r.score) : null,
    status: asLeadStatus(r.status),
    stage: asLeadStage(r.stage),
    mode: String(r.mode).toLowerCase() === "human" ? "human" : "ai",
    dnd: Boolean(r.dnd),
    preferred_lang: (r.preferred_lang as string) ?? null,
    follow_up_step: typeof r.follow_up_step === "number" ? r.follow_up_step : Number(r.follow_up_step ?? 0),
    follow_up_paused: Boolean(r.follow_up_paused),
    assigned_to: (r.assigned_to as string) ?? null,
    last_reply_at: (r.last_reply_at as string) ?? null,
    last_contact: (r.last_contact_at as string) ?? null,
    visit_date: nextFu ? nextFu.slice(0, 10) : null,
    visit_time: nextFu && nextFu.length > 10 ? nextFu.slice(11, 16) : null,
    property_interest: (r.property_interest as string) ?? null,
    all_sources: (r.sources as string) ?? null,
    owner_summary: null,
    urgency: null,
    intent: null,
    assigned_to_user_id: null,
    inbox_status: null,
    last_customer_message_at: null,
    last_agent_response_at: null,
  };
}
