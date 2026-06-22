/**
 * CTWA budget resolution + brochure/video fallbacks (mirrors deploy-natural-vaani-reply Budget Matcher v7).
 */
const BROCHURE_FALLBACK = {
  "singapore-one-street": "https://drive.google.com/file/d/1Gz88lHK_hxLT-Jpguix61-j1F-0W5DYW/view",
  "singapore-marina": "https://drive.google.com/file/d/1ktab6kgQSJqD2nFhlKThlQB6p-j7m5YN/view",
  "singapore-miracle": "https://drive.google.com/file/d/194EzG_JfnEuXIE_kvYiuv3ZIwR5nc1Bh/view",
  "oracle-city": "https://drive.google.com/file/d/1BqGMkhemKuu92WTGIUao4Fbl4mOhjNvM/view",
  "the-grand-virasat": "https://drive.google.com/file/d/121pY5WL62w4yphKQXbSDdYYi6Aib1m-U/view",
  "the-grand-riyasat": "https://drive.google.com/file/d/10V0nb7mi9mnvGTpxEMPl3rkB1d-NQzUI/view",
  "king-estate-maharaja": "https://drive.google.com/file/d/1SRzOvboNKWzffp4hXt4gwPgC8s3nYqRJ/view",
  luxuria: "",
};

const VIDEO_FALLBACK = {
  "singapore-miracle": "https://youtu.be/-6t81PuwAYw",
  "singapore-marina": "https://youtu.be/vuPRnuMkPfw",
  "singapore-one-street": "https://youtu.be/NKRHTXwnvC0",
  "the-grand-virasat": "https://youtu.be/SlyFH5_Ywa8",
  "the-grand-riyasat": "https://youtu.be/NQK_E1APFAI",
  "oracle-city": "https://youtu.be/HVzU7ZxuI4M",
};

const PROJECT_HINTS = [
  [/navlakha|singapore\s*miracle|\bmiracle\b/i, "singapore-miracle"],
  [/oracle\s*city|singapore\s*oracle/i, "oracle-city"],
  [/grand\s*virasat|virasat/i, "the-grand-virasat"],
  [/grand\s*riyasat|riyasat\s*mahal|\briyasat\b/i, "the-grand-riyasat"],
  [/king\s*estate|maharaja/i, "king-estate-maharaja"],
  [/one\s*street|onestreet/i, "singapore-one-street"],
  [/singapore\s*marina|\bmarina\b/i, "singapore-marina"],
  [/luxuria/i, "luxuria"],
];

const CTWA_ROUTER_SLUG_MAP = {
  onestreet: "singapore-one-street",
  grandvirasat: "the-grand-virasat",
  marina: "singapore-marina",
  miracle: "singapore-miracle",
  luxuria: "luxuria",
  riyasatmahal: "the-grand-riyasat",
  maharaja: "king-estate-maharaja",
  oraclecity: "oracle-city",
};

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isGarbageProjectHint(s) {
  const t = norm(s);
  if (!t || t.length < 2) return true;
  if (/^(yes|no|shop|shops|flat|flats|indore|city)$/.test(t)) return true;
  return false;
}

function safeField(v) {
  return isGarbageProjectHint(v) ? "" : String(v || "").trim();
}

