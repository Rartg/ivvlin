/** Shared n8n Code helpers: build Interakt-shaped body + HMAC sign + POST to bothooks. */

function resolveProject(lead) {
  const hint = String(
    lead.project || lead.property_interest || lead.primary_project_name || lead.ad_project || ''
  ).trim();
  if (hint) {
    const h = hint.toLowerCase();
    if (h.includes('miracle')) return 'Singapore Miracle';
    if (h.includes('marina')) return 'Singapore Marina';
    if (h.includes('one street') || h.includes('onestreet')) return 'Singapore One Street';
    if (h.includes('grand riyasat') || h.includes('riyasat mahal') || (h.includes('riyasat') && !h.includes('virasat')))
      return 'Riyasat Mahal';
    if (h.includes('king estate') || h.includes('maharaja')) return 'Maharaja';
    if (h.includes('grand virasat') || h.includes('virasat')) return 'The Grand Virasat';
    if (h.includes('oracle')) return 'Oracle City';
    if (h.includes('luxuria')) return 'Luxuria';
    return hint;
  }
  const msg = String(lead.message || lead.message_body || lead.text || '').toLowerCase();
  if (msg.includes('miracle')) return 'Singapore Miracle';
  if (msg.includes('marina')) return 'Singapore Marina';
  if (/grand\s*riyasat|riyasat\s*mahal|\briyasat\b/.test(msg) && !/virasat/.test(msg)) return 'Riyasat Mahal';
  if (/king\s*estate|maharaja/.test(msg)) return 'Maharaja';
  if (msg.includes('oracle')) return 'Oracle City';
  if (msg.includes('luxuria')) return 'Luxuria';
  if (msg.includes('virasat')) return 'The Grand Virasat';
  if (msg.includes('one street') || msg.includes('onestreet')) return 'Singapore One Street';
  return '';
}

function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1') && /^[6-9]\d{9}$/.test(d.slice(1))) d = d.slice(1);
  if (d.length === 13 && d.startsWith('911') && /^[6-9]\d{9}$/.test(d.slice(3))) d = '91' + d.slice(3);
  if (d.length === 10) d = '91' + d;
  return d;
}

/** Inject canonical CTWA project into Interakt-shaped webhook body for Zoho CRM. */
function enrichInteraktBodyForZoho(bodyInput, project) {
  const projectName = String(project || '').trim();
  if (!projectName) {
    const raw = typeof bodyInput === 'string' ? bodyInput : JSON.stringify(bodyInput || {});
    return { bodyStr: raw, enriched: false };
  }

  let root;
  if (typeof bodyInput === 'string') {
    try {
      root = JSON.parse(bodyInput);
    } catch (e) {
      return { bodyStr: bodyInput, enriched: false };
    }
  } else if (bodyInput && typeof bodyInput === 'object') {
    root = JSON.parse(JSON.stringify(bodyInput));
  } else {
    return { bodyStr: String(bodyInput || ''), enriched: false };
  }

  const data = root.data || (root.body && root.body.data) || null;
  if (!data || typeof data !== 'object') {
    const raw = typeof bodyInput === 'string' ? bodyInput : JSON.stringify(root);
    return { bodyStr: raw, enriched: false };
  }

  data.customer = data.customer || {};
  data.customer.traits = data.customer.traits || {};
  const traits = data.customer.traits;
  traits.project = projectName;
  traits.property_interest = projectName;
  traits.primary_project_name = projectName;
  traits.ad_project = projectName;

  data.message = data.message || {};
  const rawMsg = String(data.message.message || '').trim();
  const projectLow = projectName.toLowerCase();
  const msgLow = rawMsg.toLowerCase();
  let nextMsg = rawMsg;

  if (!/\binterested\s+in\b/i.test(msgLow)) {
    nextMsg = nextMsg.replace(/\bintrested\s+in\b/gi, 'Interested in');
  }

  const normalizedLow = nextMsg.toLowerCase();
  const hasCanonical =
    normalizedLow.includes('interested in ' + projectLow) ||
    normalizedLow.includes('intrested in ' + projectLow);

  if (!hasCanonical) {
    nextMsg = nextMsg
      ? nextMsg + '. Interested in ' + projectName
      : 'Interested in ' + projectName;
  }

  data.message.message = nextMsg;
  if (root.data) root.data = data;
  else if (root.body) root.body.data = data;

  return { bodyStr: JSON.stringify(root), enriched: true };
}

