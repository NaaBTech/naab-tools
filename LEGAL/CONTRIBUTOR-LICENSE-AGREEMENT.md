# NaaB Tech — Individual Contributor License Agreement (CLA)

**Version**: 1.0  
**Effective Date**: 2026-11-20  
**Maintained by**: NaaB Tech Legal Affairs (`legal@naabtech.ir`)  

Thank you for your interest in contributing to **NaaB Tools** ("the Project"), maintained by **NaaB Tech** ("the Organization").

In order to clarify intellectual property rights, protect the community, and ensure the long-term legal sustainability of the Project, NaaB Tech requires all individual contributors to agree to this Contributor License Agreement ("Agreement").

> [!NOTE]
> **You retain full copyright ownership of your contributions.**  
> This Agreement does not transfer your copyright to NaaB Tech. Instead, it grants NaaB Tech the broad permissions necessary to distribute, maintain, and dual-license the Project.

---

## 1. Definitions

- **"You"** (or **"Contributor"**) means the individual copyright owner or legal entity authorized by the copyright owner that makes a Contribution to NaaB Tech.
- **"Contribution"** means any original work of authorship, including software code, documentation, bug fixes, pull requests, test suites, or design assets, submitted by You to NaaB Tech for inclusion in, or documentation of, any project managed by NaaB Tech.
- **"Submitted"** means any form of electronic, verbal, or written communication sent to NaaB Tech or its representatives, including but not limited to pull requests, issue comments, email communications, and code commits on GitHub.

---

## 2. Grant of Copyright License

You hereby grant to **NaaB Tech** a perpetual, worldwide, non-exclusive, royalty-free, fully paid-up, irrevocable license to:

1. Reproduce, prepare derivative works of, publicly display, publicly perform, adapt, translate, and distribute Your Contributions and derivative works thereof.
2. Sublicense these rights through multiple tiers of sublicenses.
3. License and distribute Your Contributions under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**, or any compatible future version officially adopted by NaaB Tech.
4. License and distribute Your Contributions under separate **commercial or enterprise licenses** as part of NaaB Tech's dual-licensing business model.

---

## 3. Grant of Patent License

You hereby grant to **NaaB Tech** and to recipients of software distributed by NaaB Tech a perpetual, worldwide, non-exclusive, royalty-free, fully paid-up, irrevocable patent license to make, have made, use, offer to sell, sell, import, and otherwise transfer the Work, where such license applies only to those patent claims licensable by You that are necessarily infringed by Your Contribution(s) alone or by combination of Your Contribution(s) with the Project.

---

## 4. Contributor Representations and Warranties

You represent and warrant that:

1. **Originality**: Each of Your Contributions is entirely Your original creation, or You have clearly designated and credited any portions that are not Your original creation (including citing their specific open-source license).
2. **Legal Right**: You are legally entitled to grant the licenses described in this Agreement. If Your employer has intellectual property rights in Your work, You represent that You have received explicit permission to make the Contribution on their behalf, or that Your employer has executed a [Corporate CLA](./CORPORATE-CLA.md).
3. **No Trade Secrets**: Your Contribution does not contain any proprietary trade secrets or confidential information belonging to third parties.

---

## 5. Disclaimer of Warranties

Except for the representations stated in Section 4, You provide Your Contributions on an **"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND**, either express or implied, including, without limitation, any warranties or conditions of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A PARTICULAR PURPOSE.

---

## 6. Verifiable CLA Acceptance and Records

### 6.1 CLA Acceptance vs. Developer Certificate of Origin (DCO)
To protect both contributors and the project, NaaB Tech maintains two independent verification layers:
1. **Developer Certificate of Origin (DCO)**: Every git commit must carry a `Signed-off-by: Full Name <email>` trailer to certify the author's technical provenance and chain of custody.
2. **Contributor License Agreement (CLA)**: A `Signed-off-by` trailer certifies technical origin but does **NOT** alone constitute verifiable acceptance of this CLA or authorization for commercial dual-licensing. Full CLA acceptance must be formally recorded.

### 6.2 Acceptance Process and Record Keeping
Before any Pull Request can be merged into the Project, Your acceptance of this Agreement (Version 1.0) must be recorded in the official [CLA Registry (`LEGAL/cla-registry.json`)](./cla-registry.json):

1. **Self-Service PR Registration**:
   - In your pull request (or a dedicated CLA onboarding PR), add an entry to the `individual_signatories` array in `LEGAL/cla-registry.json` containing:
     - `name`: Your full legal name.
     - `github`: Your GitHub handle.
     - `email`: Your verified commit email address.
     - `agreement_version`: `"1.0"`.
     - `signed_at`: ISO 8601 UTC timestamp of your submission.
     - `verification_method`: `"pr-signature-submission"`.
2. **Corporate Contributions**:
   - If your contribution is made as part of your employment or on behalf of a company, your employer must execute the [Corporate CLA](./CORPORATE-CLA.md) and designate your GitHub username in `LEGAL/cla-registry.json`. Individual CLA acceptance is not sufficient for work belonging to an employer.
3. **Electronic Submission**:
   - Alternatively, you may submit a cryptographically signed (GPG) statement or signed PDF copy of this CLA to **`cla@naabtech.ir`**. A maintainer will verify the submission and record your entry in the registry.

Once verified and merged into `LEGAL/cla-registry.json`, your CLA acceptance remains on permanent, auditable record for all future contributions to NaaB Tools.
