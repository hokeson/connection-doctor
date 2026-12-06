const $ = id => document.getElementById(id);

function stepHtml(step) {
  const [text, url] = Array.isArray(step) ? step : [step, ''];
  if (!url) return esc(text);
  return `${esc(text)} <a class="guide" href="${esc(url)}" target="_blank" rel="noopener noreferrer">How to</a>`;
}
const guideNote = '<p class="privacy">"How to" links open public documentation (Microsoft Learn or the source vendor) in a new tab. Connection Doctor is not affiliated with Microsoft.</p>';

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'}[c]));
}

const EMAIL_RE = /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /https?:\/\/\S+/ig;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+\/]+=*/ig;
const JWT_RE = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;
const SECRET_RE = /((?:token|secret|password|pwd|client_secret|api[_-]?key)\s*[:=]\s*)\S+/ig;

function sensitive(t) {
  const h = [];
  const test = re => { re.lastIndex = 0; return re.test(t); };
  if (test(EMAIL_RE)) h.push('email');
  if (test(GUID_RE)) h.push('GUID');
  if (test(URL_RE)) h.push('URL');
  if (test(BEARER_RE) || test(JWT_RE)) h.push('bearer/JWT token');
  if (test(SECRET_RE)) h.push('possible secret');
  return h;
}