function buildInteraktBody(lead, opts) {
  const project = resolveProject(lead) || String(opts?.defaultProject || 'Singapore Miracle');
  const name = String(lead.name || lead.full_name || 'WhatsApp Lead').trim();
  const phone = normalizePhone(lead.phone || lead.phone_number || lead.sid || '');
  const channel = phone.length >= 10 ? phone.slice(-10) : phone;
  const fullPhone = phone.startsWith('91') ? phone : '91' + channel;
  const src = String(lead.source || opts?.source || 'whatsapp').toLowerCase();
  const isMeta = src.includes('meta');
  const rawMsg = String(lead.message || lead.text || '').trim();
  let msgText;
  if (isMeta && rawMsg) {
    msgText = rawMsg;
    if (project && !msgText.toLowerCase().includes('interested in')) {
      msgText = msgText + '. Interested in ' + project;
    }
  } else {
    msgText = project
      ? 'Interested in ' + project
      : rawMsg || 'Interested in property';
  }
  const email = String(lead.email || '').trim();
  const city = String(lead.city || lead.location_preference || '').trim();
  const idSuffix = String(lead.lead_id || lead.meta_leadgen_id || fullPhone || Date.now());

  return {
    bodyObj: {
      version: '1.0',
      timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, '.000000'),
      type: 'message_received',
      data: {
        customer: {
          id: 'ivvlyn-' + idSuffix,
          channel_phone_number: channel,
          traits: {
            name,
            phone: channel,
            whatsapp_opted_in: true,
            _internal_lead_source: src.includes('meta') ? 'Meta Lead Form' : 'Whatsapp',
            ...(project
              ? {
                  project,
                  property_interest: project,
                  primary_project_name: project,
                  ad_project: project,
                }
              : {}),
            ...(email ? { email } : {}),
            ...(city ? { city } : {}),
          },
        },
        message: {
          id: 'ivvlyn-msg-' + idSuffix,
          message: msgText,
          meta_data: { source_type: src.includes('meta') ? 'lead_form' : 'ad' },
          chat_message_type: 'CustomerMessage',
        },
      },
    },
    project,
    name,
    phone: fullPhone,
  };
}

