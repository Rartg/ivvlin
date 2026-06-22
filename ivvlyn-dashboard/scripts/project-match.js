/**
 * Shared SSP project matching for n8n Code nodes and unit tests.
 * Avoids assigning is_primary (Marina) when CRM fields are junk like "yes".
 */

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const GARBAGE_PROJECT =
  /^(yes|no|true|false|y|n|ok|okay|na|n\/a|none|nil|any|interested|property|properties|commercial|residential|shop|shops|flat|flats|indore|city|lead|form|details)$/;

function isGarbageProjectHint(s) {
  const t = norm(s);
  if (!t || t.length < 2) return true;
  if (GARBAGE_PROJECT.test(t)) return true;
  if (/^interested in (yes|no|shop|shops)$/.test(t)) return true;
  return false;
}

function safeField(v) {
  return isGarbageProjectHint(v) ? "" : String(v || "").trim();
}

const SLUG_MAP = {
  miracle: "singapore-miracle",
  marina: "singapore-marina",
  onestreet: "singapore-one-street",
  grandvirasat: "the-grand-virasat",
  virasat: "the-grand-virasat",
  grandriyasat: "the-grand-riyasat",
  riyasat: "the-grand-riyasat",
  riyasatmahal: "the-grand-riyasat",
  kingestatemaharaja: "king-estate-maharaja",
  maharaja: "king-estate-maharaja",
  oraclecity: "oracle-city",
  luxuria: "luxuria",
};

const PROJECT_HINTS = [
  [/navlakha|singapore\s*miracle|\bmiracle\b/i, "singapore-miracle"],
  [/grand\s*virasat|\bvirasat\b/i, "the-grand-virasat"],
  [/grand\s*riyasat|\briyasat\b/i, "the-grand-riyasat"],
  [/king\s*estate|maharaja/i, "king-estate-maharaja"],
  [/one\s*street|onestreet/i, "singapore-one-street"],
  [/singapore\s*marina|\bmarina\b/i, "singapore-marina"],
  [/luxuria/i, "luxuria"],
  [/oracle/i, "oracle-city"],
];

function slugFromHash(msg) {
  const re = /#([a-z0-9][a-z0-9 _-]*)/gi;
  let m;
  while ((m = re.exec(String(msg || "")))) {
    const tag = m[1].toLowerCase().replace(/[^a-z0-9]/g, "");
    const slug = SLUG_MAP[tag];
    if (slug) return slug;
  }
  return "";
}

