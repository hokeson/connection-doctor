// Connection Doctor diagnosis engine. No DOM access, so it runs in the browser and in Node (tests/regression.js).
// Knowledge comes only from public documentation (Microsoft Learn, vendor docs) and public community threads.

// Identifier shapes that must never drive a diagnosis (Activity ID, Request ID, correlation IDs).
const GUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/ig;
const LONG_ID_RE = /\b(?=[0-9a-f]*\d)[0-9a-f]{12,}\b/ig;

// Rule tiers decide the main diagnosis before rule order does:
//   0 = context that changes the meaning of everything else (e.g. a dataflow's own internal storage)
//   1 = a specific cause
//   2 = only the kind of source (Snowflake, PostgreSQL, ...): useful for steps, not a cause
//   3 = wrapper codes and generic texts: say where it failed, not why
// Within a tier, a match in the underlying (inner) error message wins over a match elsewhere, then rule order.
const rules = [
  // Not refresh errors: publishing, opening or creating a model, access requests. Say so instead of guessing a refresh cause.
  {t: 0, m: /ModelOperatorOperationFailedException|PowerBIEntityNotFound|CapacityDoesNotSupportPremiumFiles|Cannot load model|\bpublish(ing)?\b[^.]{0,40}\b(failed|error)|failed to publish|access request|approv\w* (an |the )?access/i, c: 'Not a refresh error', l: 'Outside refresh (publish, model or access)'},
  {t: 0, m: /PowerPlatformDataflows/i, c: 'Dataflow storage or compute engine error (service side)', l: 'Dataflow internal storage (service side)'},

  {m: /\bAADSTS\d{5,8}\b/, c: 'Microsoft Entra sign-in error (AADSTS code)', l: 'Entra ID sign-in (AADSTS)'},
  {m: /DMTS_OAuthTokenRefreshFailedError|refresh token (has )?expired/i, c: 'OAuth token refresh failed', l: 'Authentication / OAuth token'},
  {m: /DMTS_OAuthFailedToGetResourceIdError/i, c: 'OAuth resource unavailable', l: 'OAuth configuration / connector'},
  // Errors documented on the public "Troubleshoot on-premises data gateways" page.
  {m: /DM_GWPipeline_Gateway_DataSourceAccessError|gateway can.?t access the on-premises data source|gateway cannot access the on-premises data source/i, c: 'Gateway reached, data source not accessible', l: 'Gateway → data source access'},
  {m: /DM_GWPipeline_Gateway_SpooledOperationMissing|SpooledOperationMissing/i, c: 'Gateway restarted during refresh', l: 'Gateway service stability'},
  {m: /AdoNetProviderOpenConnectionTimeout/i, c: 'Gateway could not open a connection in time', l: 'Gateway service / host'},
  {m: /don.?t have any gateway installed or configured for the data sources|do not have access to our data source via an on-premises data gateway/i, c: 'No matching gateway data source', l: 'Gateway data source mapping'},
  {m: /uncompressed data on the gateway client has exceeded the limit/i, c: 'Gateway uncompressed data limit exceeded', l: 'Gateway data volume'},
  {m: /server name provided doesn.?t match the server name on the SQL Server SSL certificate/i, c: 'Server name does not match the SSL certificate', l: 'Gateway TLS / server name'},
  {m: /FailedToImpersonateUserException|ImpersonationLevel:\s*Identification/i, c: 'Kerberos impersonation failed', l: 'Gateway Kerberos SSO'},
  {m: /GatewayUnreachable|gateway.*(offline|unreachable|not reachable|could not be reached|cannot be reached|can.?t be reached|unavailable|not responding)|offline.*gateway/i, c: 'Gateway unavailable', l: 'On-premises data gateway'},
  {m: /Job instance failed without detail error|(error )?code\W{0,3}20302\b|ModelBuilderEvaluationCancellationResult|Refresh Dataflow failed with status|storageAccess/i, c: 'Dataflow or Fabric item failed', l: 'Dataflow / Fabric item'},
  {m: /native (database )?quer(y|ies)[^.]*(permission|approv|not supported|aren.?t supported)/i, c: 'Native database query needs approval', l: 'Native database query approval'},
  {m: /cannot connect to the database|cannot open database .* requested by the login/i, c: 'Database not accessible', l: 'Database access'},
  {m: /missing credentials|invalid credentials|InvalidConnectionCredentials|login failed for user|credentials.*invalid|credentials.*expired/i, c: 'Credentials issue', l: 'Stored credentials / connection'},
  {m: /placed in a state by user|prevents it from being opened or locked|being used by another process|file is locked|locked for editing/i, c: 'Source file is locked or in use', l: 'File locked at source'},
  {m: /out of memory|resource governing|memory limit|exceed(s|ed)? the (available )?memory|not enough memory|enough memory to|0x0000DEAD/i, c: 'Memory / resource limit', l: 'Capacity / mashup resource'},
  {m: /\(50[0234]\)|\b50[234]\b:?\s*(bad gateway|service unavailable|gateway time-?out)|bad gateway|service unavailable|internal (service|server) error|error is transient|transient error/i, c: 'Source service error (HTTP 5xx / transient)', l: 'Source service / transient HTTP'},
  {m: /forcibly closed|connection reset|wsarecv|reading from stream|read data from the transport connection|transport connection|connection was closed|established connection was aborted|failure when receiving data from the peer/i, c: 'Connection dropped during data transfer', l: 'Connection dropped mid-transfer'},
  {m: /\b[\w.]+\s*:\s*Request failed\b/i, c: 'Source request failed (check the refresh path)', l: 'Gateway host → cloud source (mashup)'},
  {m: /network-related or instance-specific error/i, c: 'SQL Server not reachable from the refresh path', l: 'Network path gateway → SQL Server'},
  {m: /\b429\b|too many requests|rate.?limit/i, c: 'HTTP 429 / throttling', l: 'Source API'},
  {m: /\b401\b|\bunauthorized\b/i, c: 'HTTP 401 / Unauthorized', l: 'Authentication'},
  {m: /\b403\b|forbidden|access.?denied/i, c: 'HTTP 403 / Access denied', l: 'Authorization'},
  // \b keeps "...OpenConnectionTimeoutError" from also reading as a slow query.
  {m: /\btime-?outs?\b|timed out|TimeoutException/i, c: 'Timeout', l: 'Source / query execution'},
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

  {t: 2, m: /OLE DB|ODBC error|Npgsql/i, c: 'Provider error', l: 'Driver / source provider'},
  {t: 2, m: /Web.Contents|web data source/i, c: 'Web source refresh', l: 'Power Query Web connector'},
  {t: 2, m: /Snowflake/i, c: 'Snowflake connectivity', l: 'Snowflake connection'},
  {t: 2, m: /PostgreSQL|PostgreSql/i, c: 'PostgreSQL connectivity', l: 'PostgreSQL connection'},
  {t: 2, m: /MySQL/i, c: 'MySQL connectivity', l: 'MySQL connection'},
  {t: 2, m: /SQL Server|Sql.Database|MSSQL|Microsoft SQL/i, c: 'SQL Server connectivity', l: 'SQL Server connection'},
  {t: 2, m: /Expression.Error/i, c: 'Expression.Error', l: 'Power Query expression'},

  {t: 3, m: /DM_GWPipeline_Gateway_MashupDataAccessError/i, c: 'Gateway reached; the data source or query failed', l: 'Gateway → data source / mashup'},
  {t: 3, m: /DM_GWPipeline_UnknownError|unknown error in data gateway/i, c: 'Unknown error in data gateway', l: 'Gateway → source connectivity'},
  {t: 3, m: /DM_GWPipeline_\w+/i, c: 'Gateway pipeline error: read the underlying error', l: 'Gateway pipeline (read the underlying error)'},
  {t: 3, m: /refresh failed|last refresh failed/i, c: 'Generic refresh failure', l: 'Unknown until more evidence'}
];