// n8n Code sandbox often blocks crypto.subtle — pure JS HMAC-SHA256 fallback.
function sha256Hex(bytes) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const msg = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes));
  const bitLen = msg.length * 8;
  const withOne = new Uint8Array(((msg.length + 9 + 63) >> 6) << 6);
  withOne.set(msg);
  withOne[msg.length] = 0x80;
  new DataView(withOne.buffer).setUint32(withOne.length - 4, bitLen, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let i = 0; i < withOne.length; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = new DataView(withOne.buffer, i + t * 4, 4).getUint32(0, false);
    for (let t = 16; t < 64; t++) {
      const s0 = (w[t - 15] >>> 7) ^ (w[t - 15] >>> 18) ^ (w[t - 15] >>> 3);
      const s1 = (w[t - 2] >>> 17) ^ (w[t - 2] >>> 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = (e >>> 6) ^ (e >>> 11) ^ (e >>> 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = (a >>> 2) ^ (a >>> 13) ^ (a >>> 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const dv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => dv.setUint32(i * 4, v, false));
  return Array.from(out).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hmacSha256Hex(secret, message) {
  const block = 64;
  let key = new TextEncoder().encode(String(secret));
  if (key.length > block) {
    const hashed = sha256Hex(key);
    key = new Uint8Array(hashed.match(/.{2}/g).map((h) => parseInt(h, 16)));
  }
  const padded = new Uint8Array(block);
  padded.set(key);
  const oKey = new Uint8Array(block);
  const iKey = new Uint8Array(block);
  for (let i = 0; i < block; i++) {
    oKey[i] = padded[i] ^ 0x5c;
    iKey[i] = padded[i] ^ 0x36;
  }
  const inner = new Uint8Array(iKey.length + new TextEncoder().encode(String(message)).length);
  inner.set(iKey);
  inner.set(new TextEncoder().encode(String(message)), iKey.length);
  const innerHash = sha256Hex(inner);
  const innerBytes = new Uint8Array(innerHash.match(/.{2}/g).map((h) => parseInt(h, 16)));
  const outer = new Uint8Array(oKey.length + innerBytes.length);
  outer.set(oKey);
  outer.set(innerBytes, oKey.length);
  return sha256Hex(outer);
}

function extractSecretFromInteraktApiKey(apiKey) {
  const s = String(apiKey || '').trim();
  if (!s) return '';
  try {
    const b64 = s.replace(/^Basic\s+/i, '');
    const dec = atob(b64);
    if (dec.endsWith(':')) {
      const secret = dec.slice(0, -1);
      return secret || '';
    }
    const idx = dec.indexOf(':');
    if (idx > 0) {
      const password = dec.slice(idx + 1);
      if (password) return password;
      const prefix = dec.slice(0, idx);
      return prefix || '';
    }
    if (dec.length >= 8) return dec;
  } catch (e) {
    /* not base64 */
  }
  return '';
}

function looksLikeInteraktApiKey(secret) {
  const s = String(secret || '').trim();
  if (!s) return false;
  if (/^bi1Q/i.test(s)) return true;
  if (/^Basic\s+/i.test(s)) return true;
  try {
    const decoded = atob(s.replace(/^Basic\s+/i, ''));
    if (/^[^:]+:[A-Za-z0-9_-]{10,}$/.test(decoded)) return true;
  } catch (e) {
    /* not base64 */
  }
  return false;
}

function resolveInteraktSigningSecret(explicit) {
  const direct = String(explicit || '').trim();
  if (direct && !looksLikeInteraktApiKey(direct)) return direct;
  if (direct && looksLikeInteraktApiKey(direct)) {
    const fromDirect = extractSecretFromInteraktApiKey(direct);
    if (fromDirect) return fromDirect;
  }
  try {
    const zoho = String(
      (typeof $env !== 'undefined' && $env.ZOHO_BOTHOOKS_SIGNING_SECRET) || ''
    ).trim();
    if (zoho && !looksLikeInteraktApiKey(zoho)) return zoho;
    const wh = String(
      (typeof $env !== 'undefined' && $env.INTERAKT_WEBHOOK_SECRET) || ''
    ).trim();
    if (wh && !looksLikeInteraktApiKey(wh)) return wh;
    if (wh && looksLikeInteraktApiKey(wh)) {
      const fromWh = extractSecretFromInteraktApiKey(wh);
      if (fromWh) return fromWh;
    }
    const api = String(
      (typeof $env !== 'undefined' && $env.INTERAKT_API_KEY) || ''
    ).trim();
    const fromApi = extractSecretFromInteraktApiKey(api);
    if (fromApi) return fromApi;
  } catch (e) {
    return '';
  }
  return '';
}

async function signInteraktBody(bodyStr, signingSecret) {
  const secret = resolveInteraktSigningSecret(signingSecret);
  if (!secret || !bodyStr) return '';

  if (globalThis.crypto && crypto.subtle) {
    try {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey(
        'raw',
        enc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const sig = await crypto.subtle.sign('HMAC', key, enc.encode(bodyStr));
      const hex = Array.from(new Uint8Array(sig))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return 'sha256=' + hex;
    } catch (e) {
      // fall through to pure JS
    }
  }
  return 'sha256=' + hmacSha256Hex(secret, bodyStr);
}

function zohoResponseOk(out) {
  if (!out || typeof out !== 'object') return false;
  if (out.details?.data?.[0]?.code === 'DUPLICATE_DATA') return true;
  if (out.status === 'success' || out.ok === true) return true;
  if (out.status === 'error' || out.message === 'Invalid webhook signature') return false;
  if (String(out.message || '').includes('Failed to get access token')) return false;
  return out.status !== 'error';
}