function redact(t) {
  return t
    .replace(URL_RE, '[URL]')
    .replace(EMAIL_RE, '[EMAIL]')
    .replace(GUID_RE, '[GUID]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(JWT_RE, '[TOKEN]')
    .replace(SECRET_RE, '$1[REDACTED]');
}

function privacy() {
  const h = sensitive($('error').value), a = $('privacyAlert');
  a.classList.toggle('hidden', !h.length);
  if (h.length) a.textContent = 'Potential identifying/sensitive values detected: ' + h.join(', ') + '. Consider redacting.';
}

function ctxValues() {
  return {desktop: $('desktop').value, gateway: $('gateway').value, auth: $('auth').value, pattern: $('pattern').value};
}

function analyze() {
  const text = $('error').value.trim(), out = $('result');
  if (!text) return;
  const d = diagnose(text, ctxValues()), r = d.rule;
  out.classList.remove('hidden');
  const notesHtml = d.notes.length ? `<h3>Based on the context you selected</h3><ul>${d.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const stepsHtml = `<h3>Recommended checks</h3><ol>${d.steps.map(x => `<li>${stepHtml(x)}</li>`).join('')}</ol>${guideNote}`;
  if (!r) {
    out.innerHTML = '<h2>No confident pattern match</h2><div class="facts"><div class="fact"><small>Confirmed</small>Nothing specific recognised in the supplied text.</div><div class="fact"><small>Probable layer</small>Unknown</div><div class="fact"><small>Unknown</small>Cause and layer, until more evidence.</div></div>' + stepsHtml + notesHtml;
    return;
  }
  const innerHtml = d.inner.length ? `<div class="fact"><small>Underlying message used</small>${esc(d.inner[0].slice(0, 300))}</div>` : '';
  const confirmed = d.specific ? 'Pattern matched in supplied text.' : 'Only a wrapper or generic code matched; no specific cause was recognised.';
  const others = d.matches.slice(1, 5);
  const othersHtml = others.length ? `<h3>Other signals in the text</h3><ul>${others.map(x => `<li>${esc(x.c)} (${esc(x.l)})</li>`).join('')}</ul>` : '';
  out.innerHTML = `<h2>${esc(r.c)}</h2><div class="facts"><div class="fact"><small>Confirmed</small>${confirmed}</div><div class="fact"><small>Probable layer</small>${esc(r.l)}</div><div class="fact"><small>Unknown</small>Exact root cause until checks are completed.</div>${innerHtml}</div>${stepsHtml}${notesHtml}${othersHtml}`;
}

let config = null;
// Fallback copy of sample-config.json, used when the file cannot be fetched (e.g. index.html opened via file://).
const sample = {environment: 'PROD', model: 'Sales', server: 'sql-dev.example.local', database: 'Sales', connectionId: 'dev-sales', expectedConnectionId: 'prod-sales', gateway: 'GW-UAT', expectedGateway: 'GW-PROD', authentication: 'OAuth', credentialsConfigured: true, parameters: {Environment: 'DEV'}};

// Normalizes environment names so "Production", "prd" and "PROD" are treated the same.
function normEnv(v) {
  const s = String(v || '').trim().toUpperCase();
  if (/^(PROD|PRD|PRODUCTION|LIVE)$/.test(s)) return 'PROD';
  if (/^(DEV|DEVELOPMENT)$/.test(s)) return 'DEV';
  if (/^(TEST|TST|QA)$/.test(s)) return 'TEST';
  if (/^(UAT|ACC|ACCEPTANCE|STAGING|STG|PREPROD)$/.test(s)) return 'UAT';
  return s;
}

// Matches non-production markers only as whole name parts (sql-dev, dev01, test_db), not inside words like "latest" or "Graduates".
const NONPROD_RE = /(^|[^a-z0-9])(dev|development|test|tst|uat|qa|stg|staging|preprod)(?=\d|[^a-z0-9]|$)/i;

function audit(c) {
  const f = [], env = normEnv(c.environment), add = (s, t, m, why) => f.push({s, t, m, why});
  add(c.model ? 'pass' : 'warning', 'Model identification', c.model || 'Model name missing.',
    c.model ? '' : 'Add the model name so the report can be tied to the right semantic model.');
  const srvBad = env === 'PROD' && NONPROD_RE.test(c.server || '');
  add(srvBad ? 'error' : 'pass', 'Server environment', c.server || 'Server not supplied.',
    srvBad ? 'A PROD model points to a server whose name looks like DEV/TEST/UAT. Production would read non-production data. Point the data source (or its parameter) at the PROD server.' : '');
  const dbBad = env === 'PROD' && NONPROD_RE.test(c.database || '');
  add(dbBad ? 'error' : 'pass', 'Database environment', c.database || 'Database not supplied.',
    dbBad ? 'A PROD model points to a database whose name looks like DEV/TEST/UAT. Switch it to the production database.' : '');
  const connBad = c.expectedConnectionId && c.connectionId !== c.expectedConnectionId;
  add(connBad ? 'error' : 'pass', 'Connection mapping', `${c.connectionId || 'missing'} / expected ${c.expectedConnectionId || 'not supplied'}`,
    connBad ? 'The model is bound to a different connection than expected, so it may use the wrong credentials or source. Re-map it in the semantic model settings (Gateway and cloud connections).' : '');
  const gwBad = c.expectedGateway && c.gateway !== c.expectedGateway;
  add(gwBad ? 'warning' : 'pass', 'Gateway mapping', `${c.gateway || 'missing'} / expected ${c.expectedGateway || 'not supplied'}`,
    gwBad ? 'The model refreshes through a different gateway than expected (for example a UAT gateway for a PROD model). Check the gateway assignment in the semantic model settings.' : '');
  // The gateway uses its data source only when server and database in the model match it exactly.
  if (c.gatewayServer !== undefined || c.gatewayDatabase !== undefined) {
    const cmp = (a, b) => a === b ? 'same' : String(a || '').toLowerCase() === String(b || '').toLowerCase() ? 'case' : 'diff';
    const parts = [['server', c.server, c.gatewayServer], ['database', c.database, c.gatewayDatabase]].filter(p => p[2] !== undefined);
    const bad = parts.filter(p => cmp(p[1], p[2]) !== 'same');
    add(bad.length ? 'error' : 'pass', 'Model vs gateway data source', parts.map(p => `${p[0]}: ${p[1] || 'missing'} / gateway ${p[2] || 'missing'}`).join('; '),
      bad.length ? `${(s => s[0].toUpperCase() + s.slice(1))(bad.map(p => p[0] + (cmp(p[1], p[2]) === 'case' ? ' differs only in upper/lower case' : ' differs')).join(' and '))}. The Service binds the model to a gateway data source only when names match exactly; otherwise it reports missing or invalid credentials although the gateway credentials are fine. Use the identical spelling (same case, same FQDN or short name) in the PBIX and in the gateway connection.` : '');
  }
  const authWarn = env === 'PROD' && /oauth|user|organizational/i.test(c.authentication || '');
  add(authWarn ? 'warning' : 'pass', 'Authentication', c.authentication || 'Unknown',
    authWarn ? 'Production uses a user-bound sign-in (OAuth/organizational account). The refresh breaks when that user\'s token expires, their password changes or they leave. Consider a service principal or a shared service account.' : '');
  const cred = c.credentialsConfigured;
  add(cred === false ? 'error' : cred === true ? 'pass' : 'warning', 'Credentials configured', String(cred),
    cred === false ? 'Credentials are not configured, so the refresh cannot authenticate. Enter them in Data source credentials.' :
    cred === true ? '' : 'The inventory does not say whether credentials are configured. Add "credentialsConfigured": true/false.');
  const pEnv = c.parameters && c.parameters.Environment;
  const pBad = env && pEnv && normEnv(pEnv) !== env;
  add(pBad ? 'error' : 'pass', 'Environment parameter', pEnv || 'Not supplied',
    pBad ? `The Environment parameter says ${pEnv} but the model is ${c.environment}. Queries that use this parameter will target the wrong environment. Set it to match.` : '');
  add('pass', 'Read-only analysis', 'No Power BI configuration changed.', '');
  add('pass', 'Local processing', 'Audit executed in this browser.', '');
  return f;
}

const auditGuides = {
  'Server environment': G.queryParams,
  'Database environment': G.queryParams,
  'Connection mapping': G.settingsPane,
  'Gateway mapping': G.gatewayMapping,
  'Model vs gateway data source': G.gwSemanticModels,
  Authentication: G.sharedConnections,
  'Credentials configured': G.cloudSources,
  'Environment parameter': G.queryParams
};

function isConfig(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function clearAudit() {
  $('auditResult').classList.add('hidden');
  $('auditResult').innerHTML = '';
}

function renderAudit() {
  if (!config) { clearAudit(); $('fileState').textContent = 'Load JSON or sample first.'; return; }
  if (!isConfig(config)) { clearAudit(); $('fileState').textContent = 'Invalid configuration: expected a single JSON object (see Expected JSON format).'; return; }
  const f = audit(config), cnt = s => f.filter(x => x.s === s).length, out = $('auditResult');
  out.classList.remove('hidden');
  out.innerHTML = `<hr><h3>${esc(config.model || 'Configuration')} audit</h3><p><b>${cnt('pass')} passed · ${cnt('warning')} warnings · ${cnt('error')} errors</b></p>${f.map(x => `<p><b>${esc(x.s.toUpperCase())} · ${esc(x.t)}</b><br>${esc(x.m)}${x.why ? `<br><span class="privacy">${esc(x.why)}</span>${auditGuides[x.t] ? ` <a class="guide" href="${esc(auditGuides[x.t])}" target="_blank" rel="noopener noreferrer">How to</a>` : ''}` : ''}</p>`).join('')}${f.some(x => x.why && auditGuides[x.t]) ? guideNote : ''}<button id="exportReport" class="secondary">Export report</button>`;
  $('exportReport').onclick = () => {
    const txt = ['# Connection Doctor Audit', '', ...f.map(x => `- ${x.s.toUpperCase()} | ${x.t}: ${x.m}${x.why ? `\n  - ${x.why}${auditGuides[x.t] ? ` Guide: ${auditGuides[x.t]}` : ''}` : ''}`)].join('\n');
    const b = new Blob([txt], {type: 'text/markdown'}), a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = 'connection-doctor-audit.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

$('error').addEventListener('input', privacy);
$('redact').onclick = () => { $('error').value = redact($('error').value); privacy(); };
$('analyze').onclick = analyze;
$('sample').onclick = async () => {
  try {
    const res = await fetch('sample-config.json', {cache: 'no-store'});
    if (!res.ok) throw new Error(res.status);
    config = await res.json();
    $('fileState').textContent = 'Synthetic PROD sample loaded from sample-config.json.';
  } catch {
    config = sample;
    $('fileState').textContent = 'Built-in synthetic PROD sample loaded.';
  }
};
$('configFile').onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const parsed = JSON.parse(rd.result);
      if (!isConfig(parsed)) throw new Error('not an object');
      config = parsed;
      $('fileState').textContent = 'Loaded ' + file.name + ' locally.';
    } catch {
      config = null;
      clearAudit();
      $('fileState').textContent = 'Invalid JSON: expected a single JSON object (see Expected JSON format).';
    }
  };
  rd.readAsText(file);
};
$('runAudit').onclick = renderAudit;
