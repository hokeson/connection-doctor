const $ = id => document.getElementById(id);

// Identifier shapes that must never drive a diagnosis (Activity ID, Request ID, correlation IDs).
const GUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/ig;
const LONG_ID_RE = /\b(?=[0-9a-f]*\d)[0-9a-f]{12,}\b/ig;

const rules = [
  {m: /DMTS_OAuthTokenRefreshFailedError|refresh token (has )?expired/i, c: 'OAuth token refresh failed', l: 'Authentication / OAuth token'},
  {m: /DMTS_OAuthFailedToGetResourceIdError/i, c: 'OAuth resource unavailable', l: 'OAuth configuration / connector'},
  // Errors documented on the public "Troubleshoot on-premises data gateways" page; kept before the generic gateway rule.
  {m: /DM_GWPipeline_Gateway_DataSourceAccessError|gateway can.?t access the on-premises data source|gateway cannot access the on-premises data source/i, c: 'Gateway reached, data source not accessible', l: 'Gateway → data source access'},
  {m: /DM_GWPipeline_Gateway_SpooledOperationMissing|SpooledOperationMissing/i, c: 'Gateway restarted during refresh', l: 'Gateway service stability'},
  {m: /DM_GWPipeline_UnknownError|unknown error in data gateway/i, c: 'Unknown error in data gateway', l: 'Gateway → source connectivity'},
  {m: /don.?t have any gateway installed or configured for the data sources|do not have access to our data source via an on-premises data gateway/i, c: 'No matching gateway data source', l: 'Gateway data source mapping'},
  {m: /uncompressed data on the gateway client has exceeded the limit/i, c: 'Gateway uncompressed data limit exceeded', l: 'Gateway data volume'},
  {m: /server name provided doesn.?t match the server name on the SQL Server SSL certificate/i, c: 'Server name does not match the SSL certificate', l: 'Gateway TLS / server name'},
  {m: /FailedToImpersonateUserException|ImpersonationLevel:\s*Identification/i, c: 'Kerberos impersonation failed', l: 'Gateway Kerberos SSO'},
  {m: /cannot connect to the database|cannot open database .* requested by the login/i, c: 'Database not accessible', l: 'Database access'},
  {m: /missing credentials|invalid credentials|invalid connection credentials|login failed for user|credentials.*invalid|credentials.*expired/i, c: 'Credentials issue', l: 'Stored credentials / connection'},
  {m: /gateway.*(offline|unreachable|not reachable|could not be reached|cannot be reached|unavailable|not responding)|offline.*gateway|DM_GWPipeline_Gateway\w*/i, c: 'Gateway unavailable', l: 'On-premises data gateway'},
  {m: /\b429\b|too many requests|rate.?limit/i, c: 'HTTP 429 / throttling', l: 'Source API'},
  {m: /\b401\b|unauthorized/i, c: 'HTTP 401 / Unauthorized', l: 'Authentication'},
  {m: /\b403\b|forbidden|access.?denied/i, c: 'HTTP 403 / Access denied', l: 'Authorization'},
  {m: /timeout|timed out/i, c: 'Timeout', l: 'Source / query execution'},
  {m: /dynamic data source|dynamic.*source/i, c: 'Dynamic data source', l: 'Power Query refreshability'},
  {m: /Formula.Firewall|privacy.*firewall|privacy levels/i, c: 'Privacy / Formula Firewall', l: 'Power Query privacy'},
  {m: /certificate|\bSSL\b|\bTLS\b|trust relationship/i, c: 'TLS / certificate', l: 'Transport security'},
  {m: /column.*not found|field.*not found|field .*wasn.t found/i, c: 'Missing column / field', l: 'Schema drift'},
  {m: /key didn.t match any rows|key.*did not match/i, c: 'Navigation key mismatch', l: 'Schema / navigation'},
  {m: /scheduled refresh.*disabled/i, c: 'Scheduled refresh disabled', l: 'Refresh configuration'},
  {m: /name resolution|host.*not.*resolved|\bDNS\b/i, c: 'Name resolution', l: 'DNS'},
  {m: /connection refused|could not connect|server.*not found/i, c: 'Connection failure', l: 'Network / endpoint'},
  {m: /DataFormat.Error|type mismatch|cannot convert/i, c: 'Data format mismatch', l: 'Power Query transformation'},
  {m: /duplicate|duplicates/i, c: 'Duplicate rows', l: 'Pagination / source shaping'},
  {m: /OLE DB|ODBC error|Npgsql/i, c: 'Provider error', l: 'Driver / source provider'},
  {m: /out of memory|resource governing|memory limit/i, c: 'Memory / resource limit', l: 'Capacity / mashup resource'},
  {m: /Web.Contents|web data source/i, c: 'Web source refresh', l: 'Power Query Web connector'},
  {m: /Snowflake/i, c: 'Snowflake connectivity', l: 'Snowflake connection'},
  {m: /PostgreSQL/i, c: 'PostgreSQL connectivity', l: 'PostgreSQL connection'},
  {m: /MySQL/i, c: 'MySQL connectivity', l: 'MySQL connection'},
  {m: /SQL Server|Sql.Database|MSSQL/i, c: 'SQL Server connectivity', l: 'SQL Server connection'},
  {m: /Expression.Error/i, c: 'Expression.Error', l: 'Power Query expression'},
  {m: /refresh failed|last refresh failed/i, c: 'Generic refresh failure', l: 'Unknown until more evidence'}
];

