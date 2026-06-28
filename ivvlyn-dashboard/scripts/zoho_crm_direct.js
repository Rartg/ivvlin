/**
 * Shared Zoho CRM direct API helpers for n8n Code nodes.
 * Zoho Leads fields (client spec): First_Name, Last_Name, Lead_Source, Phone, Description.
 * Project / stage / visit / salesperson → packed into Description (Remark).
 */

const SSP_SALESPERSON_BY_PROJECT = {
  'Singapore Miracle': { name: 'Nayan Vagrecha', phone: '917471185956' },
  'Singapore Marina': { name: 'Pooja Joshi', phone: '917471170193' },
  'Singapore One Street': { name: 'Priyanka', phone: '917471144333' },
  'The Grand Virasat': { name: 'Sunita', phone: '919644325000' },
  'Riyasat Mahal': { name: 'Anil Sindhiya', phone: '919893412663' },
  Maharaja: { name: 'Kamal Rathore', phone: '917471106617' },
  'Oracle City': { name: 'Nandan Kumar', phone: '917471173293' },
  Luxuria: { name: 'Dinesh', phone: '919644327000' },
};

function zohoAccountsDomain() {
  try {
    const d = String($env.ZOHO_ACCOUNTS_DOMAIN || 'https://accounts.zoho.in').trim();
    return d.replace(/\/$/, '');
  } catch (e) {
    return 'https://accounts.zoho.in';
  }
}

function zohoCrmApiBase() {
  try {
    const d = String($env.ZOHO_CRM_API_DOMAIN || 'https://www.zohoapis.in').trim();
    return d.replace(/\/$/, '') + '/crm/v2';
  } catch (e) {
    return 'https://www.zohoapis.in/crm/v2';
  }
}

