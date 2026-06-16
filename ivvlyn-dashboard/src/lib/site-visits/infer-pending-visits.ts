import { hasFirmVisitSchedule } from "@/lib/leads/score-from-messages";
import {
  parseProjectFromChat,
  parseVisitScheduleFromChat,
  type ChatLine,
} from "@/lib/site-visits/parse-visit-from-chat";

export type InferredSiteVisitInput = {
  lead_id: string;
  lead_uuid: string;
  name: string | null;
  phone: string | null;
  stage: string | null;
  status: string | null;
  project_name: string | null;
  chat: ChatLine[];
  reference_iso?: string | null;
};

export type InferredSiteVisitRow = {
  id: string;
  lead_id: string;
  lead_name: string | null;
  lead_phone: string | null;
  project_name: string | null;
  scheduled_at: string;
  status: string | null;
  maps_link: string | null;
  created_at: string;
  completed_at: string | null;
  lead_rating: number | null;
  reschedule_count: number | null;
  reschedule_history: [];
  no_show_message_sent: boolean | null;
  inferred: true;
};

function chatHasFirmBookedSlot(chat: ChatLine[]): boolean {
  for (const m of chat) {
    const isLead = m.direction === "inbound" || m.sender_type === "lead";
    if (!isLead) continue;
    if (hasFirmVisitSchedule(String(m.message_body ?? ""))) return true;
  }
  return false;
}

/** Only infer when stage is booked in CRM or customer gave a firm day+time (not soft “ek-do din”). */
export function shouldInferSiteVisit(
  lead: Pick<InferredSiteVisitInput, "lead_id" | "stage" | "chat">,
  existingVisitLeadIds: Set<string>,
): boolean {
  if (existingVisitLeadIds.has(lead.lead_id)) return false;
  const stage = String(lead.stage ?? "").toLowerCase();
  if (stage === "site_visit_booked") return true;
  return chatHasFirmBookedSlot(lead.chat);
}

export function buildInferredSiteVisits(
  leads: InferredSiteVisitInput[],
  existingVisitLeadIds: Set<string>,
  mapLinkForProject?: (name: string | null) => string | null,
): InferredSiteVisitRow[] {
  const out: InferredSiteVisitRow[] = [];

  for (const lead of leads) {
    if (!shouldInferSiteVisit(lead, existingVisitLeadIds)) continue;

    const scheduled = parseVisitScheduleFromChat(lead.chat, lead.reference_iso ?? undefined);
    if (!scheduled) continue;

    const project =
      lead.project_name?.trim() ||
      parseProjectFromChat(lead.chat) ||
      null;

    out.push({
      id: `inferred:${lead.lead_id}`,
      lead_id: lead.lead_id,
      lead_name: lead.name,
      lead_phone: lead.phone,
      project_name: project,
      scheduled_at: scheduled.toISOString(),
      status: "booked",
      maps_link: mapLinkForProject?.(project) ?? null,
      created_at: lead.reference_iso ?? scheduled.toISOString(),
      completed_at: null,
      lead_rating: null,
      reschedule_count: 0,
      reschedule_history: [],
      no_show_message_sent: false,
      inferred: true,
    });
  }

  return out.sort(
    (a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime(),
  );
}