// Public guides. Connection Doctor is independent; these links only point to public documentation.
const L = 'https://learn.microsoft.com/en-us/';
const G = {
  refreshData: L + 'power-bi/connect-data/refresh-data',
  importMemory: L + 'power-bi/connect-data/refresh-data#semantic-models-in-import-mode',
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
  mashup: L + 'power-bi/connect-data/service-gateway-mashup-on-premises-cloud',
  conditionalAccess: L + 'entra/identity/conditional-access/troubleshoot-conditional-access',
  aadsts: L + 'entra/identity-platform/reference-error-codes',
  gwTshootPbi: L + 'power-bi/connect-data/service-gateway-onprem-tshoot',
  gwDataSources: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#data-sources',
  gwSemanticModels: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#semantic-models',
  gwKerberos: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#kerberos',
  gwLogs: L + 'power-bi/connect-data/service-gateway-onprem-tshoot#export-logs-for-a-support-ticket',
  gwTshoot: L + 'data-integration/gateway/service-gateway-tshoot',
  gwComm: L + 'data-integration/gateway/service-gateway-communication',
  gwProxy: L + 'data-integration/gateway/service-gateway-proxy-setup-guide',
  gwRestart: L + 'data-integration/gateway/service-gateway-restart',
  gwPowerShell: L + 'powershell/module/datagateway/get-datagatewayclusterstatus',
  gwPersonal: L + 'power-bi/connect-data/service-admin-troubleshooting-power-bi-personal-gateway',
  webContents: L + 'powerquery-m/web-contents',
  webConnector: L + 'power-query/connectors/web/web',
  privacyFirewall: L + 'power-query/data-privacy-firewall',
  nativeQuery: L + 'power-query/native-database-query',
  queryFolding: L + 'power-bi/guidance/power-query-folding',
  queryDiagnostics: L + 'power-query/query-diagnostics',
  incremental: L + 'power-bi/connect-data/incremental-refresh-overview',
  capacityMetrics: L + 'fabric/enterprise/metrics-app-install',
  capacityErrors: L + 'fabric/enterprise/capacity-planning-troubleshoot-errors',
  pqErrors: L + 'power-query/dealing-with-errors',
  largeModels: L + 'power-bi/enterprise/service-premium-large-models',
  publish: L + 'power-bi/create-reports/desktop-upload-desktop-files',
  directQuery: L + 'power-bi/connect-data/desktop-directquery-about',
  snowflakeOdbc: 'https://docs.snowflake.com/en/developer-guide/odbc/odbc-parameters',
  pbiKnownIssues: L + 'power-bi/troubleshoot/known-issues/power-bi-known-issues',
  fabricKnownIssues: L + 'fabric/get-started/fabric-known-issues',
  dataflowRefresh: L + 'fabric/data-factory/dataflow-gen2-refresh',
  dataflowActivity: L + 'fabric/data-factory/dataflow-activity',
  dataflowCompute: L + 'power-bi/transform-model/dataflows/dataflows-premium-workload-configuration',
  snowflake: L + 'power-query/connectors/snowflake',
  snowflakeAllowlist: 'https://docs.snowflake.com/en/sql-reference/functions/system_allowlist',
  postgres: L + 'power-query/connectors/postgresql',
  mysql: L + 'power-query/connectors/mysql-database',
  sqlConnectivity: L + 'troubleshoot/sql/database-engine/connect/resolve-connectivity-errors-checklist',
  sqlNetworkError: L + 'troubleshoot/sql/database-engine/connect/network-related-or-instance-specific-error-occurred-while-establishing-connection'
};

