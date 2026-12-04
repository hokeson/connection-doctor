# Connection Doctor

Privacy-first, open-source Power BI refresh, gateway, authentication, and connection diagnostics.

## Prototype

The first MVP is a fully client-side error analyzer. Paste a Power BI refresh error and it matches a small curated set of public error families, separates confirmed evidence from likely interpretation, and returns ordered troubleshooting checks.

### Current rules

- `DMTS_OAuthTokenRefreshFailedError`
- `DMTS_OAuthFailedToGetResourceIdError`
- missing / invalid credentials
- gateway offline
- HTTP 429 / rate limiting

## Privacy

The prototype has no backend and makes no network requests from the analyzer. Pasted error text stays in the browser. Users should still remove passwords, secrets, tokens, tenant/customer identifiers, and other sensitive data before pasting diagnostic text.

## Product direction

1. Free: refresh error explainer
2. Next: offline semantic-model configuration audit
3. Later: gateway mapping and DEV/TEST/PROD comparison
4. Optional paid service: expert troubleshooting and environment review

## Design principles

- Evidence before diagnosis
- Confirmed / probable / unknown are kept separate
- Public-source knowledge only
- Read-only diagnostics before remediation
- No Microsoft, employer, or customer confidential information
- No claim of Microsoft affiliation

## Run locally

Open `index.html` in a modern browser. No build step is required.

## Disclaimer

Connection Doctor is an independent open-source project and is not affiliated with Microsoft. Diagnostic guidance does not replace validation in the affected environment.