function parseOwnerMapJson() {
  try {
    const raw = String($env.ZOHO_OWNER_BY_PROJECT_JSON || '').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
}

function zohoOwnerIdForProject(project) {
  const p = String(project || '').trim();
  if (!p) return '';
  const map = parseOwnerMapJson();
  return String(map[p] || map[p.toLowerCase()] || '').trim();
}

function salespersonForProject(project) {
  const p = String(project || '').trim();
  if (!p) return { name: '', phone: '' };
  if (SSP_SALESPERSON_BY_PROJECT[p]) return SSP_SALESPERSON_BY_PROJECT[p];
  const low = p.toLowerCase();
  for (const [k, v] of Object.entries(SSP_SALESPERSON_BY_PROJECT)) {
    if (k.toLowerCase() === low) return v;
  }
  return { name: '', phone: '' };
}

function splitLeadName(rawName) {
  const name = String(rawName || '').trim() || 'WhatsApp Lead';
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: '', lastName: parts[0] || 'WhatsApp Lead' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

function normalizeZohoPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  return d;
}

function zohoLeadSourceLabel(lead) {
  const src = String(lead.source || lead.primary_source || 'whatsapp').toLowerCase();
  if (src.includes('ctwa')) return 'WhatsApp CTWA';
  if (src.includes('meta_lead')) return 'Meta Lead Form';
  if (src.includes('website')) return 'Website';
  if (src.includes('interakt')) return 'WhatsApp';
  if (src.includes('whatsapp')) return 'WhatsApp';
  return 'WhatsApp';
}

function resolveProjectForZoho(lead) {
  const fromDb = String(
    lead.primary_project_name || lead.property_interest || lead.ad_project || lead.matched_project || '',
  ).trim();
  const resolved = resolveCtwaProjectDisplay({
    message: lead.message || lead.message_body || lead.text || '',
    text: lead.message || lead.message_body || lead.text || '',
    ad_project: fromDb || lead.ad_project || '',
    primary_project_name: fromDb || lead.primary_project_name || '',
    property_interest: fromDb || lead.property_interest || '',
  });
  return resolved || fromDb || '';
}

function buildZohoDescription(lead, opts) {
  const o = opts || {};
  const project = String(o.project || resolveProjectForZoho(lead) || '').trim();
  const score = lead.new_score != null ? lead.new_score : lead.score != null ? lead.score : '';
  const stage = String(o.stage || lead.next_stage || lead.stage || 'new');
  const status = String(o.status || lead.new_status || lead.status || '');
  const sp = salespersonForProject(project);
  const lines = [];

  if (o.description) lines.push(String(o.description).trim());
  else lines.push('Vaani SSP lead sync');

  const leadId = String(lead.lead_id || lead.id || '').trim();
  if (leadId) lines.push('Lead ID: ' + leadId);
  if (project) lines.push('Project: ' + project);
  if (stage) lines.push('Stage: ' + stage);
  if (score !== '') lines.push('Score: ' + score);
  if (status) lines.push('Status: ' + status);

  const budget = lead.budget_cr ? String(lead.budget_cr) + ' Cr' : String(lead.budget || lead.extracted_budget || '').trim();
  if (budget) lines.push('Budget: ' + budget);

  const config = String(lead.extracted_config || lead.bhk_preference || '').trim();
  if (config) lines.push('Configuration: ' + config);

  if (sp.name) lines.push('Salesperson: ' + sp.name + (sp.phone ? ' (' + sp.phone + ')' : ''));

  if (o.site_visit_at) {
    let visitLine = 'Site visit: ' + o.site_visit_at;
    if (o.site_visit_note) visitLine += ' — ' + o.site_visit_note;
    lines.push(visitLine);
  } else if (o.site_visit_note) {
    lines.push(String(o.site_visit_note).trim());
  }

  const summary = String(lead.owner_summary || '').trim();
  if (summary) lines.push('AI summary: ' + summary);

  const msg = String(lead.message || lead.message_body || lead.text || '').trim();
  if (msg) lines.push('Last message: ' + msg.slice(0, 500));

  return lines.filter(Boolean).join('\n');
}

function buildZohoLeadRecord(lead, opts) {
  const o = opts || {};
  const project = String(o.project || resolveProjectForZoho(lead) || '').trim();
  const { firstName, lastName } = splitLeadName(lead.name || lead.profile_name);
  const phone = normalizeZohoPhone(lead.phone || lead.sid || lead.phone_number);
  const ownerId = zohoOwnerIdForProject(project);

  const record = {
    Last_Name: lastName || 'WhatsApp Lead',
    Phone: phone,
    Lead_Source: zohoLeadSourceLabel(lead),
    Description: buildZohoDescription(lead, { ...o, project }),
  };

  if (firstName) record.First_Name = firstName;
  if (ownerId) record.Owner = { id: ownerId };

  return {
    record,
    project,
    phone,
    score: lead.new_score != null ? lead.new_score : lead.score,
    stage: String(o.stage || lead.next_stage || lead.stage || 'new'),
    status: String(o.status || lead.new_status || lead.status || 'cold'),
  };
}

function buildZohoUpsertPayload(lead, opts) {
  const { record } = buildZohoLeadRecord(lead, opts);
  return {
    data: [record],
    duplicate_check_fields: ['Phone'],
    trigger: ['workflow'],
  };
}

async function zohoAccessToken() {
  const refresh = String($env.ZOHO_REFRESH_TOKEN || '').trim();
  const clientId = String($env.ZOHO_CLIENT_ID || '').trim();
  const clientSecret = String($env.ZOHO_CLIENT_SECRET || '').trim();
  const cached = String($env.ZOHO_ACCESS_TOKEN || '').trim();
  if (!refresh || !clientId || !clientSecret) {
    return {
      token: cached,
      error: 'zoho_env_missing',
      env: { has_refresh: !!refresh, has_client_id: !!clientId, has_client_secret: !!clientSecret },
    };
  }
  try {
    const resp = await this.helpers.httpRequest({
      method: 'POST',
      url: zohoAccountsDomain() + '/oauth/v2/token',
      qs: {
        refresh_token: refresh,
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
      },
      timeout: 15000,
    });
    const data = typeof resp === 'string' ? JSON.parse(resp) : (resp || {});
    const token = String(data.access_token || cached).trim();
    if (!token) {
      return { token: '', error: 'zoho_token_empty_response', env: { has_refresh: true, has_client_id: true, has_client_secret: true } };
    }
    return { token, error: '' };
  } catch (e) {
    let err = e?.response?.body ?? e?.cause?.response?.body ?? e?.description ?? e?.message ?? String(e);
    if (typeof err === 'object') {
      try { err = JSON.stringify(err); } catch (x) { err = String(err); }
    }
    return { token: '', error: 'zoho_oauth: ' + err, env: { has_refresh: true, has_client_id: true, has_client_secret: true } };
  }
}

function zohoUpsertOk(out) {
  const row = (out && out.data && out.data[0]) || {};
  return row.code === 'SUCCESS' || row.status === 'success' || row.code === 'DUPLICATE_DATA';
}

function zohoLeadIdFromResponse(out) {
  const row = (out && out.data && out.data[0]) || {};
  return String(row.details?.id || row.id || '').trim();
}
