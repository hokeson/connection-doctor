// Small checks for known regex pitfalls and the TESTING.md scenarios. Usage: node tests/sanity.js
'use strict';
const {diagnose} = require('../engine.js');
const checks = [
  ['DMTS_OAuthTokenRefreshFailedError: The refresh token has expired.', 'Authentication / OAuth token'],
  ['The on-premises data gateway is offline or could not be reached.', 'On-premises data gateway'],
  ['Refresh failed. Activity ID: 4290a1b2-1c2d-4e5f-8a9b-0c1d2e3f4a5b Request ID: 77401aaa77401aaa', 'Unknown until more evidence'],
  ['Error code: DM_GWPipeline_Gateway_SomethingNew', 'Gateway pipeline (read the underlying error)'],
  ['Something went wrong', null],
  ['CredentialError.Reason: AccessUnauthorized', null],
  ['{"code":"DM_GWPipeline_Gateway_MashupDataAccessError","details":[{"code":"DM_ErrorDetailNameCode_UnderlyingErrorMessage","detail":{"type":1,"value":"The M evaluation exceeded the memory limit."}}]}', 'Capacity / mashup resource'],
  ['Error code: DM_GWPipeline_Gateway_MashupDataAccessError', 'Gateway → data source / mashup'],
  ['Expression.Error: The key didn\'t match any rows in the table.', 'Schema / navigation'],
  ['DataSource.Error: Web.Contents failed to get contents from \'[URL]\' (404): Not Found', 'Power Query Web connector'],
  ['AADSTS7000222: The provided client secret keys are expired.', 'Entra ID sign-in (AADSTS)'],
  ['Error code: DM_GWPipeline_Gateway_AdoNetProviderOpenConnectionTimeoutError', 'Gateway service / host'],
  ['Missing credentials. Status: Published, but disconnected.', 'Stored credentials / connection'],
  ['Publish (500): ModelOperatorOperationFailedException', 'Outside refresh (publish, model or access)'],
  ['Web.Contents failed to get contents (503): Service Unavailable', 'Source service / transient HTTP']
];
let bad = 0;
for (const [text, want] of checks) {
  const d = diagnose(text, {}), got = d.rule ? d.rule.l : null;
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${JSON.stringify(text).slice(0, 70)} -> ${got}${ok ? '' : ' (want ' + want + ')'}`);
}
const others = diagnose('Error code: DM_GWPipeline_Gateway_AdoNetProviderOpenConnectionTimeoutError', {}).matches.map(r => r.l);
if (others.includes('Source / query execution')) { bad++; console.log('FAIL open-connection timeout also reported as slow query'); }
console.log(bad ? `${bad} failed` : 'all passed');
process.exitCode = bad ? 1 : 0;
