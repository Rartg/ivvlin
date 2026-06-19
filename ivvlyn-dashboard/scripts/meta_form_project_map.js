/**
 * Meta Lead Form → SSP project resolution (shared n8n Code / send expressions).
 * Primary source of truth: Supabase projects.meta_form_ids (text[]).
 * This map is fallback when Supabase lookup is unavailable.
 */

/** form_id → { slug, display, formKind? } */
var META_FORM_PROJECT_MAP = {
  "1690312332388156": { slug: "singapore-miracle", display: "Singapore Miracle" },
  "1009602485346155": { slug: "singapore-one-street", display: "Singapore One Street" },
  "1636882207608779": { slug: "singapore-one-street", display: "Singapore One Street" },
  "1681127203135483": { slug: "the-grand-virasat", display: "The Grand Virasat" },
  "26991139973912878": { slug: "the-grand-riyasat", display: "The Grand Riyasat" },
  "1621185668972803": { slug: "oracle-city", display: "Singapore Oracle City" },
  "2444429542702159": { slug: "king-estate-maharaja", display: "King Estate Maharaja" },
  "1545979390490154": { slug: "brokers-form", display: "Brokers Form", formKind: "brokers" },
};

var SSP_GENERAL_PHONES = ["919644324000", "919644325000", "919644326000", "919644327000"];

function metaFormMapEntry(formId) {
  var id = String(formId || "").trim();
  if (!id) return null;
  var hit = META_FORM_PROJECT_MAP[id];
  if (hit) return hit;
  try {
    var raw = String(
      (typeof $env !== "undefined" && $env.META_FORM_PROJECT_MAP) || "",
    ).trim();
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && parsed[id]) return parsed[id];
    }
  } catch (e) {}
  return null;
}

function metaNormFieldName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function metaIsGarbageProjectHint(s) {
  var t = String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!t || t.length < 2) return true;
  if (
    /^(yes|no|true|false|y|n|ok|okay|na|n\/a|none|indore|city|shop|shops|flat|flats|showroom|showrooms|commercial|apartment|apartments|office|offices|retail|plot|plots|villa|villas|1bhk|2bhk|3bhk|4bhk|greater than|less than|above|below|broker|brokers)$/.test(
      t,
    )
  )
    return true;
  return false;
}

function metaFieldVal(fields, names) {
  var list = Array.isArray(fields) ? fields : [];
  var wants = (names || []).map(metaNormFieldName);
  for (var i = 0; i < list.length; i++) {
    var f = list[i] || {};
    var n = metaNormFieldName(f.name);
    for (var j = 0; j < wants.length; j++) {
      var want = wants[j];
      if (n === want || n.indexOf(want) >= 0 || want.indexOf(n) >= 0) {
        return String((f.values && f.values[0]) || "").trim();
      }
    }
  }
  return "";
}

function metaFieldsHaystack(fields) {
  var list = Array.isArray(fields) ? fields : [];
  return list
    .map(function (f) {
      var n = metaNormFieldName(f.name);
      var v = String((f.values && f.values[0]) || "").trim();
      return n + " " + v;
    })
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function metaExtractPropertyType(fields) {
  return metaFieldVal(fields, [
    "property type",
    "property_type",
    "what are you looking for",
    "what type",
    "looking for",
    "configuration",
    "unit type",
  ]);
}

function metaInferProjectFromFields(fields) {
  var hay = metaFieldsHaystack(fields);
  if (!hay) return "";
  if (/broker|channel\s*partner|dealer/.test(hay)) return "Brokers Form";
  if (/grand\s*riyasat|riyasat\s*mahal|\briyasat\b/.test(hay) && !/maharaja|king\s*estate/.test(hay))
    return "The Grand Riyasat";
  if (/king\s*estate|maharaja/.test(hay)) return "King Estate Maharaja";
  if (/navlakha/.test(hay) && /\b(shop|shops|commercial|showroom|office)\b/.test(hay))
    return "Singapore Miracle";
  if (/\bmiracle\b|navlakha/.test(hay)) return "Singapore Miracle";
  if (/marina/.test(hay) && !/miracle/.test(hay)) return "Singapore Marina";
  if (/one\s*street|onestreet|lig\s*square/.test(hay)) return "Singapore One Street";
  if (/\b(showroom|showrooms|shop|shops|commercial|office|offices|retail)\b/.test(hay))
    return "Singapore One Street";
  if (/grand\s*virasat|virasat|balya\s*kheda/.test(hay)) return "The Grand Virasat";
  if (/oracle/.test(hay)) return "Singapore Oracle City";
  if (/luxuria|gari\s*pipalya/.test(hay)) return "Luxuria";
  return "";
}

function metaResolveProjectFromLeadForm(formId, fields) {
  var mapped = metaFormMapEntry(formId);
  if (mapped && mapped.formKind === "brokers") return "Brokers Form";
  if (mapped && mapped.display) return String(mapped.display).trim();
  var projectRaw = metaFieldVal(fields, [
    "project",
    "property",
    "which project",
    "preferred_project",
    "project name",
    "project_name",
  ]);
  if (!metaIsGarbageProjectHint(projectRaw)) return projectRaw;
  var inferred = metaInferProjectFromFields(fields);
  if (inferred) return inferred;
  return "";
}

function metaResolveProjectSlugFromFormId(formId) {
  var mapped = metaFormMapEntry(formId);
  if (mapped && mapped.slug) return String(mapped.slug).trim();
  return "";
}

function metaIsBrokerFormId(formId) {
  var mapped = metaFormMapEntry(formId);
  return !!(mapped && mapped.formKind === "brokers");
}

function metaResolvePropertyInterest(fields, resolvedProject) {
  if (String(resolvedProject || "").toLowerCase().indexOf("broker") >= 0) return "Broker / Channel partner";
  var propType = metaExtractPropertyType(fields);
  if (propType && !metaIsGarbageProjectHint(propType)) return propType;
  var raw = metaFieldVal(fields, ["interested_in", "interested in", "property_interest"]);
  if (raw && !metaIsGarbageProjectHint(raw) && raw.toLowerCase() !== String(resolvedProject || "").toLowerCase())
    return raw;
  return resolvedProject || "";
}

function metaGeneralSalesPhone() {
  var fromEnv = String(
    (typeof $env !== "undefined" && ($env.SSP_GENERAL_SALES_PHONE || $env.SSP_SALES_PHONE)) || "",
  ).replace(/\D/g, "");
  if (fromEnv && fromEnv.length >= 10) return fromEnv.length === 10 ? "91" + fromEnv : fromEnv;
  return SSP_GENERAL_PHONES[0];
}
