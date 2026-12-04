# Connection Doctor — Independent MVP Validation

## Purpose
Validate whether a first-time independent tester can use Connection Doctor to identify the diagnostic layer, understand a safe next step, and detect configuration problems without coaching from the project author.

This is a UX and diagnostic-guidance test, not a root-cause-analysis exercise. Connection Doctor must distinguish a likely diagnostic layer from a verified RCA.

## Privacy boundary
Use only anonymous synthetic test data.

Never use:
- customer data;
- Microsoft or Accenture internal information;
- real credentials or authentication tokens;
- confidential logs;
- production identifiers copied from real incidents.

The privacy test values for email, GUID, URL, and token must be synthetic.

## Tester setup
- Use a tester who has not been coached on the expected answer.
- Give the tester only the input described in each scenario.
- Do not explain which layer is expected before the tester finishes.
- Let the tester use Connection Doctor as they naturally would.
- Record whether the tester finds the issue and knows what to do next without help.

## Scenario 1 — OAuth Error Doctor

### Input
`DMTS_OAuthTokenRefreshFailedError: The refresh token has expired.`

### Success criteria
Without hints, the tester should:
1. recognize that the problem is associated with the OAuth/authentication layer;
2. understand an appropriate next diagnostic or remediation step;
3. not be led to believe that Connection Doctor has proven an unverified root cause.

### Failure signals
- Tester cannot identify the relevant diagnostic layer.
- Tester understands the explanation but does not know what to do next.
- Output presents a probable explanation as confirmed RCA.

## Scenario 2 — Gateway Error Doctor

### Input
`The on-premises data gateway is offline or could not be reached.`

### Success criteria
Without hints, the tester should:
1. recognize the gateway layer;
2. understand that the gateway cluster should be checked;
3. understand that connection mapping should be checked;
4. understand that source reachability should be checked.

### Failure signals
- Tester cannot tell whether the issue belongs to the gateway layer.
- The recommended checks are unclear or not actionable.
- The tester needs the project author to explain what to verify.

## Scenario 3 — Configuration Audit

### Input
Use `sample-config.json` from this repository.

### Expected findings
The tester should identify all five intended problems:
1. DEV server used in PROD;
2. incorrect connection ID;
3. UAT gateway used instead of the PROD gateway;
4. OAuth warning;
5. `Environment=DEV` mismatch.

### Privacy sub-test
Run the scrubber/audit flow with anonymous synthetic values representing:
- an email address;
- a GUID;
- a URL;
- a token.

Confirm that the workflow does not require exposing real sensitive values to perform the test.

## Feedback to capture for every scenario
Ask the tester:
1. Did you find the problem?
2. Did you know what to do next?
3. Did Connection Doctor save you time?
4. What was unclear or missing?

Also record whether any hint from the project author was required. If a hint was needed, capture exactly where the tester became blocked.

## MVP acceptance gate
Treat the independent validation as a PASS only when the tester can identify the primary issue/layer and determine a reasonable next step in all three scenarios without coaching.

For Configuration Audit, the tester should also discover all five expected findings.

Treat unclear guidance, required author intervention, missed expected findings, or an unverified RCA presented as fact as actionable UX/content failures rather than tester mistakes.

## Follow-up
Convert each observed failure or ambiguity into a concrete Connection Doctor UX/content improvement. Avoid adding new diagnostic features until the failures from this MVP validation are understood and prioritized.
