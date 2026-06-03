/** Shared phone + link helpers for demo (mirrors src/lib/whatsapp/wa-link.ts). */
(function (global) {
  function normalizeWaPhone(raw) {
    var cleaned = String(raw || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00A0]/g, "")
      .replace(/\D/g, "");
    if (!cleaned) return "";
    var m = cleaned.match(/([6-9]\d{9})$/);
    if (m) return "91" + m[1];
    if (cleaned.length === 10 && /^[6-9]/.test(cleaned)) return "91" + cleaned;
    if (cleaned.length === 11 && cleaned.charAt(0) === "0") {
      var rest = cleaned.slice(1);
      if (/^[6-9]\d{9}$/.test(rest)) return "91" + rest;
    }
    if (cleaned.length === 12 && /^91[6-9]\d{9}$/.test(cleaned)) return cleaned;
    return cleaned;
  }

  function isValidWaPhone(digits) {
    return /^91[6-9]\d{9}$/.test(digits);
  }

  function buildWaMeUrl(phone, message) {
    var number = normalizeWaPhone(phone);
    if (!isValidWaPhone(number)) return null;
    var base = "https://wa.me/" + number;
    var text = String(message || "").trim();
    return text ? base + "?text=" + encodeURIComponent(text) : base;
  }

  function buildWaApiUrl(phone, message) {
    var number = normalizeWaPhone(phone);
    if (!isValidWaPhone(number)) return null;
    var params = new URLSearchParams();
    params.set("phone", number);
    var text = String(message || "").trim();
    if (text) params.set("text", text);
    return "https://api.whatsapp.com/send?" + params.toString();
  }

  function openWhatsAppFromDemo(phone, message) {
    var waMe = buildWaMeUrl(phone, message);
    var apiUrl = buildWaApiUrl(phone, message);
    if (!waMe) return { ok: false, error: "invalid_phone" };

    var payload = { url: waMe, waMeUrl: waMe, apiUrl: apiUrl || waMe };
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "vaani:open-whatsapp", payload: payload }, window.location.origin);
        return { ok: true, via: "parent" };
      }
    } catch (_) {
      /* cross-origin guard */
    }

    var anchor = document.createElement("a");
    anchor.href = waMe;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return { ok: true, via: "anchor" };
  }

  global.VaaniWaOpen = {
    normalizeWaPhone: normalizeWaPhone,
    isValidWaPhone: isValidWaPhone,
    buildWaMeUrl: buildWaMeUrl,
    openWhatsAppFromDemo: openWhatsAppFromDemo,
  };
})(typeof window !== "undefined" ? window : globalThis);