function slugFromCtwa(msg) {
  const m = String(msg || "").toLowerCase();
  const tagMap = {
    miracle: "singapore-miracle",
    marina: "singapore-marina",
    onestreet: "singapore-one-street",
    grandvirasat: "the-grand-virasat",
    virasat: "the-grand-virasat",
    grandriyasat: "the-grand-riyasat",
    riyasat: "the-grand-riyasat",
    riyasatmahal: "the-grand-riyasat",
    maharaja: "king-estate-maharaja",
    kingestatemaharaja: "king-estate-maharaja",
    oraclecity: "oracle-city",
    luxuria: "luxuria",
  };
  const hashRe = /#([a-z0-9][a-z0-9 _-]*)/gi;
  let hm;
  while ((hm = hashRe.exec(m))) {
    const tag = hm[1].replace(/[^a-z0-9]/g, "");
    if (tagMap[tag]) return tagMap[tag];
  }
  const ctwa = m.match(/interested in\s+([^,#.\n]+)/i);
  if (ctwa) {
    const chunk = norm(ctwa[1]);
    if (!isGarbageProjectHint(chunk)) {
      for (const [re, slug] of PROJECT_HINTS) {
        if (re.test(chunk)) return slug;
      }
    }
  }
  return "";
}

function projectBySlug(slug, projectList) {
  if (!slug) return null;
  const hit = projectList.find(
    (p) => norm(p.name) === slug || norm(p.name).includes(slug.replace(/-/g, " ")),
  );
  if (hit) return hit;
  if (BROCHURE_FALLBACK[slug]) {
    return {
      name: slug,
      display_name: slug.replace(/singapore-/g, "Singapore ").replace(/-/g, " "),
      brochure_url: BROCHURE_FALLBACK[slug],
      video_url: VIDEO_FALLBACK[slug] || "",
    };
  }
  return null;
}

function brochureUrl(p) {
  return String(p?.brochure_url || "").trim();
}

function videoUrl(p) {
  return String(p?.video_url || p?.video_url || "").trim();
}

function matchCtwaBudget(lead, projectList) {
  const leadMsgRaw = String(lead.message || lead.message_body || "").trim();
  const isCtwaLead =
    lead.ctwa_matched === true ||
    String(lead.ctwa_matched || "").toLowerCase() === "true" ||
    String(lead.source || lead.primary_source || "")
      .toLowerCase()
      .includes("ctwa");
  const routerCtwaSlug = String(lead.ctwa_project_slug || "").trim().toLowerCase();
  const adProject = isCtwaLead
    ? safeField(lead.ad_project) ||
      safeField(lead.project_interest) ||
      safeField(lead.project) ||
      ""
    : safeField(lead.ad_project) ||
      safeField(lead.project) ||
      safeField(lead.project_interest) ||
      safeField(lead.primary_project_name) ||
      "";

  let primaryProject = null;

  if (projectList.length > 0) {
    if (!primaryProject && routerCtwaSlug && CTWA_ROUTER_SLUG_MAP[routerCtwaSlug]) {
      primaryProject = projectBySlug(CTWA_ROUTER_SLUG_MAP[routerCtwaSlug], projectList);
    }
    if (!primaryProject) {
      const ctwaSlug = slugFromCtwa(leadMsgRaw);
      if (ctwaSlug) primaryProject = projectBySlug(ctwaSlug, projectList);
      if (!primaryProject && adProject) {
        const ap = norm(adProject);
        primaryProject = projectList.find((p) => {
          const pn = norm(p.name);
          const pd = norm(p.display_name);
          return pn.includes(ap) || pd.includes(ap) || ap.includes(pn) || ap.includes(pd);
        });
        if (!primaryProject) {
          for (const [re, slug] of PROJECT_HINTS) {
            if (!re.test(ap)) continue;
            primaryProject = projectBySlug(slug, projectList);
            if (primaryProject) break;
          }
        }
      }
    }
    const hasProjectSignal =
      !!routerCtwaSlug ||
      !!slugFromCtwa(leadMsgRaw) ||
      (isCtwaLead && !!adProject);
    if (!primaryProject && !hasProjectSignal && !isCtwaLead) {
      primaryProject = projectList.find((p) => p.is_primary) || projectList[0];
    }
  }

  const primarySlug = String(primaryProject?.name || "").trim().toLowerCase();
  let primaryBrochure = brochureUrl(primaryProject);
  if (!primaryBrochure && primarySlug && BROCHURE_FALLBACK[primarySlug]) {
    primaryBrochure = BROCHURE_FALLBACK[primarySlug];
  }
  let primaryVideo = videoUrl(primaryProject);
  if (!primaryVideo && primarySlug && VIDEO_FALLBACK[primarySlug]) {
    primaryVideo = VIDEO_FALLBACK[primarySlug];
  }

  return {
    primary_project: primaryProject,
    primary_brochure_url: primaryBrochure,
    primary_video_url: primaryVideo,
    primary_project_name:
      primaryProject?.display_name || primaryProject?.name || "",
  };
}

module.exports = {
  matchCtwaBudget,
  BROCHURE_FALLBACK,
  VIDEO_FALLBACK,
  CTWA_ROUTER_SLUG_MAP,
};