const knownIssuesStep = ['If it started suddenly without any change on your side, check the Power BI and Fabric known issues and the service status before changing your setup.', G.pbiKnownIssues];

// Each step is [text, guide URL]; a step without a fitting public guide is a plain string.
const steps = {
  'Outside refresh (publish, model or access)': [
    'This error does not come from a data refresh, so the refresh checks of Connection Doctor do not apply. It comes from publishing, opening or creating a model, or from an access request in the Power BI / Fabric service.',
    'Note the exact operation, the time and the Request ID / Activity ID shown with the error; support needs them.',
    knownIssuesStep,
    'Try once more in a private browser window; if it repeats, check the hints above or open a support request.'
  ],
  'Dataflow internal storage (service side)': [
    ['DataSourceKind = PowerPlatformDataflows means the failing connection is the dataflow\'s own internal storage or compute engine, not your SQL Server or source. Changing your source or gateway will not fix it.', G.dataflowCompute],
    ['Check the Fabric known issues and service status for dataflow problems around that time.', G.fabricKnownIssues],
    ['Check the dataflow\'s Enhanced compute engine setting (for example On vs Optimized) and whether a linked/computed table is involved; try the other setting as a workaround.', G.dataflowCompute],
    'If it persists without changes on your side, open a support request with the Request ID and timestamp.'
  ],
  'Entra ID sign-in (AADSTS)': [
    ['Sign in again for that data source (Data source credentials or the cloud/gateway connection) with the intended account.', G.expiredCreds],
    ['If the code points to a policy (MFA, Conditional Access, location), compare the sign-in conditions of the Service or gateway with your own.', G.conditionalAccess],
    ['For production, use an account or service principal whose sign-in does not depend on a person being active.', G.sharedConnections]
  ],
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
    ['Check that the authentication method of the connection is the one the source accepts (Basic vs Windows, NTLM vs Kerberos, OAuth). Desktop may silently use your Windows sign-in while the Service uses the stored method.', G.gwDataSources],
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
    ['Test connectivity to the source from the gateway machine itself, then collect gateway logs if it still fails.', G.gwLogs],
    knownIssuesStep
  ],
  'Gateway service stability': [
    ['Check the gateway service logs for a restart around the time of the error.', G.gwLogs],
    ['If the gateway VM was cloned after installation, do a fresh gateway install on the new host instead.', G.gwSemanticModels],
    'Run one controlled refresh once the gateway service is stable.'
  ],
  'Gateway service / host': [
    ['This is a timeout while the gateway opens the connection, not a slow query. Check the gateway status in the Service (Manage connections and gateways) or with the DataGateway PowerShell module; the Windows Services list can show "Running" while the gateway is not healthy.', G.gwPowerShell],
    ['Restart the gateway service (or the gateway host) and run one controlled refresh.', G.gwRestart],
    ['Run the Network ports test in the gateway app and check CPU/memory on the host at the failure time.', G.gwComm],
    ['If the gateway version is old, update it; then collect gateway logs if the timeouts return.', G.gwTshoot]
  ],
  'Gateway → source connectivity': [
    ['Test connectivity to the data source from the gateway machine.', G.gwDataSources],
    ['Check Event Viewer > Applications and Services Logs > On-premises data gateway Service.', G.gwDataSources],
    ['Collect and export gateway logs if the cause is still unclear.', G.gwLogs]
  ],
  'Gateway → data source / mashup': [
    ['The gateway answered, so it is online. The failure happened while it ran the query against the source. The real cause is in the underlying error message (UnderlyingErrorMessage / DataSource.Error details); diagnose that text.', G.gwDataSources],
    ['Run the same query from the gateway host (same drivers, same network path, same credentials as the gateway connection).', G.gwComm],
    ['Collect gateway logs for the failure time if the underlying message is missing.', G.gwLogs]
  ],
  'Gateway pipeline (read the underlying error)': [
    ['DM_GWPipeline codes only say the refresh went through a gateway. Find the underlying error message in the details and paste that part here for a specific diagnosis.', G.gwTshootPbi],
    ['Check that the gateway cluster and every member are online.', G.gwTshootPbi],
    ['Collect gateway logs for the failure time.', G.gwLogs]
  ],
  'Gateway data source mapping': [
    ['Add every on-premises data source of the model to the gateway as a data source/connection.', G.gwDataSources],
    ['Make sure server and database names match exactly between the PBIX and the gateway data source, including upper/lower case and FQDN vs short name (use the same spelling in both).', G.gwSemanticModels],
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
    ['Check that the gateway host was on and awake at the failure time (sleep, Windows updates, VM schedules, lost network).', G.gwTshoot],
    ['Restart the gateway service if it shows as running but the Service reports it offline.', G.gwRestart],
    ['Verify semantic model mapping to the intended connection.', G.gatewayMapping],
    ['Check that the gateway host can reach the Azure Service Bus endpoints (Network ports test).', G.gwComm]
  ],
  'Dataflow / Fabric item': [
    ['Open the dataflow in the workspace where it runs and publish (save) it again; items copied, deployed or imported can fail until published in that workspace.', G.dataflowRefresh],
    ['Check the refresh history for the failing query or table and its connections, including the data destination (lakehouse/warehouse) and the connection owner.', G.dataflowRefresh],
    ['For a pipeline Dataflow activity, check that it still points to the right workspace and dataflow ID.', G.dataflowActivity],
    ['Check capacity usage at the failure time and the Fabric known issues.', G.fabricKnownIssues],
    'Generic codes (for example 20302 or ModelBuilderEvaluationCancellationResult) give no cause; if a republish does not help, duplicate the dataflow as a workaround and open a support request with the Request ID.'
  ],
  'Native database query approval': [
    ['A native SQL statement (Value.NativeQuery or a SQL statement in the connector) must be approved. In Desktop, run it once and approve it, then republish.', G.nativeQuery],
    ['If the query text changed, it needs approval again; check that the published query matches the approved one.', G.nativeQuery],
    'Confirm the account in the connection has permission on every object the native query uses.'
  ],
  'File locked at source': [
    'The source file is open or locked by another user or process (for example an Access database in use, or an Excel file being edited). The gateway itself is working.',
    'Close the file on other machines, or point the refresh at a copy that nobody opens.',
    'Schedule the refresh when nobody uses the file, and check that the gateway service account can open it read-only.'
  ],
  'Source service / transient HTTP': [
    ['HTTP 5xx and "transient" errors come from the source service or something in front of it (API, proxy). Retry once and check the source\'s status page.', G.webContents],
    ['Reduce the load per refresh: page smaller, request fewer columns, and avoid many parallel calls.', G.webConnector],
    'For unstable APIs, stage the data first (export to storage, a lakehouse or a database on a schedule) and refresh the model from that copy.',
    ['If the source sits behind the gateway, check proxy/firewall logs on the gateway side for the same time.', G.gwProxy]
  ],
  'Connection dropped mid-transfer': [
    'The connection opened but was closed while data was moving. That points to the network path or the source, not to credentials or mapping.',
    ['Check firewalls, proxies, VPNs and TLS inspection between the refresh path (gateway host or cloud) and the source for idle or session timeouts and connection resets.', G.gwProxy],
    'Check whether the source throttles or limits long or large requests (API limits, query time limits) and what time into the refresh it fails.',
    ['Reduce what one refresh pulls: filter earlier, keep query folding, split large tables, or use incremental refresh.', G.incremental],
    'If it keeps happening, take a network trace on the gateway host during a failing refresh.'
  ],
  'Gateway host → cloud source (mashup)': [
    ['If the model combines on-premises and cloud sources, all of them are refreshed through the gateway, including the cloud ones. The gateway host must reach the cloud source too.', G.mashup],
    ['Test the cloud URL from the gateway host (browser or PowerShell) and check its proxy settings and outbound firewall.', G.gwProxy],
    ['Allow cloud connections to refresh through the gateway (or add the cloud source to the gateway connections), and check its credentials there.', G.mashup],
    'Without a gateway, check the URL, the site permissions and the credentials of the cloud connection.'
  ],
  'Network path gateway → SQL Server': [
    ['The client could not reach SQL Server at all. Test from the gateway host: server name, port (1433 by default) and, for a named instance, the SQL Server Browser service (UDP 1434).', G.sqlNetworkError],
    ['Check firewalls between the gateway and the server and that SQL Server accepts remote TCP connections.', G.sqlConnectivity],
    'If it works for a while after a gateway restart and then fails again, look for an unstable link: VPN or tunnel drops, changing IPs, NAT or idle timeouts.',
    ['Use the same server name in the PBIX and the gateway connection, ideally the FQDN.', G.gwSemanticModels]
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
    ['A full refresh of an import model needs about twice the model\'s memory, because the old copy keeps serving queries. Compare the model size x2 with the capacity\'s memory limit.', G.importMemory],
    ['"M evaluation exceeded the memory limit" / 0x0000DEAD is the Power Query (mashup) container: simplify heavy steps (merges, sorts, buffers) and keep query folding.', G.queryFolding],
    ['Check capacity metrics around the refresh time.', G.capacityMetrics],
    ['Reduce data volume or split the refresh (incremental refresh, partitions, fewer parallel tables).', G.incremental]
  ],
  'Power Query Web connector': [
    ['Check the HTTP status in the error and call the same URL outside Power BI with the same credentials.', G.webContents],
    ['Use a static base URL with RelativePath/Query so the Service can refresh it.', G.dynamicSources],
    ['Check paging, timeouts and API limits of the service.', G.webConnector]
  ],
  'Snowflake connection': [
    ['Check the Snowflake connector requirements and the driver on the gateway host.', G.snowflake],
    ['Run SELECT SYSTEM$ALLOWLIST() in Snowflake and allow every listed host (including the stage / S3 or Blob hosts used for result downloads) through the gateway\'s firewall and proxy.', G.snowflakeAllowlist],
    'Compare the warehouse size and query time with the failure time.'
  ],
  'PostgreSQL connection': [
    ['Check the PostgreSQL connector prerequisites on the refresh path (Npgsql provider on the gateway host, TLS settings).', G.postgres],
    'If it fails after a long time, check server-side timeouts (statement_timeout, idle timeouts) and connection limits.',
    ['For a cloud-hosted PostgreSQL (for example Azure), consider a cloud connection without the gateway.', G.cloudSources]
  ],
  'MySQL connection': [
    ['Install the MySQL Connector/NET version required by the connector on the gateway host, not only on your PC.', G.mysql],
    'Check that the MySQL user may connect from the gateway host\'s address.',
    ['Test the connection from the gateway host.', G.gwDataSources]
  ],
  'SQL Server connection': [
    ['Test the connection from the actual refresh path (gateway host) with the same server name.', G.sqlConnectivity],
    ['Check the login, the database and the encryption settings of the connection.', G.gwDataSources],
    ['Compare the server name in the PBIX and the gateway connection.', G.gwSemanticModels]
  ],
  'Driver / source provider': [
    'Compare the provider/driver version on the gateway host with the one on the machine where Desktop works.',
    ['Read the provider\'s own message under the error.', G.pqErrors],
    ['Test the connection from the gateway host.', G.gwDataSources]
  ]
};
const genericSteps = [
  'Preserve the complete underlying error and affected identity/source.',
  ['Validate the configuration at the identified layer.', G.tshootRefresh],
  ['Change one variable at a time and run a controlled retest.', G.refreshHistory]
];
const unknownSteps = [
  'Paste the complete error, including the details section (underlying error message, DataSource.Error / Reason, data source kind and path). The first line alone rarely names the cause.',
  ['Check the refresh history for when it started failing and what changed around then.', G.refreshHistory],
  knownIssuesStep
];

