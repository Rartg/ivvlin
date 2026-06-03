(function () {
  const modeButtons = Array.from(document.querySelectorAll(".mode-btn"));
  const leadFormPanel = document.getElementById("leadFormPanel");
  const whatsappPanel = document.getElementById("whatsappPanel");
  const leadForm = document.getElementById("leadForm");
  const openLeadFormBtn = document.getElementById("openLeadForm");
  const openWhatsappBtn = document.getElementById("openWhatsapp");
  const outputBox = document.getElementById("leadOutput");
  const emptyState = document.getElementById("emptyState");
  const replyBox = document.getElementById("replyBox");
  const statusBadge = document.getElementById("leadStatus");

  const waNumberInput = document.getElementById("waNumber");
  const waProjectInput = document.getElementById("waProject");
  const waTextInput = document.getElementById("waText");

  const DEMO_API_BASE =
    window.VAANI_DEMO_API_BASE ||
    window.location.origin;

  function setMode(mode) {
    modeButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.mode === mode));
    const isForm = mode === "form";
    leadFormPanel.classList.toggle("hidden", !isForm);
    whatsappPanel.classList.toggle("hidden", isForm);
  }

  function setStatus(text, kind) {
    statusBadge.textContent = text;
    statusBadge.classList.remove("status-ok", "status-warn", "status-wait");
    if (kind === "ok") statusBadge.classList.add("status-ok");
    else if (kind === "warn") statusBadge.classList.add("status-warn");
    else statusBadge.classList.add("status-wait");
  }

  function renderPayload(title, payload) {
    emptyState.classList.add("hidden");
    outputBox.classList.remove("hidden");
    outputBox.innerHTML = "<strong>" + title + "</strong><pre>" + JSON.stringify(payload, null, 2) + "</pre>";
  }

  async function postCapture(payload) {
    const res = await fetch(DEMO_API_BASE + "/api/demo/live-capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(function () {
      return { ok: false, error: "Invalid JSON response" };
    });
    return { ok: res.ok && data.ok, status: res.status, data: data };
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", function () {
      setMode(btn.dataset.mode === "whatsapp" ? "whatsapp" : "form");
    });
  });

  openLeadFormBtn.addEventListener("click", function () {
    setMode("form");
    leadFormPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  waProjectInput.addEventListener("change", function () {
    waTextInput.value =
      "Hi, I am interested in " +
      waProjectInput.value +
      ". Please share brochure and site visit details.";
  });

  leadForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    setStatus("Sending", "wait");
    replyBox.classList.add("hidden");

    const formData = new FormData(leadForm);
    const payload = {
      mode: "meta_form",
      source: "meta_ads_demo_form",
      full_name: String(formData.get("full_name") || "").trim(),
      phone_number: String(formData.get("phone_number") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      project: String(formData.get("project") || "").trim(),
      budget: String(formData.get("budget") || "").trim(),
      purpose: String(formData.get("purpose") || "").trim(),
      site_visit_plan: String(formData.get("site_visit_plan") || "").trim(),
      message_text:
        "Hi, I submitted Meta form for " +
        String(formData.get("project") || "").trim() +
        ". Please share details.",
      whatsapp_number: String(waNumberInput.value || "").trim(),
    };

    try {
      const out = await postCapture(payload);
      renderPayload("Lead sent to Vaani flow", out.data);
      if (out.ok) {
        setStatus("Captured", "ok");
        replyBox.classList.remove("hidden");
        replyBox.textContent =
          "Lead captured successfully. It is now in client portal inbox and ready for Vaani follow-up.";
      } else {
        setStatus("Failed", "warn");
        replyBox.classList.remove("hidden");
        replyBox.textContent = "Capture failed: " + (out.data.error || "Unknown error");
      }
    } catch (err) {
      setStatus("Failed", "warn");
      replyBox.classList.remove("hidden");
      replyBox.textContent = "Network error: " + (err && err.message ? err.message : "unknown");
    }
  });

  openWhatsappBtn.addEventListener("click", async function () {
    setStatus("Opening WhatsApp", "wait");
    replyBox.classList.add("hidden");

    const project = String(waProjectInput.value || "").trim();
    const text = String(waTextInput.value || "").trim();
    const wa = window.VaaniWaOpen;
    const number = wa ? wa.normalizeWaPhone(waNumberInput.value || "") : "";
    const waLink = wa ? wa.buildWaMeUrl(number, text) : null;

    if (!waLink) {
      setStatus("Invalid number", "warn");
      replyBox.classList.remove("hidden");
      replyBox.textContent =
        "Enter a valid India WhatsApp number (10-digit mobile or 91XXXXXXXXXX). Example: 916265447844.";
      return;
    }

    const payload = {
      mode: "ctwa_click",
      source: "ctwa_demo_button",
      full_name: "CTWA Demo Visitor",
      phone_number: "9999999999",
      project: project,
      message_text: text,
      whatsapp_number: number,
    };

    try {
      const out = await postCapture(payload);
      renderPayload("CTWA click captured", { request: payload, response: out.data, open_link: waLink });
      if (out.ok) {
        setStatus("Captured", "ok");
      } else {
        setStatus("Partial", "warn");
      }
    } catch (_) {
      setStatus("Partial", "warn");
    }

    if (wa && wa.openWhatsAppFromDemo) {
      wa.openWhatsAppFromDemo(number, text);
    } else {
      window.open(waLink, "_blank", "noopener,noreferrer");
    }

    replyBox.classList.remove("hidden");
    replyBox.innerHTML =
      "Opening WhatsApp to <strong>+" +
      number +
      '</strong>. If the app shows an error, <a href="' +
      waLink +
      '" target="_blank" rel="noopener noreferrer">tap this wa.me link</a> instead.';
  });

  setMode("form");
  setStatus("Waiting", "wait");
})();