// Public Microsoft Learn guides. Connection Doctor is independent; these links only point to public documentation.
const L = 'https://learn.microsoft.com/en-us/';
const G = {
  refreshData: L + 'power-bi/connect-data/refresh-data',
  cloudSources: L + 'power-bi/connect-data/refresh-data#accessing-cloud-data-sources',
  onPremSources: L + 'power-bi/connect-data/refresh-data#connecting-to-on-premises-data-sources',
  queryParams: L + 'power-bi/connect-data/refresh-data#configuring-query-parameters',
  dynamicSources: L + 'power-bi/connect-data/refresh-data#refresh-and-dynamic-data-sources',
  refreshHistory: L + 'power-bi/connect-data/refresh-data#checking-refresh-status-and-history',
  settingsPane: L + 'power-bi/connect-data/service-semantic-model-settings-pane',
  tshootRefresh: L + 'power-bi/connect-data/refresh-troubleshooting-refresh-scenarios',
  oauthRefresh: L + 'power-bi/connect-data/refresh-troubleshooting-refresh-scenarios#refresh-fails-when-updating-data-from-sources-that-use-microsoft-entra-id-oauth',
  expiredCreds: L + 'power-bi/connect-data/refresh-troubleshooting-refresh-scenarios#data-refresh-failure-because-of-password-change-or-expired-credentials',
  forbidden: L + 'power-bi/connect-data/refresh-troubleshooting-refresh-scenarios#access-to-the-resource-is-forbidden',
  refreshTimeout: L + 'power-bi/connect-data/refresh-troubleshooting-refresh-scenarios#scheduled-refresh-time-out',
  refreshDisabled: L + 'power-bi/connect-data/refresh-troubleshooting-refresh-scenarios#scheduled-refresh-disabled',
  outOfMemory: L + 'power-bi/connect-data/refresh-troubleshooting-refresh-scenarios#semantic-model-refresh-fails-with-out-of-memory-errors',
  scheduledRefresh: L + 'power-bi/connect-data/refresh-scheduled-refresh',
  sharedConnections: L + 'power-bi/connect-data/service-create-share-cloud-data-sources',
  gatewayMapping: L + 'power-bi/connect-data/service-gateway-sql-tutorial',
  conditionalAccess: L + 'entra/identity/conditional-access/troubleshoot-conditional-access',
  gwTshootPbi: L + 'power-bi/connect-data/service-gateway-onprem-tshoot',
  gwDataSources: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#data-sources',
  gwSemanticModels: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#semantic-models',
  gwKerberos: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#kerberos',
  gwLogs: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#export-logs-for-a-support-ticket',
  gwTshoot: L + 'data-integration/gateway/service-gateway-tshoot',
  gwComm: L + 'data-integration/gateway/service-gateway-communication',
  gwPersonal: L + 'power-bi/connect-data/service-admin-troubleshooting-power-bi-personal-gateway',
  webContents: L + 'powerquery-m/web-contents',
  webConnector: L + 'power-query/connectors/web/web',
  privacyFirewall: L + 'power-query/data-privacy-firewall',
  queryFolding: L + 'power-bi/guidance/power-query-folding',
  queryDiagnostics: L + 'power-query/query-diagnostics',
  incremental: L + 'power-bi/connect-data/incremental-refresh-overview',
  capacityMetrics: L + 'fabric/enterprise/metrics-app-install',
  capacityErrors: L + 'fabric/enterprise/capacity-planning-troubleshoot-errors',
  pqErrors: L + 'power-query/dealing-with-errors'
};