function slugFromInterestedIn(msg) {
  const im = String(msg || "").match(/interested in\s+([^,#.\n]+)/i);
  if (!im) return "";
  const chunk = norm(im[1]);
  if (isGarbageProjectHint(chunk)) return "";
  for (const [re, slug] of PROJECT_HINTS) {
    if (re.test(chunk)) return slug;
  }
  return "";
}

function collectProjectHay(lead, extraHay) {
  const parts = [
    lead?.message,
    lead?.message_body,
    lead?.text,
    lead?.thread_transcript,
    lead?.thread_hay,
    extraHay,
  ];
  const safe = [
    safeField(lead?.primary_project_name),
    safeField(lead?.ad_project),
    safeField(lead?.property_interest),
    safeField(lead?.project),
    safeField(lead?.visit_project_name),
  ];
  return norm([...parts, ...safe].filter(Boolean).join(" "));
}

function inferCommercialMiracle(hay) {
  if (!hay) return "";
  const hasShop = /\b(shop|shops|showroom|commercial|retail|office)\b/.test(hay);
  const hasNavlakha = /navlakha/.test(hay);
  const hasMarina = /marina/.test(hay) && !/miracle/.test(hay);
  const hasMiracle = /miracle|navlakha/.test(hay);
  if (hasMiracle) return "singapore-miracle";
  if (hasNavlakha && hasShop && !hasMarina) return "singapore-miracle";
  return "";
}

function inferSlugFromHay(hay) {
  if (!hay) return "";
  for (const [re, slug] of PROJECT_HINTS) {
    if (re.test(hay)) return slug;
  }
  return inferCommercialMiracle(hay);
}

function findBySlug(list, slug) {
  if (!slug || !list?.length) return null;
  const want = String(slug).toLowerCase().trim();
  const wantSpaced = want.replace(/-/g, " ");
  return (
    list.find((x) => {
      const name = String(x?.name || "").toLowerCase().trim();
      const dn = norm(x?.display_name || "");
      return name === want || dn === wantSpaced || norm(name) === wantSpaced;
    }) || null
  );
}

function hasProjectSignal(hay, rawMsg) {
  if (slugFromHash(rawMsg) || slugFromHash(hay)) return true;
  if (slugFromInterestedIn(rawMsg) || slugFromInterestedIn(hay)) return true;
  if (inferCommercialMiracle(hay)) return true;
  return PROJECT_HINTS.some(([re]) => re.test(hay));
}

function crmProjectFieldsAreGarbage(lead) {
  const fields = [
    lead?.primary_project_name,
    lead?.property_interest,
    lead?.ad_project,
    lead?.project,
  ];
  const anySet = fields.some((f) => String(f || "").trim());
  if (!anySet) return false;
  return fields.every((f) => isGarbageProjectHint(f));
}

function matchProject(list, lead, extraHay) {
  const rawMsg = String(lead?.message || lead?.message_body || lead?.text || "").trim();
  const hay = collectProjectHay(lead, extraHay);

  const hashSlug = slugFromHash(rawMsg) || slugFromHash(hay);
  if (hashSlug) {
    const p = findBySlug(list, hashSlug);
    if (p) return p;
  }

  const ctwaSlug = slugFromInterestedIn(rawMsg) || slugFromInterestedIn(hay);
  if (ctwaSlug) {
    const p = findBySlug(list, ctwaSlug);
    if (p) return p;
  }

  const commercialSlug = inferCommercialMiracle(hay);
  if (commercialSlug) {
    const p = findBySlug(list, commercialSlug);
    if (p) return p;
  }

  if (hay && list?.length) {
    const hit = list.find((p) => {
      if (!p) return false;
      const pn = norm(p.name);
      const pd = norm(p.display_name);
      if (isGarbageProjectHint(pd) || isGarbageProjectHint(pn)) return false;
      return (
        hay.includes(pd) ||
        hay.includes(pn) ||
        pd.includes(hay) ||
        pn.includes(hay) ||
        (pd && hay.includes(pd.split(" ").slice(-2).join(" ")))
      );
    });
    if (hit) return hit;

    for (const [re, slug] of PROJECT_HINTS) {
      if (!re.test(hay)) continue;
      const p = findBySlug(list, slug);
      if (p) return p;
    }
  }

  if (!hasProjectSignal(hay, rawMsg)) {
    if (crmProjectFieldsAreGarbage(lead)) {
      return null;
    }
    const src = String(lead?.primary_source || lead?.source || "").toLowerCase();
    if (src.includes("meta_lead_form")) {
      return null;
    }
    return list.find((p) => p && p.is_primary) || list[0] || null;
  }
  return null;
}

function inferProjectFromMetaFieldData(fields) {
  const list = Array.isArray(fields) ? fields : [];
  const hay = norm(
    list
      .map((f) => {
        const n = String(f?.name || "")
          .toLowerCase()
          .replace(/[_-]+/g, " ");
        const v = String((f?.values && f.values[0]) || "").trim();
        return n + " " + v;
      })
      .join(" "),
  );
  if (!hay) return "";
  const slug = inferSlugFromHay(hay);
  if (!slug) return "";
  return (
    {
      "singapore-miracle": "Singapore Miracle",
      "singapore-marina": "Singapore Marina",
      "singapore-one-street": "Singapore One Street",
      "the-grand-virasat": "The Grand Virasat",
      "the-grand-riyasat": "The Grand Riyasat",
      "king-estate-maharaja": "King Estate Maharaja",
      "oracle-city": "Singapore Oracle City",
      luxuria: "Luxuria",
    }[slug] || ""
  );
}

/** Map slug → canonical display when Supabase list is unavailable (reply guard). */
const SSP_DISPLAY_BY_SLUG = {
  "singapore-miracle": "Singapore Miracle",
  "singapore-marina": "Singapore Marina",
  "singapore-one-street": "Singapore One Street",
  "the-grand-virasat": "The Grand Virasat",
  "the-grand-riyasat": "The Grand Riyasat",
  "king-estate-maharaja": "King Estate Maharaja",
  "oracle-city": "Singapore Oracle City",
  luxuria: "Luxuria",
  "brokers-form": "Brokers Form",
};

const SSP_SALESPERSON_BY_SLUG = {
  "the-grand-virasat": { name: "Sunita", phone: "919644325000" },
  "the-grand-riyasat": { name: "Anil Sindhiya", phone: "919893412663" },
  "king-estate-maharaja": { name: "Kamal Rathore", phone: "917471106617" },
  "singapore-one-street": { name: "Priyanka", phone: "917471144333" },
  "singapore-miracle": { name: "Nayan Vagrecha", phone: "917471185956" },
  "singapore-marina": { name: "Pooja Joshi", phone: "917471170193" },
  "oracle-city": { name: "Nandan Kumar", phone: "917471173293" },
  luxuria: { name: "Dinesh", phone: "919644327000" },
  "brokers-form": { name: "Pooja Joshi", phone: "917471170193" },
};

function alignLeadSalespersonWithThread(lead, text, threadNorm) {
  const hay = norm([text, threadNorm, lead?.message_body, lead?.message].join("\n"));
  const slug = inferSlugFromHay(hay);
  if (!slug || !SSP_SALESPERSON_BY_SLUG[slug]) return lead || {};

  const expected = SSP_SALESPERSON_BY_SLUG[slug];
  const current = String(lead?.primary_salesperson_phone || "").replace(/\D/g, "");
  const expectedTail = expected.phone.slice(-10);
  if (current.endsWith(expectedTail)) return lead || {};

  return {
    ...(lead || {}),
    primary_salesperson_name: expected.name,
    primary_salesperson_phone: expected.phone,
    salesperson_phone: expected.phone,
    assigned_to: expected.name,
    primary_project_name: SSP_DISPLAY_BY_SLUG[slug] || lead?.primary_project_name || "",
  };
}

function swapWrongSalespersonPhonesInText(text, lead) {
  let t = String(text || "");
  const tail = String(lead?.primary_salesperson_phone || "")
    .replace(/\D/g, "")
    .slice(-10);
  const name = String(lead?.primary_salesperson_name || "").trim();
  const display = tail ? "+91 " + tail.slice(0, 5) + " " + tail.slice(5) : "";
  if (!tail || !name || !display) return t;

  const wrongTails = Object.values(SSP_SALESPERSON_BY_SLUG)
    .map((s) => s.phone.slice(-10))
    .filter((x) => x !== tail);

  for (const wrong of wrongTails) {
    const spaced = wrong.slice(0, 5) + " " + wrong.slice(5);
    const patterns = [
      new RegExp(`\\+91\\s*${wrong.slice(0, 5)}\\s*${wrong.slice(5)}`, "gi"),
      new RegExp(`\\+91\\s*${spaced}`, "gi"),
      new RegExp(wrong, "g"),
    ];
    for (const re of patterns) {
      if (re.test(t)) t = t.replace(re, display);
    }
    const wrongSp = Object.values(SSP_SALESPERSON_BY_SLUG).find((s) => s.phone.endsWith(wrong));
    if (wrongSp && new RegExp(wrongSp.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t)) {
      t = t.replace(new RegExp(wrongSp.name, "gi"), name);
    }
  }
  return t.trim();
}

if (typeof module !== "undefined") {
  module.exports = {
    norm,
    isGarbageProjectHint,
    collectProjectHay,
    matchProject,
    inferProjectFromMetaFieldData,
    inferSlugFromHay,
    alignLeadSalespersonWithThread,
    swapWrongSalespersonPhonesInText,
    PROJECT_HINTS,
    SSP_SALESPERSON_BY_SLUG,
  };
}
