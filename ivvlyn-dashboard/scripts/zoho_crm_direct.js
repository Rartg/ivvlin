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

const ZOHO_PROJECT_NAME_BY_CANONICAL = {
  'Singapore Miracle': 'Miracle',
  Miracle: 'Miracle',
  'Riyasat Mahal': 'Riyasat Mahal',
  'The Grand Riyasat': 'Riyasat Mahal',
  'Grand Riyasat': 'Riyasat Mahal',
  'Oracle City': 'Oracle city',
  'Singapore Oracle City': 'Oracle city',
  'The Grand Virasat': 'Virasat A',
  'Grand Virasat': 'Virasat A',
  Virasat: 'Virasat A',
  'Virasat A': 'Virasat A',
  'Singapore One Street': 'One Street',
  'One Street': 'One Street',
  Maharaja: 'Maharaja',
  'King Estate Maharaja': 'Maharaja',
  Luxuria: 'Luxuria B',
  'Luxuria B': 'Luxuria B',
};

function zohoFieldName(kind, fallback) {
  try {
    const envName = 'ZOHO_FIELD_' + kind;
    const v = String($env[envName] || '').trim();
    return v || fallback;
  } catch (e) {
    return fallback;
  }
}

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
  if (d.length === 11 && d.startsWith('1') && /^[6-9]\d{9}$/.test(d.slice(1))) d = d.slice(1);
  if (d.length === 13 && d.startsWith('911') && /^[6-9]\d{9}$/.test(d.slice(3))) d = '91' + d.slice(3);
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  if (d.startsWith('9191') && d.length === 14 && /^[6-9]/.test(d.slice(4))) d = '91' + d.slice(4);
  return d ? '+' + d : '';
}

function isZohoBrokerLead(lead) {
  const row = lead || {};
  const extra = row.extra && typeof row.extra === 'object' ? row.extra : {};
  const kind = String(row.form_kind || extra.form_kind || '').toLowerCase();
  const fid = String(row.form_id || extra.form_id || '').trim();
  const slug = String(row.project_slug || extra.project_slug || '').toLowerCase();
  const project = String(
    row.primary_project_name ||
      row.property_interest ||
      row.ad_project ||
      row.project ||
      row.message ||
      row.text ||
      ''
  ).toLowerCase();
  const source = String(row.primary_source || row.source || row.sources || '').toLowerCase();
  return (
    kind === 'brokers' ||
    fid === '1545979390490154' ||
    slug === 'brokers-form' ||
    /\bbrokers?\s*form\b/.test(project) ||
    source.includes('1545979390490154') ||
    source.includes('brokers-form')
  );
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

function normalizeZohoProjectName(project) {
  const raw = String(project || '').trim();
  if (!raw) return '';
  if (ZOHO_PROJECT_NAME_BY_CANONICAL[raw]) return ZOHO_PROJECT_NAME_BY_CANONICAL[raw];
  const low = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!low) return '';
  if (/\briyasat\b/.test(low) && !/\bvirasat\b/.test(low) && !/maharaja|king estate/.test(low)) return 'Riyasat Mahal';
  if (/oracle/.test(low)) return 'Oracle city';
  if (/virasat/.test(low)) return 'Virasat A';
  if (/one street|onestreet|\blig\b/.test(low)) return 'One Street';
  if (/maharaja|king estate/.test(low)) return 'Maharaja';
  if (/luxuria/.test(low)) return 'Luxuria B';
  return raw;
}

function addIfField(record, fieldName, value) {
  const f = String(fieldName || '').trim();
  if (!f) return;
  const v = String(value ?? '').trim();
  if (!v) return;
  record[f] = v;
}

function addProjectField(record, value) {
  const f = zohoFieldName('PROJECT_NAME', 'Project_Name');
  const v = String(value ?? '').trim();
  if (!f || !v) return;
  record[f] = [v];
}

function formatZohoExpectedActionDate(raw) {
  let d = raw ? new Date(raw) : null;
  if (!d || !Number.isFinite(d.getTime())) {
    d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d).reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});
    return `${parts.month}${parts.day},${parts.year} 11:00AM`;
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(d).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {});
  const hour = String(parts.hour || '11').padStart(2, '0');
  const minute = String(parts.minute || '00').padStart(2, '0');
  const dayPeriod = String(parts.dayPeriod || 'AM').toUpperCase();
  return `${parts.month}${parts.day},${parts.year} ${hour}:${minute}${dayPeriod}`;
}

function zohoNextCourseOfAction(lead, opts) {
  const o = opts || {};
  const raw = [
    o.next_course_action,
    lead.next_course_action,
    lead.next_action,
    lead.action_needed,
    o.stage,
    lead.next_stage,
    lead.stage,
    o.status,
    lead.new_status,
    lead.status,
    lead.message,
    lead.message_body,
    lead.text,
  ].map((v) => String(v || '').toLowerCase()).join(' ');

  if (/site[_\s-]*visit|visit[_\s-]*(book|plan|schedule)|planning[_\s-]*site/.test(raw) || o.site_visit_at || o.site_visit_note) {
    return 'Planning Site Visit';
  }
  if (/not\s*pick|not[_\s-]*picked|no\s*answer|unanswered|missed\s*call/.test(raw)) return 'Call Not Pick';
  if (/call\s*back|callback/.test(raw)) return 'Call Back';
  if (/final\s*meeting|manager|client\s*meeting|visit[_\s-]*completed|site[_\s-]*visit[_\s-]*completed/.test(raw)) {
    return 'Final Meeting with manager & Client';
  }
  if (/book\s*plot|booking|token|advance|plot\s*book/.test(raw)) return 'Pllaning to Book Plot';
  if (/future|later|cold|long\s*term/.test(raw)) return 'Future Planning';
  return 'Call Back';
}