// Each step is [text, guide URL]; a step without a fitting public guide is a plain string.
const steps = {
  'Authentication / OAuth token': [
    ['Open the semantic model settings in the Power BI Service, go to Data source credentials and sign in again (Edit credentials) with the intended account.', G.expiredCreds],
    ['Check whether that account recently changed its password, lost access, or is affected by MFA, Conditional Access or token lifetime policies.', G.conditionalAccess],
    ['Check whether the refresh runs longer than the OAuth token lifetime; long loads can fail with a credentials error.', G.oauthRefresh],
    ['For production models, consider a service principal or a shared connection instead of a personal OAuth sign-in.', G.sharedConnections],
    ['Run one controlled refresh after re-authenticating and confirm it succeeds before changing anything else.', G.refreshHistory]
  ],
  'OAuth configuration / connector': [
    ['Confirm the data source URL/resource matches what the connector expects (no typos, correct tenant or region).', G.tshootRefresh],
    ['Re-enter the OAuth credentials for that exact data source in the semantic model settings.', G.cloudSources],
    ['Check that the connector supports OAuth for this source in the Service, not only in Desktop.', G.oauthRefresh]
  ],
  'Stored credentials / connection': [
    ['Open Data source credentials (or the gateway/cloud connection) and re-enter the credentials.', G.expiredCreds],
    ['Confirm the account is not locked, expired, or missing permissions on the source.', G.forbidden],
    ['Verify the model is bound to the connection you just updated, then run one controlled refresh.', G.settingsPane]
  ],
  Authentication: [
    ['Verify the exact identity and credential used by Service.', G.cloudSources],
    ['Check token audience/scope or credential validity.', G.expiredCreds],
    ['Run one controlled refresh after one change.', G.refreshHistory]
  ],
  Authorization: [
    ['Confirm the affected identity.', G.forbidden],
    'Validate source permissions and object scope.',
    ['Check Service-side policy differences.', G.conditionalAccess]
  ],
  DNS: [
    'Confirm the exact hostname.',
    ['Compare name resolution from the actual refresh execution path.', G.gwTshoot],
    ['Escalate managed DNS filtering when environments differ.', G.gwComm]
  ],
  'Gateway → data source access': [
    ['The gateway is online; the problem is between the gateway and the source. First validate the data source details (server, database, authentication) in the gateway connection.', G.gwDataSources],
    ['Look for the underlying message under the error. "EffectiveUserName ... is not valid" means the account needs server admin rights on Analysis Services.', G.gwDataSources],
    ['"The username or password is incorrect" can mean the Analysis Services service account lacks the TGGAU attribute, or the server is in a domain without a two-way trust.', G.gwDataSources],
    ['Test connectivity to the source from the gateway machine itself, then collect gateway logs if it still fails.', G.gwLogs]
  ],
  'Gateway service stability': [
    ['Check the gateway service logs for a restart around the time of the error.', G.gwLogs],
    ['If the gateway VM was cloned after installation, do a fresh gateway install on the new host instead.', G.gwSemanticModels],
    'Run one controlled refresh once the gateway service is stable.'
  ],
  'Gateway → source connectivity': [
    ['Test connectivity to the data source from the gateway machine.', G.gwDataSources],
    ['Check Event Viewer > Applications and Services Logs > On-premises data gateway Service.', G.gwDataSources],
    ['Collect and export gateway logs if the cause is still unclear.', G.gwLogs]
  ],
  'Gateway data source mapping': [
    ['Add every on-premises data source of the model to the gateway as a data source/connection.', G.gwDataSources],
    ['Make sure server and database names match exactly between the PBIX and the gateway data source (use the same IP or FQDN in both).', G.gwSemanticModels],
    ['Confirm your account is in the Users tab of that gateway data source, then sign out and back in or clear the browser cache.', G.gwSemanticModels]
  ],
  'Gateway data volume': [
    ['Find the table whose uncompressed data per segment exceeds the gateway limit.', G.gwSemanticModels],
    ['Remove unused high-cardinality text columns, use surrogate keys, or filter/partition history.', G.gwSemanticModels],
    ['Consider DirectQuery or incremental refresh for very large fact tables.', G.incremental]
  ],
  'Gateway TLS / server name': [
    ['Use the server FQDN (the name on the certificate), not the NetBIOS name.', G.gwSemanticModels],
    ['Change it in both the gateway data source and the PBIX, then republish.', G.gwSemanticModels],
    'Run one controlled refresh to confirm.'
  ],
  'Gateway Kerberos SSO': [
    ['Set up an SPN for the gateway service account and configure constrained delegation in Active Directory.', G.gwKerberos],
    ['Confirm the impersonated user is a valid Active Directory account and that cross-domain trusts exist.', G.gwKerberos],
    ['Enable additional gateway logging, reproduce, and check the impersonation entries.', G.gwLogs]
  ],
  'Database access': [
    ['Verify the database name in the connection.', G.gwDataSources],
    ['Confirm the login has permission to open that database.', G.gwDataSources],
    'Run one controlled refresh after the change.'
  ],
  'On-premises data gateway': [
    ['Verify the intended gateway cluster is online.', G.gwTshootPbi],
    ['Verify semantic model mapping to the intended connection.', G.gatewayMapping],
    ['Check source reachability from the gateway host.', G.gwComm]
  ],
  'Source API': [
    ['Honor Retry-After when present.', G.webContents],
    'Reduce request frequency.',
    ['Validate pagination and retry logic.', G.webConnector]
  ],
  'Schema drift': [
    'Inspect current source schema.',
    ['Locate the first step referencing the missing field.', G.pqErrors],
    'Confirm whether the source change is intentional.'
  ],
  'Source / query execution': [
    ['Check how long the same query runs directly against the source.', G.queryDiagnostics],
    ['Look for missing query folding or heavy steps that pull too much data.', G.queryFolding],
    ['Compare with the refresh timeout limits of the Service/capacity and reduce the work (filters, incremental refresh).', G.refreshTimeout]
  ],
  'Network / endpoint': [
    'Confirm the server name and port.',
    ['Test reachability from the actual refresh path (gateway host or cloud).', G.gwComm],
    ['Check firewalls and IP allow-lists on the source.', G.gwTshoot]
  ],
  'Transport security': [
    'Check the certificate chain and expiry on the source endpoint.',
    ['Confirm the refresh path (gateway host) trusts the issuing CA.', G.gwTshoot],
    'Avoid disabling encryption as a fix; correct the certificate instead.'
  ],
  'Power Query privacy': [
    ['Review privacy levels of every source combined in the query.', G.privacyFirewall],
    ['Make sure Desktop and Service use the same privacy level settings.', G.settingsPane],
    ['Restructure queries so sources are combined in a supported way.', G.privacyFirewall]
  ],
  'Power Query refreshability': [
    ['Find the step that builds a URL or path dynamically.', G.dynamicSources],
    ['Use a static base URL with RelativePath/Query options so the Service can validate the source.', G.webContents],
    ['Re-publish and confirm the source shows up in Data source credentials.', G.cloudSources]
  ],
  'Refresh configuration': [
    ['Check the scheduled refresh settings of the semantic model.', G.scheduledRefresh],
    ['Look at the refresh history for repeated failures that disabled it.', G.refreshDisabled],
    ['Fix the underlying failure before re-enabling the schedule.', G.tshootRefresh]
  ],
  'Capacity / mashup resource': [
    ['Check capacity metrics around the refresh time.', G.capacityMetrics],
    ['Reduce data volume or split the refresh (incremental refresh, fewer parallel tables).', G.incremental],
    ['Retry outside peak hours to confirm resource pressure.', G.outOfMemory]
  ]
};
const genericSteps = [
  'Preserve the complete underlying error and affected identity/source.',
  ['Validate the configuration at the identified layer.', G.tshootRefresh],
  ['Change one variable at a time and run a controlled retest.', G.refreshHistory]
];

