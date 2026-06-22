/**
 * Shared CTWA prefill matching for n8n Code nodes and unit tests.
 * Keep in sync with src/lib/automation/ctwa-allowlist.ts
 */

function normMsg(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\bhii+\b/g, "hi")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?,]+$/g, "");
}

function hashSlugsFromMsg(nt) {
  const out = [];
  const re = /#([a-z0-9][a-z0-9 _-]*)/gi;
  let m;
  while ((m = re.exec(nt))) {
    out.push(String(m[1]).toLowerCase().replace(/[^a-z0-9]/g, ""));
  }
  return out;
}

function ctwaSlugHit(nt, slug) {
  if (!slug) return false;
  const s = String(slug).toLowerCase();
  if (nt.includes("#" + s) || nt.endsWith(s)) return true;
  const norm = s.replace(/[^a-z0-9]/g, "");
  return hashSlugsFromMsg(nt).includes(norm);
}

function buildTemplates(cfg) {
  return (Array.isArray(cfg) ? cfg : []).map((p) => {
    const project = String(p.project || p || "").trim();
    const slug = String(p.slug || "").trim();
    const prefill = String(p.prefill || "").trim();
    const line = prefill || `Interested in ${project}, send me details #${slug}`;
    return { project, slug, template: normMsg(line) };
  });
}

function matchCtwaPrefill(text, cfg) {
  const templates = buildTemplates(cfg);
  const nt = normMsg(text);
  if (!nt) return null;

  for (const t of templates) {
    if (!t.project) continue;
    if (nt === t.template) return t;
    if (ctwaSlugHit(nt, t.slug)) return t;
    if (nt.includes("interested in") && nt.includes(normMsg(t.project))) return t;
  }

  if (/^(hi|hello|hey|namaste)\b/.test(nt) && nt.length <= 80) {
    for (const t of templates) {
      if (t.project && nt.includes(normMsg(t.project))) return t;
      if (t.slug && (nt.includes(t.slug) || ctwaSlugHit(nt, t.slug))) return t;
    }
  }

  return null;
}

function routeCtwaGate(text, cfg, { hasLead, vaaniManaged }) {
  const ctwaMatch = matchCtwaPrefill(text, cfg);
  if (ctwaMatch) {
    if (hasLead && vaaniManaged) {
      return { route: "incoming_reply", reason: "ctwa_reengagement_reply", match: ctwaMatch };
    }
    return {
      route: "lead_capture",
      reason: hasLead ? "ctwa_welcome_resend" : "ctwa_allowlist",
      match: ctwaMatch,
    };
  }
  if (hasLead && vaaniManaged) {
    return { route: "incoming_reply", reason: "existing_vaani_lead", match: null };
  }
  return { route: "silent", reason: "unknown_phone_not_ctwa", match: null };
}

module.exports = {
  normMsg,
  hashSlugsFromMsg,
  ctwaSlugHit,
  buildTemplates,
  matchCtwaPrefill,
  routeCtwaGate,
};
