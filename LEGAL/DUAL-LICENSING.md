# NaaB Tech — Dual-Licensing Architecture

**Version**: 1.0  
**Effective Date**: 2026-11-20  
**Licensing Framework**: `AGPL-3.0-only OR NaaB Commercial License`  

---

## 1. Overview and Rationale

**NaaB Tech** operates a dual-licensing business and distribution model for the **NaaB Tools** ecosystem.

The dual-licensing framework balances two core values:
1. **Uncompromising Commitment to Open Source**: The software is fully available under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**, ensuring that the global community, students, researchers, security professionals, and independent developers have complete freedom to inspect, run, modify, fork, and self-host the software without cost.
2. **Sustainable Enterprise Model**: Organizations that wish to integrate NaaB Tools into proprietary products, operate closed-source commercial cloud services without open-sourcing their modifications, or obtain commercial warranties and support can purchase an alternative proprietary **NaaB Commercial License**.

```
                           +--------------------------------------+
                           |             NaaB Tools               |
                           |       (NaaB Tech IP & Engine)        |
                           +--------------------------------------+
                                             |
                  +--------------------------+--------------------------+
                  |                                                     |
                  v                                                     v
      +------------------------+                           +------------------------+
      |      Open Source       |                           |       Commercial       |
      |     GNU AGPLv3.0       |                           |       Enterprise       |
      +------------------------+                           +------------------------+
      | * Software Freedom     |                           | * Paid subscription/fee|
      | * Full source access   |                           | * Alternative license  |
      | * Copyleft reciprocity |                           | * No source disclosure |
      | * Section 13 applies   |                           | * Enterprise SLA       |
      |   (network disclosure) |                           | * Indemnification      |
      | * Rebrand forks        |                           | * Commercial warranty  |
      +------------------------+                           +------------------------+
```

---

## 2. Comparing the Two Licensing Tracks

| Consideration | GNU AGPLv3 Track | NaaB Commercial License Track |
| :--- | :--- | :--- |
| **Licensing Fee** | $0 (Free as in Freedom) | Negotiated commercial fee |
| **Commercial Use & Services** | Permitted (may charge for hosting/support) | Permitted (proprietary commercial terms) |
| **Source Code Access** | Full public access | Full source access |
| **Internal Enterprise Use** | Permitted without source release | Permitted |
| **Public Network Deployment (SaaS)** | **Requires** public disclosure of all modified Corresponding Source (AGPLv3 §13) | Authorized under proprietary terms to operate modified network services without source disclosure |
| **Embedding into Closed Software** | **Prohibited** by AGPLv3 copyleft | **Permitted** under commercial grant |
| **Fork Rebranding** | Mandatory for downstream forks ([Trademark Policy](./TRADEMARK-POLICY.md)) | Tailored co-branding or white-label options |
| **Warranty & Indemnification** | None ("AS IS", AGPLv3 §15–16) | Commercial warranties and IP indemnification |
| **Technical Support** | Community GitHub Issues | Guaranteed Enterprise SLA |

> [!NOTE]
> **Commercial Use Under AGPLv3**: The GNU AGPLv3 explicitly permits commercial use. You are legally free to charge for copies, hosting, support, integration, and managed services under the AGPLv3. Purchasing a NaaB Commercial License is **never required** for exercising valid AGPLv3 permissions; it is strictly an optional alternative proprietary license for entities seeking commercial terms outside the AGPLv3 copyleft framework (such as closed-source embedding or deploying modified network services without source disclosure obligations).

---

## 3. Legal Foundations of Dual Licensing

### 3.1 Copyright Ownership and Authority
Dual licensing is legally feasible because the **registered company** operating under the commercial trade name **NaaB Tech** holds the copyright in the NaaB Tools codebase and receives contributor grants via the [Contributor License Agreement](./CONTRIBUTOR-LICENSE-AGREEMENT.md). As the copyright owner and licensor operating under the NaaB Tech trade name, the company is entitled under intellectual property law to offer alternative proprietary licenses to commercial licensees.

### 3.2 Permanent Open-Source Guarantee
The open-source release of NaaB Tools under AGPLv3 is **permanent and irrevocable** for each published version. NaaB Tech cannot retroactively revoke the AGPLv3 rights granted to existing releases.

### 3.3 No Coercion or Forced Conversion
No community user, developer, or enterprise using NaaB Tools under AGPLv3 is ever compelled to purchase a commercial license. As long as users respect the reciprocal terms of the AGPLv3 (including Section 13 network interaction Corresponding Source disclosure for modified versions and Section 7 notice retention), their use of NaaB Tools is entirely authorized under the open-source license without fee obligations to NaaB Tech.

### 3.4 Distinctness of Corresponding Source vs. External Systems
AGPLv3 Section 13 copyleft obligations attach strictly to the covered Program and its direct derivative works. Independent backend services, separate databases, or unrelated external microservices communicating with NaaB Tools across network APIs are not captured by Section 13 and do not become part of the Corresponding Source. Commercial licensing is designed specifically for organizations that modify the NaaB Tools codebase itself and wish to keep those modifications proprietary.

### 3.5 Scope of Authority and Third-Party Exclusions
NaaB Tech's legal authority to issue commercial licenses applies exclusively to company-owned code and contributions licensed to the company under the NaaB CLA. If third-party code is ever introduced without a CLA, the company cannot commercially relicense that material. Under no circumstances does the issuance of an alternative commercial license revoke, diminish, or impair the open-source rights previously granted to the public under AGPLv3 for any published release.