function stepHtml(step) {
  const [text, url] = Array.isArray(step) ? step : [step, ''];
  if (!url) return esc(text);
  return `${esc(text)} <a class="guide" href="${esc(url)}" target="_blank" rel="noopener noreferrer">How to</a>`;
}
const guideNote = '<p class="privacy">"How to" links open public Microsoft Learn documentation in a new tab. Connection Doctor is not affiliated with Microsoft.</p>';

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

// Remove IDs before matching so digits inside them (e.g. "...4290-..." or "77401aaa") are not read as HTTP status codes.
function forMatching(text) {
  return text.replace(GUID_RE, ' ').replace(LONG_ID_RE, ' ');
}

function contextNotes(rule) {
  const notes = [], desktop = $('desktop').value, gw = $('gateway').value, auth = $('auth').value;
  if (desktop === 'yes') notes.push('Refresh works in Desktop, so the difference is most likely on the Service side (stored credentials, gateway/connection mapping, privacy levels, or the identity used by the Service).');
  if (desktop === 'no') notes.push('Refresh also fails in Desktop, so start with the source, the query, or the credentials themselves before looking at Service configuration.');
  if (gw === 'personal') notes.push('A personal gateway runs under one user and one machine; check that the machine is on and the user is still signed in.');
  if (gw === 'none' && rule && /gateway/i.test(rule.l)) notes.push('You selected no gateway, but the error mentions one. Check whether the model is actually mapped to a gateway connection.');
  if (gw === 'standard' && rule && /gateway/i.test(rule.l)) notes.push('Check the standard gateway cluster status and every member in it, not only the primary node.');
  if (auth === 'oauth' && rule && /OAuth/.test(rule.l)) notes.push('OAuth2 sign-ins are tied to a user and their token can expire or be revoked; re-authentication is the usual first step.');
  if (auth === 'sp' && rule && /OAuth|credentials/i.test(rule.l)) notes.push('With a service principal, check that its client secret or certificate has not expired and that it still has access to the source.');
  if (auth === 'basic' && rule && /credentials|Authentication/i.test(rule.l)) notes.push('With Basic authentication, check whether the password changed or the account was locked.');
  return notes;
}

