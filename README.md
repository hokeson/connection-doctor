# Connection Doctor

Privacy-first, open-source Power BI refresh, gateway, authentication, and connection diagnostics.

Live prototype: https://<scrubbed-url-domain>/connection-doctor/

## MVP 0.3

### Error Doctor

- 25+ public error/context families covering OAuth, credentials, gateway, HTTP 401/403/429, timeouts, DNS, TLS, privacy firewall, schema drift, providers, databases and generic refresh failures.
- Output separates **Confirmed**, **Probable layer**, and **Unknown** instead of claiming an RCA from a single error string.
- Privacy scrubber detects common emails, GUIDs, URLs, bearer/JWT tokens, and secret-shaped text and can redact them locally.
- GUIDs and long IDs (Activity ID, Request ID) are ignored when matching, so digits inside them are not mistaken for HTTP 401/403/429.
- Recommended checks and audit findings link ("How to") to the matching public Microsoft Learn guide, opened in a new tab.
- The Desktop refresh / Gateway / Authentication / "When does it fail?" selections add context-specific notes and steps (for example: only sometimes, only scheduled, all models at once).
- The underlying error message (`UnderlyingErrorMessage`, `<ccon>`, `ValueError` details) is diagnosed first. Wrapper codes such as `DM_GWPipeline_*` only say where the refresh failed; when nothing more specific is recognised, the result says so instead of guessing.
- Errors that do not come from a refresh (publishing, opening or creating a model, access requests) are named as out of scope instead of being mapped to refresh rules.
- Specific causes (for example a dropped connection, HTTP 5xx, locked source file, AADSTS codes) rank above the kind of source (Snowflake, PostgreSQL, ...), which ranks above generic wrapper texts.

### Configuration Audit

Upload a JSON inventory or use `sample-config.json`. The audit checks:

- model identification
- obvious DEV/TEST/UAT server drift in PROD
- database environment drift
- connection ID mismatch
- gateway mismatch
- model vs gateway data source: server and database must match exactly, including letter case (optional `gatewayServer` / `gatewayDatabase`)
- authentication declaration / production user-bound OAuth review
- credentials configuration flag
- environment parameter mismatch
- read-only processing
- local browser processing

Every warning and error explains why it matters and what to change. Environment names are normalized, so `PROD`, `PRD`, `Production` and `Live` are treated as production, and DEV/TEST/UAT markers are matched only as whole name parts (`sql-dev`, `test_db`, `uat01`), not inside words such as `latest`.

Audit results can be exported locally as Markdown.

## Example JSON

```json
{
  "environment": "PROD",
  "model": "Sales",
  "server": "sql-prod.example.com",
  "database": "Sales",
  "connectionId": "prod-sales",
  "expectedConnectionId": "prod-sales",
  "gateway": "GW-PROD",
  "expectedGateway": "GW-PROD",
  "gatewayServer": "sql-prod.example.com",
  "gatewayDatabase": "Sales",
  "authentication": "ServicePrincipal",
  "credentialsConfigured": true,
  "parameters": {"Environment": "PROD"}
}
```

Never include passwords, access tokens, refresh tokens, client secrets, customer confidential data, or other secrets.

## Privacy

The current app is static and has no application backend. Error text and JSON files are processed by JavaScript in the browser. The audit is read-only and does not connect to or modify a Power BI tenant.

## Validation plan

Before building subscriptions, login, payments, or a backend, validate the free product with real users.

Initial targets:

- 5 independent testers
- 3 report that it shortened troubleshooting
- 2 submit a new error pattern or audit requirement
- 1 asks for deeper paid help or an environment review

## Product direction

1. Free error troubleshooting
2. Local configuration audit
3. Broader gateway and DEV/TEST/PROD comparison
4. Only after validation: optional expert troubleshooting/environment review

## Principles

- Evidence before diagnosis
- Confirmed / probable / unknown remain separate
- Public-source diagnostic knowledge only
- Read-only diagnostics before remediation
- No employer/customer confidential information
- No Microsoft affiliation

## Development

No build step is required. Open `index.html` locally or use the GitHub Pages workflow.

The diagnosis engine is in `engine.js` (no DOM); `app.js` renders it. Checks with Node:

- `node tests/sanity.js`: regex pitfalls and the TESTING.md scenarios.
- `node tests/regression.js`: public community forum cases graded full / partial / none / misleading, in two sets: the learning set the rules were written from (`tests/forum-cases.js`, 23 threads) and a held-out set of unsolved threads tested before the rules were changed for them (`tests/forum-cases-heldout.js`, 10 threads). Add new threads to a held-out set first, with expectations written before changing rules. Pass a folder with an older version of the app to compare (`node tests/regression.js /path/to/old-checkout`).

## Disclaimer

Connection Doctor is an independent open-source project and is not affiliated with Microsoft. Diagnostic guidance does not replace validation in the affected environment.
