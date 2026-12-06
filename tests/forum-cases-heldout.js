// Held-out set: 10 UNSOLVED public community forum threads (batch 4, 2026-12-06), tested against the deployed
// version after PR #8. These were not used to write the rules in PR #8. Expectations written before PR #9 changes.
// Same grading as forum-cases.js; `not` = text that must NOT appear (wrong advice) for a full hit.
// "Outside refresh" = errors from publishing, opening/creating a model or access requests, which Connection Doctor
// should name as out of scope instead of mapping them to refresh rules.
const OUT = 'Outside refresh (publish, model or access)';
module.exports = [
  {id: '5453828', solved: false, ctx: {},
    text: "Error code: DM_GWPipeline_Gateway_MashupDataAccessError. Underlying error: ODBC: ERROR [HY000] [Snowflake] (4) REST request for URL [URL] failed: CURLerror (curl_easy_perform() failed) - code=60 msg='SSL peer certificate or SSH remote key was not OK'. Fails only when the Snowflake query is merged with a SharePoint query.",
    expect: {full: ['Transport security'], say: /CA bundle|CABundleFile/i, partial: ['Snowflake connection']}},
  {id: '5375848', solved: false, ctx: {},
    text: 'Dataflow Gen2 to Lakehouse: AADSTS70008: The provided authorization code or refresh token has expired due to inactivity. Send a new interactive authorization request for this user and resource.',
    expect: {full: ['Entra ID sign-in (AADSTS)'], say: /70008\b/, not: /700082/, partial: ['Authentication / OAuth token']}},
  {id: '5427495', solved: false, ctx: {},
    text: 'Databricks: certificate chain is unknown',
    expect: {full: ['Transport security'], partial: []}},
  {id: '5400449', solved: false, ctx: {},
    text: 'Dataflow refresh failed: storageAccess failed with status code 403. Runs triggered from Power Automate fail after 50-70 minutes.',
    expect: {full: ['Dataflow / Fabric item'], say: /token/i, partial: ['Authorization']}},
  {id: '5457267', solved: false, ctx: {},
    text: 'Publish failed (500): ModelOperatorOperationFailedException',
    expect: {full: [OUT], partial: [], misleadTop: ['Source service / transient HTTP']}},
  {id: '5453011', solved: false, ctx: {},
    text: 'The Remote end point returned an error (HTTP 401) when approving an access request.',
    expect: {full: [OUT], partial: [], misleadTop: ['Authentication']}},
  {id: '5439177', solved: false, ctx: {},
    text: 'PowerBIEntityNotFound (404) when opening the semantic model.',
    expect: {full: [OUT], partial: []}},
  {id: '5438580', solved: false, ctx: {},
    text: 'Cannot load model. (first load of a DirectQuery report on Dremio)',
    expect: {full: [OUT], partial: []}},
  {id: '5430281', solved: false, ctx: {},
    text: 'CapacityDoesNotSupportPremiumFilesException when creating a semantic model.',
    expect: {full: [OUT], partial: []}},
  {id: '5436491', solved: false, ctx: {},
    text: 'After publishing, the cloud connections are missing in the semantic model settings.',
    expect: {full: ['Gateway data source mapping', OUT], partial: []}}
];