function analyze() {
  const text = $('error').value.trim(), out = $('result');
  if (!text) return;
  const clean = forMatching(text);
  const matches = rules.filter(x => x.m.test(clean));
  const r = matches[0];
  out.classList.remove('hidden');
  const notes = contextNotes(r);
  const notesHtml = notes.length ? `<h3>Based on the context you selected</h3><ul>${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  if (!r) {
    out.innerHTML = '<h2>No confident pattern match</h2><p><b>Unknown:</b> preserve the full code and underlying message rather than guessing.</p>' + notesHtml;
    return;
  }
  const s = steps[r.l] || genericSteps;
  const others = matches.slice(1, 4);
  const othersHtml = others.length ? `<h3>Other signals in the text</h3><ul>${others.map(x => `<li>${esc(x.c)} (${esc(x.l)})</li>`).join('')}</ul>` : '';
  out.innerHTML = `<h2>${esc(r.c)}</h2><div class="facts"><div class="fact"><small>Confirmed</small>Pattern matched in supplied text.</div><div class="fact"><small>Probable layer</small>${esc(r.l)}</div><div class="fact"><small>Unknown</small>Exact root cause until checks are completed.</div></div><h3>Recommended checks</h3><ol>${s.map(x => `<li>${stepHtml(x)}</li>`).join('')}</ol>${guideNote}${notesHtml}${othersHtml}`;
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