// Extra steps that depend on details in the text or on the selected context. They go first.
// s may be a function of the text, for steps that quote it.
const aadstsCode = t => (t.match(/\bAADSTS(\d{5,8})\b/) || [])[1];
const hints = [
  {l: /Outside refresh/, m: /ModelOperatorOperationFailedException|\bpublish/i, s: ['Publishing failed on the service side. Check that you can still publish to that workspace (role, capacity assigned and running, model size limits) and retry; a 500 here is not caused by your data source.', G.publish]},
  {l: /Outside refresh/, m: /CapacityDoesNotSupportPremiumFiles/i, s: ['The workspace\'s semantic model storage format (large format) and its capacity do not fit together. Check the workspace license mode and capacity, and the large semantic model storage format setting.', G.largeModels]},
  {l: /Outside refresh/, m: /PowerBIEntityNotFound/i, s: 'PowerBIEntityNotFound: the item (model, report, workspace) was not found for you. Check that it still exists, was not moved or deleted, and that you still have access to the workspace; reopen it from the workspace list.'},
  {l: /Outside refresh/, m: /Cannot load model/i, s: ['"Cannot load model" when a report opens: for DirectQuery or live connection models, the source must answer when the report loads. Check the source and its gateway/cloud connection for DirectQuery, then reload.', G.directQuery]},
  {l: /Outside refresh/, m: /access request|approv\w* (an |the )?access/i, s: 'Approving an access request failed. Try approving from the item\'s Manage permissions page instead of the e-mail link, and check that the approver still has permission to share the item.'},
  {l: /Entra ID/, m: /\bAADSTS\d{5,8}\b/, s: t => [`Your code is AADSTS${aadstsCode(t)}. Look up exactly this code (not a similar one) in the public Microsoft Entra error code reference.`, G.aadsts]},
  {l: /Entra ID|OAuth token/, m: /AADSTS70008\b/, s: ['AADSTS70008: the stored authorization code or refresh token expired due to inactivity and Entra wants a new interactive sign-in. Delete and recreate the connection (not only edit it) and sign in again, ideally in a private window with only the intended account signed in.', G.aadsts]},
  {l: /Stored credentials/, m: /MySql|MySQL/i, s: ['For MySQL through a gateway, an "invalid credentials" error can come from a missing or wrong MySQL Connector/NET version on the gateway host. Install the version the connector requires there.', G.mysql]},
  {l: /Stored credentials/, m: /PostgreSQL|PostgreSql|Npgsql/i, s: ['For PostgreSQL through a gateway, check the Npgsql provider and TLS settings on the gateway host before re-entering credentials.', G.postgres]},
  {l: /Stored credentials/, m: /OData|Business Central|NAV|SharePoint Server|Windows/i, s: ['If Desktop works but the Service always says invalid: the server may accept only NTLM/Kerberos (Windows) authentication. Use Windows authentication on the gateway connection, or Kerberos constrained delegation for SSO.', G.gwKerberos]},
  {l: /Stored credentials/, m: /BigQuery|OAuth|Google|Salesforce|Dynamics/i, s: ['If it works after re-entering and fails again after hours or days, the OAuth sign-in is expiring. Use a service account or service principal for the connection.', G.sharedConnections]},
  {l: /Stored credentials/, ctx: c => c.auth === 'oauth' || c.pattern === 'intermittent', s: ['If the error returns after a while even though you re-entered the credentials, a token is expiring; use a service account / service principal for scheduled refresh.', G.oauthRefresh]},
  {l: /Stored credentials/, ctx: c => c.gateway === 'standard', s: ['A gateway connection is used only when server and database in the PBIX match the gateway data source exactly, including upper/lower case. Otherwise the Service shows missing or invalid credentials even though the gateway credentials are fine.', G.gwSemanticModels]},
  {l: /Stored credentials|Gateway data source mapping/, m: /Published, but disconnected/i, s: ['"Published, but disconnected" means the model is not bound to any gateway/cloud connection. Map it in Gateway and cloud connections; if no connection is offered, compare server and database names (exact spelling and case).', G.settingsPane]},
  {l: /Entra ID|OAuth token/, m: /AADSTS700082\b|inactive for 90/i, s: ['AADSTS700082: the refresh token expired due to inactivity (not used for 90 days by default). Sign in again; for production, use a service principal or an account that refreshes regularly.', G.aadsts]},
  {l: /Entra ID/, m: /AADSTS5007[69]/, s: ['AADSTS50076/50079: multi-factor authentication is required for this sign-in. Use an identity that is allowed to refresh without interactive MFA (service principal) or adjust the policy.', G.conditionalAccess]},
  {l: /Entra ID/, m: /AADSTS7000222|AADSTS7000215/, s: ['AADSTS7000222/7000215: the client secret is expired or wrong. Create a new secret for the app registration and update the connection.', G.aadsts]},
  {l: /Entra ID/, m: /AADSTS53003/, s: ['AADSTS53003: blocked by Conditional Access. Check the sign-in log for which policy applied to the Service or gateway location.', G.conditionalAccess]},
  {l: /Entra ID|OAuth token/, m: /forcibly closed|connection reset/i, s: ['The text also shows a dropped connection. After signing in again, if it still fails, check the network path (proxy, firewall) used for this source; routing the connection through the gateway can help when the cloud path is unstable.', G.gwProxy]},
  {l: /Transport security/, m: /DM_GWPipeline|gateway/i, s: ['The refresh ran through an on-premises data gateway, so the gateway host must trust the certificate chain, not your PC. Check for a proxy or SSL inspection on the gateway host that replaces the certificate.', G.gwProxy]},
  {l: /Transport security/, m: /merge|merged|combin|SharePoint|DM_GWPipeline/i, s: ['If it fails only when this source is combined with another one: a query that combines a gateway source with a cloud source is evaluated entirely on the gateway, so the cloud source is then reached from the gateway host and its certificate must be trusted there. Map the other source to a cloud connection if the combination does not need the gateway.', G.mashup]},
  {l: /Transport security/, m: /Snowflake/i, s: ['The Snowflake ODBC driver checks certificates against its own CA bundle file (CABundleFile), not only the Windows certificate store. A corporate root CA from SSL inspection must be added to that bundle, or Snowflake hosts (SELECT SYSTEM$ALLOWLIST()) excluded from inspection.', G.snowflakeOdbc]},
  {l: /Dataflow \/ Fabric/, m: /storageAccess|after (about |~)?\d{2,3}\s*(-\s*\d{2,3}\s*)?min|Power Automate/i, s: ['If it fails only after about an hour, or only when started from Power Automate, a token issued at the start is expiring before the end (storageAccess 403 near the end of a run). Make the run shorter (split, incremental refresh) and compare with a scheduled refresh started in the service.', G.tshootRefresh]},
  {l: /Connection dropped|Source service/, m: /Snowflake/i, s: ['Snowflake downloads larger results from cloud storage hosts (stage). Run SELECT SYSTEM$ALLOWLIST() and allow all listed hosts, including the stage hosts, through the gateway firewall/proxy and any TLS inspection.', G.snowflakeAllowlist]},
  {l: /Connection dropped/, m: /OData|Business Central|Dynamics/i, s: ['Business Central / OData sources throttle and close long requests on big tables. Filter or page large tables, load only needed columns, and avoid many parallel queries.', G.webConnector]},
  {l: /Connection dropped|Source service/, m: /PostgreSQL|PostgreSql/i, s: ['A PostgreSQL connection that drops after many minutes is often a server or firewall timeout. Shorten the load (incremental refresh) or, for cloud-hosted PostgreSQL, use a cloud connection without the gateway.', G.postgres]},
  {l: /Dataflow \/ Fabric/, m: /status:\s*NotFound/i, s: ['"Refresh Dataflow failed with status: NotFound" usually means the activity points to a dataflow that does not exist in that workspace context yet. Open the dataflow there and publish it, then rerun the pipeline.', G.dataflowActivity]},
  {l: /Source \/ query execution/, ctx: c => c.pattern === 'scheduled' || c.pattern === 'intermittent', s: ['Fails on schedule but works manually: compare the scheduled time with other refreshes on the same capacity and gateway, source maintenance or backup windows, and the load on the gateway host at that time. Move the schedule to test this.', G.scheduledRefresh]},
  {l: /Network path gateway/, ctx: c => c.pattern === 'intermittent', s: 'You said it fails only sometimes: an unstable network link (VPN, tunnel, NAT) between the gateway and SQL Server is more likely than a configuration error.'}
];