function zohoNextCourseDescription(lead, opts, action, project) {
  const o = opts || {};
  const name = String(lead.name || lead.profile_name || 'Lead').trim();
  const stage = String(o.stage || lead.next_stage || lead.stage || 'new').trim();
  const message = String(lead.message || lead.message_body || lead.text || '').trim();
  if (action === 'Planning Site Visit') {
    const when = o.site_visit_at ? formatZohoExpectedActionDate(o.site_visit_at) : formatZohoExpectedActionDate(lead.next_follow_up || lead.next_follow_up_at);
    return `Planning site visit for ${name}${project ? ' at ' + project : ''}. Expected visit/action time: ${when}.`;
  }
  if (action === 'Call Not Pick') return `Call attempt not connected for ${name}. Follow up again and update Vaani after connecting.`;
  if (action === 'Call Back') return `Call back ${name}${project ? ' for ' + project : ''}. Latest Vaani stage: ${stage}.${message ? ' Last customer note: ' + message.slice(0, 180) : ''}`;
  if (action === 'Final Meeting with manager & Client') return `Arrange final meeting with manager and client${project ? ' for ' + project : ''}. Confirm final requirements and next decision step.`;
  if (action === 'Pllaning to Book Plot') return `Customer is planning to book plot${project ? ' in ' + project : ''}. Coordinate manager discussion, availability, and booking next steps.`;
  return `Future planning lead${project ? ' for ' + project : ''}. Keep warm follow-up and reconnect at the next planned date.`;
}

function zohoExpectedActionDate(lead, opts) {
  const o = opts || {};
  return formatZohoExpectedActionDate(
    o.expected_action_at ||
      o.site_visit_at ||
      lead.expected_action_at ||
      lead.next_follow_up ||
      lead.next_follow_up_at ||
      lead.scheduled_at ||
      ''
  );
}

function buildZohoDescription(lead, opts) {
  const o = opts || {};
  const project = String(o.project || resolveProjectForZoho(lead) || '').trim();
  const zohoProject = normalizeZohoProjectName(project);
  const score = lead.new_score != null ? lead.new_score : lead.score != null ? lead.score : '';
  const stage = String(o.stage || lead.next_stage || lead.stage || 'new');
  const status = String(o.status || lead.new_status || lead.status || '');
  const sp = salespersonForProject(project);
  const nextAction = zohoNextCourseOfAction(lead, o);
  const expectedActionDate = zohoExpectedActionDate(lead, o);
  const lines = [];

  if (o.description) lines.push(String(o.description).trim());
  else lines.push('Vaani SSP lead sync');

  const leadId = String(lead.lead_id || lead.id || '').trim();
  if (leadId) lines.push('Lead ID: ' + leadId);
  if (zohoProject) lines.push('Project: ' + zohoProject);
  if (stage) lines.push('Stage: ' + stage);
  if (score !== '') lines.push('Score: ' + score);
  if (status) lines.push('Status: ' + status);
  if (nextAction) lines.push('Next Course of Action: ' + nextAction);
  if (expectedActionDate) lines.push('Expected Date For Next Course of Action: ' + expectedActionDate);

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
  const zohoProject = normalizeZohoProjectName(project);
  const { firstName, lastName } = splitLeadName(lead.name || lead.profile_name);
  const phone = normalizeZohoPhone(lead.phone || lead.sid || lead.phone_number);
  const ownerId = zohoOwnerIdForProject(project);
  const nextAction = zohoNextCourseOfAction(lead, o);
  const nextActionDescription = zohoNextCourseDescription(lead, o, nextAction, zohoProject || project);
  const expectedActionDate = zohoExpectedActionDate(lead, o);

  const record = {
    Last_Name: lastName || 'WhatsApp Lead',
    Phone: phone,
    Lead_Source: zohoLeadSourceLabel(lead),
    Description: buildZohoDescription(lead, { ...o, project }),
  };

  if (firstName) record.First_Name = firstName;
  if (ownerId) record.Owner = { id: ownerId };
  addProjectField(record, zohoProject);
  addIfField(record, zohoFieldName('NEXT_COURSE_OF_ACTION', 'Next_Course_of_Action'), nextAction);
  addIfField(record, zohoFieldName('NEXT_COURSE_OF_ACTION_REMARKS', 'Next_Course_of_Action_Remarks'), nextActionDescription);
  addIfField(record, zohoFieldName('EXPECTED_DATE_FOR_NEXT_COURSE_OF_ACTION', 'Expected_Date_For_Next_Course_of_Action'), expectedActionDate);

  return {
    record,
    project: zohoProject || project,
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
      token: '',
      error: 'zoho_env_missing',
      env: {
        has_refresh: !!refresh,
        has_client_id: !!clientId,
        has_client_secret: !!clientSecret,
        has_cached_access_token: !!cached,
      },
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
