# NaaB Tools — Legal Framework Version History & Governance Log

This document records the formal revisions, updates, and governance milestones of the legal and intellectual property architecture for **NaaB Tools**, maintained by **NaaB Tech**.

---

## Version History

### Version 1.0 — 2026-11-20 (Initial Comprehensive Open-Source Governance Adoption)

- **Primary License Migration**:
  - Transitioned from original proprietary viewing notice to the official, OSI-approved **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**.
  - Affirmed acceptance of commercial competition and SaaS deployments under reciprocal AGPLv3 terms (including Section 13 remote network interaction source disclosure).
- **Independent Trademark Policy (`LEGAL/TRADEMARK-POLICY.md`)**:
  - Established formal separation between copyright software permissions and trademark ownership pursuant to AGPLv3 Section 7(e).
  - Defined protected marks (`NaaB`, `NaaB Tech`, `NaaB Tools`, tool designations, logos, and icons).
  - Codified mandatory fork rebranding rules and permitted nominative fair uses.
- **Copyright & Section 7 Notice (`LEGAL/COPYRIGHT-POLICY.md`)**:
  - Articulated non-permissive additional terms authorized under AGPLv3 Section 7(b), 7(c), 7(d), and 7(e).
  - Standardized SPDX license identifiers (`SPDX-License-Identifier: AGPL-3.0-only`).
- **Contributor Governance Framework**:
  - Published [Individual Contributor License Agreement (`LEGAL/CONTRIBUTOR-LICENSE-AGREEMENT.md`)](./CONTRIBUTOR-LICENSE-AGREEMENT.md) preserving contributor copyright ownership while granting NaaB Tech worldwide non-exclusive dual-licensing rights and patent protections.
  - Published [Corporate Contributor License Agreement (`LEGAL/CORPORATE-CLA.md`)](./CORPORATE-CLA.md) for institutional and employee contributions.
- **Commercial & Dual-Licensing Track (`LEGAL/DUAL-LICENSING.md` & `LEGAL/COMMERCIAL-LICENSING.md`)**:
  - Formalized the dual-track structure (`AGPL-3.0-only OR NaaB Commercial License`).
  - Documented alternative enterprise commercial terms for Section 13 copyleft and commercial warranty/SLA options.
- **Compliance & Supply Chain Auditing**:
  - Published [Third-Party Notices (`LEGAL/THIRD-PARTY-NOTICES.md`)](./THIRD-PARTY-NOTICES.md) verifying zero runtime external dependencies and open standards compliance (RFCs, NIST FIPS).
  - Published [Attribution Policy (`LEGAL/ATTRIBUTION-POLICY.md`)](./ATTRIBUTION-POLICY.md) detailing UI footer and source notice standards.
  - Published [Enforcement & Cure Policy (`LEGAL/ENFORCEMENT-POLICY.md`)](./ENFORCEMENT-POLICY.md) guaranteeing a 30-day grace period for first-time inadvertent non-compliance.
  - Published [License FAQ (`LEGAL/LICENSE-FAQ.md`)](./LICENSE-FAQ.md) for community education.
  - Deployed GitHub Actions compliance workflow (`.github/workflows/compliance.yml`).

---

## Governance & Revision Process

1. **Authority**: All formal modifications to documents within the `LEGAL/` directory are governed and approved exclusively by NaaB Tech Legal Affairs (`legal@naabtech.ir`).
2. **Non-Retroactivity**: Any amendment to the legal policies applies prospectively to future releases and contributions; previously granted rights under AGPLv3 for earlier versions cannot be retroactively diminished or revoked.
3. **Open Discussion**: Proposed changes affecting community contribution workflows or documentation will be published as RFC issues on the official repository for community feedback prior to adoption.