// Pulls the inner messages a refresh error wraps, so they can be diagnosed first.
function innerMessages(text) {
  const out = [];
  const add = s => { if (s && s.trim()) out.push(s.replace(/\\"/g, '"').trim()); };
  for (const m of text.matchAll(/UnderlyingErrorMessage[^]*?"value"\s*:\s*"((?:[^"\\]|\\.)*)"/gi)) add(m[1]);
  for (const m of text.matchAll(/<ccon>([^]*?)<\/ccon>/gi)) add(m[1]);
  for (const m of text.matchAll(/(?:ValueError\.(?:Message|Reason)|CredentialError\.Reason)[^]*?"value"\s*:\s*"((?:[^"\\]|\\.)*)"/gi)) add(m[1]);
  for (const m of text.matchAll(/(?:Underlying error(?: message)?|ValueError\.Message|ValueError\.Reason)\s*[:=]\s*([^\n]+)/gi)) add(m[1]);
  return out;
}

// Remove IDs before matching so digits inside them (e.g. "...4290-..." or "77401aaa") are not read as HTTP status codes.
function forMatching(text) {
  return text.replace(GUID_RE, ' ').replace(LONG_ID_RE, ' ');
}

function contextNotes(rule, ctx) {
  const notes = [], c = ctx || {};
  if (c.desktop === 'yes') notes.push('Refresh works in Desktop, so look at what differs in the Service\'s refresh path: the gateway host (network, proxy, drivers), stored credentials and authentication method, connection mapping, and privacy levels.');
  if (c.desktop === 'no') notes.push('Refresh also fails in Desktop, so start with the source, the query, or the credentials themselves before looking at Service configuration.');
  if (c.pattern === 'intermittent') notes.push('It fails only sometimes, so look for something that changes between runs: network drops (VPN, firewall or proxy timeouts), source throttling or load, capacity pressure, gateway host load. Wrong credentials or mapping usually fail every time.');
  if (c.pattern === 'scheduled') notes.push('It fails only on schedule: compare scheduled and manual run times. Typical causes are other refreshes on the same capacity or gateway at that time, source maintenance windows, a gateway host that is asleep or busy, or a different identity/connection used by the schedule.');
  if (c.pattern === 'allModels') notes.push('All models or sources fail at once, so the cause is probably shared: usually the gateway host or service (check its status and restart the gateway service) or the network, not the credentials of one source.');
  if (c.gateway === 'personal') notes.push('A personal gateway runs under one user and one machine; check that the machine is on and the user is still signed in.');
  if (c.gateway === 'none' && rule && /gateway/i.test(rule.l)) notes.push('You selected no gateway, but the error mentions one. Check whether the model is actually mapped to a gateway connection.');
  if (c.gateway === 'standard' && rule && /gateway/i.test(rule.l)) notes.push('Check the standard gateway cluster status and every member in it, not only the primary node.');
  if (c.auth === 'oauth' && rule && /OAuth/.test(rule.l)) notes.push('OAuth2 sign-ins are tied to a user and their token can expire or be revoked; re-authentication is the usual first step.');
  if (c.auth === 'sp' && rule && /OAuth|credentials|Entra/i.test(rule.l)) notes.push('With a service principal, check that its client secret or certificate has not expired and that it still has access to the source.');
  if (c.auth === 'basic' && rule && /credentials|Authentication/i.test(rule.l)) notes.push('With Basic authentication, check whether the password changed or the account was locked.');
  return notes;
}

// Returns {rule, matches, inner, steps, notes, specific}. rule is null when nothing matched.
function diagnose(text, ctx) {
  const c = ctx || {}, clean = forMatching(text), inner = innerMessages(clean);
  const innerText = inner.join('\n');
  const matches = rules
    .map((r, i) => ({r, i, inInner: inner.length > 0 && r.m.test(innerText)}))
    .filter(x => x.inInner || x.r.m.test(clean))
    .sort((a, b) => (a.r.t || 1) - (b.r.t || 1) || (b.inInner - a.inInner) || a.i - b.i)
    .map(x => x.r);
  const seen = new Set(), dedup = matches.filter(r => !seen.has(r.l) && seen.add(r.l));
  const rule = dedup[0] || null;
  // Once something specific matched, the catch-all texts add nothing to "other signals".
  const noise = /^(Gateway pipeline \(read the underlying error\)|Unknown until more evidence)$/;
  const uniq = rule && (rule.t || 1) < 3 ? dedup.filter(r => r === rule || !noise.test(r.l)) : dedup;
  const notes = contextNotes(rule, c);
  if (!rule) return {rule, matches: [], inner, steps: unknownSteps, notes, specific: false};
  const extra = hints.filter(h => h.l.test(rule.l) && (!h.m || h.m.test(clean)) && (!h.ctx || h.ctx(c))).map(h => typeof h.s === 'function' ? h.s(clean) : h.s);
  const specific = (rule.t || 1) < 3;
  const base = steps[rule.l] || genericSteps;
  // For out-of-scope errors the "this is not a refresh error" statement comes before any hint.
  const ordered = rule.t === 0 && /^Outside refresh/.test(rule.l) ? [base[0], ...extra, ...base.slice(1)] : [...extra, ...base];
  return {rule, matches: uniq, inner, steps: specific ? ordered : [...ordered, ...unknownSteps.slice(0, 1)], notes, specific};
}

if (typeof module !== 'undefined' && module.exports) module.exports = {rules, steps, G, diagnose, innerMessages, forMatching, contextNotes, GUID_RE, LONG_ID_RE};
