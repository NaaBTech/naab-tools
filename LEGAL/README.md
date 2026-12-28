# NaaB Tools — Legal and Licensing Architecture

This directory contains the governing legal, intellectual property, and trademark frameworks for the **NaaB Tools** ecosystem, owned and maintained by **NaaB Tech**.

---

## 1. Executive Summary

NaaB Tools is licensed to the public as free and open-source software under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**.

NaaB Tech maintains a clean, professional open-source governance and trademark architecture:

- **Software Freedom**: Anyone may inspect, run, modify, fork, redistribute, or build upon the source code under the terms of the GNU AGPLv3 without requiring bilateral contracts or individual signatures.
- **Copyleft & Network Disclosure**: Under AGPLv3 Section 13, anyone offering a modified version of NaaB Tools as a network service (SaaS) must provide access to the Corresponding Source to all users interacting with that service remotely over a computer network.
- **Brand & Trademark Protection**: The NaaB, NaaB Tech, and NaaB Tools trademarks, brand identities, logos, and visual assets remain the property of NaaB Tech and are **NOT** licensed under the open-source software license. Third-party independent forks and redistributions must rebrand and replace official logos (rebranding rules do not apply to personal development forks maintained for upstream pull request contributions).
- **Inbound=Outbound Contribution Model**: Contributions are welcomed under the same AGPL-3.0-only license, with authorship and provenance certified through the standard Developer Certificate of Origin (DCO). Contributors retain copyright ownership in their work; no CLA or contract execution is required.

---

## 2. Directory Index & Document Map

| Document | Primary Focus | Key Audience |
| :--- | :--- | :--- |
| [LICENSE](../LICENSE) | Full text of GNU Affero General Public License v3.0 (`AGPL-3.0-only`) | All users, developers, operators |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Contribution guidelines, technical standards, and DCO provenance | Contributors & developers |
| [TRADEMARK-POLICY.md](./TRADEMARK-POLICY.md) | Trademark policy, brand asset inventory, and fork rebranding guidelines | Fork authors, marketers, hosts |
| [ASSET-LICENSING.md](./ASSET-LICENSING.md) | Copyright licensing and usage terms for official logos and brand artwork | Distributors, fork authors, media |
| [COPYRIGHT-POLICY.md](./COPYRIGHT-POLICY.md) | Copyright notices, AGPLv3 Section 7 terms, author rights | Developers, downstream distributors |
| [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md) | Declarations regarding standards (RFCs, NIST) and zero-dependency build | Compliance auditors |
| [ATTRIBUTION-POLICY.md](./ATTRIBUTION-POLICY.md) | Preserving attribution in source code and web interfaces (Section 7(b)) | Distributors, integrators |
| [ENFORCEMENT-POLICY.md](./ENFORCEMENT-POLICY.md) | Compliance remediation, 30-day graceful cure, community-first enforcement | Licensees, compliance teams |
| [LICENSE-FAQ.md](./LICENSE-FAQ.md) | Plain-language questions and answers about hosting, forking, and permissions | General community |

---

## 3. SPDX License Identifiers

The runtime JavaScript modules (`js/**/*.js`, `js/**/*.mjs` if any, and
`sw.js`) carry an SPDX header near the top of each file, verified by
`scripts/compliance-check.py`:

```text
SPDX-License-Identifier: AGPL-3.0-only
Copyright (c) 2026 NaaB Tech <tools@naabtech.ir>
Additional terms under AGPLv3 Section 7 apply; see LEGAL/COPYRIGHT-POLICY.md
```

Other files (HTML, CSS, scripts, documentation) do not each carry a
per-file SPDX header; they are governed by the repository
[LICENSE](../LICENSE) and this LEGAL suite. Do not claim per-file SPDX
coverage beyond the runtime JavaScript modules above.

---

## 4. Contact & Inquiries

For legal questions, trademark permission requests, or security reports:

- **Organization**: NaaB Tech
- **Website**: [https://naabtech.ir](https://naabtech.ir)
- **General & Tool Inquiries**: `tools@naabtech.ir`
- **Legal Affairs**: `legal@naabtech.ir`
- **Compliance Directorate**: `compliance@naabtech.ir`
- **Security & Vulnerabilities**: `security@naabtech.ir`
