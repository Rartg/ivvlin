/** Shared CTWA → canonical SSP project display name (used in n8n Code nodes). */
function resolveCtwaProjectDisplay(lead) {
  const msg = String((lead && (lead.message || lead.message_body || lead.text)) || "").trim();
  const hintRaw = String(
    (lead && (lead.primary_project_name || lead.property_interest || lead.ad_project)) || "",
  ).trim();
  const low = msg.toLowerCase();
  const isGarbage = (s) => {
    const t = String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    return !t || /^(yes|no|shop|shops|flat|flats|indore|city)$/.test(t);
  };
  const hint = isGarbage(hintRaw) ? "" : hintRaw;
  const slugMap = {
    miracle: "Singapore Miracle",
    marina: "Singapore Marina",
    onestreet: "Singapore One Street",
    grandvirasat: "The Grand Virasat",
    virasat: "The Grand Virasat",
    grandriyasat: "The Grand Riyasat",
    riyasat: "The Grand Riyasat",
    riyasatmahal: "The Grand Riyasat",
    kingestatemaharaja: "King Estate Maharaja",
    maharaja: "King Estate Maharaja",
    oraclecity: "Singapore Oracle City",
    luxuria: "Luxuria",
  };
  const hashRe = /#([a-z0-9][a-z0-9 _-]*)/gi;
  let hash;
  while ((hash = hashRe.exec(low))) {
    const tag = hash[1].replace(/[^a-z0-9]/g, "");
    if (slugMap[tag]) return slugMap[tag];
  }
  const im = low.match(/(?:interested|intrested)\s+in\s+([^,#.\n]+)/i);
  if (im) {
    const chunk = im[1].trim().toLowerCase();
    if (!isGarbage(chunk)) {
      if (chunk.includes("one street") || chunk.includes("onestreet")) return "Singapore One Street";
      if (
        chunk.includes("riyasat mahal") ||
        chunk.includes("grand riyasat") ||
        (chunk.includes("riyasat") && !chunk.includes("virasat"))
      )
        return "The Grand Riyasat";
      if (chunk.includes("king estate") || chunk.includes("maharaja")) return "King Estate Maharaja";
      if (chunk.includes("grand virasat") || chunk.includes("virasat")) return "The Grand Virasat";
      if (chunk.includes("oracle")) return "Singapore Oracle City";
      if (chunk.includes("marina")) return "Singapore Marina";
      if (chunk.includes("miracle")) return "Singapore Miracle";
      if (chunk.includes("luxuria")) return "Luxuria";
    }
  }
  if (/grand\s*riyasat|\briyasat\b/.test(low) && !/maharaja|king\s*estate|virasat/.test(low))
    return "The Grand Riyasat";
  if (/king\s*estate|maharaja/.test(low)) return "King Estate Maharaja";
  if (/grand\s*virasat|\bvirasat\b/.test(low)) return "The Grand Virasat";
  if (/oracle\s*city|\boracle\b/.test(low)) return "Singapore Oracle City";
  if (/one\s*street|onestreet|\blig\b/.test(low)) return "Singapore One Street";
  if (/navlakha/.test(low) && /\b(shop|shops|commercial)\b/.test(low)) return "Singapore Miracle";
  if (/\bmiracle\b|navlakha/.test(low)) return "Singapore Miracle";
  if (hint) {
    const h = hint.toLowerCase();
    if (h.includes("miracle")) return "Singapore Miracle";
    if (h.includes("marina")) return "Singapore Marina";
    if (h.includes("one street") || h.includes("onestreet")) return "Singapore One Street";
    if (h.includes("grand riyasat") || (h.includes("riyasat") && !h.includes("virasat")))
      return "The Grand Riyasat";
    if (h.includes("king estate") || h.includes("maharaja")) return "King Estate Maharaja";
    if (h.includes("grand virasat") || h.includes("virasat")) return "The Grand Virasat";
    if (h.includes("oracle")) return "Singapore Oracle City";
    if (h.includes("luxuria")) return "Luxuria";
    return hint;
  }
  return "";
}
