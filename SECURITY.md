# Security Policy

## Reporting a vulnerability

Please report security issues privately — do not open a public issue.

- GitHub Private Security Advisory: https://github.com/NaaBTech/naab-tools/security/advisories/new
- Contact page: https://naabtools.ir/contact/
- Email: tools@naabtech.ir / security@naabtech.ir
- Machine-readable contact: https://naabtools.ir/.well-known/security.txt

Include the affected page/tool, steps to reproduce, and the potential
impact. Reports are acknowledged on a best-effort basis through the
private advisory or email thread, with no binding SLA or response-time
guarantee (see the organization [`SECURITY.md`](https://github.com/NaaBTech/.github/blob/main/SECURITY.md)).

## Scope

NaaB Tools is a fully client-side static site (no backend, no database).
In-scope: XSS/DOM-clobbering in tool outputs, crypto misuse (AES/Hash/JWT),
CSP bypass, open-redirect or framing issues.

Out-of-scope: availability of third-party lookup APIs (ipwho.is,
freeipapi.com, api.ipquery.io, ipify, DoH providers, HackerTarget),
social-engineering, or physical attacks.

## Data handling

All tool processing runs in your browser. Only user-initiated actions
leave the device: IP/DNS lookups (public lookup APIs), Google Dork
"Open in Google" (query sent to Google), the top-bar Share menu
(clean page URL and title sent to the service you pick), and the Contact form
(sent via your own email client). We operate no backend and set no tracking;
the static host/CDN and the third-party APIs above may log requests per their
own policies. See `privacy/` for details.
