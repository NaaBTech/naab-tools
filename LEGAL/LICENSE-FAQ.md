# NaaB Tools — Licensing and Governance FAQ

**Version**: 1.0  
**Effective Date**: 2026-11-20  
**Maintained by**: NaaB Tech Legal Affairs (`legal@naabtech.ir`)  

---

## Q1: Is NaaB Tools genuine Open Source?

**Yes, absolutely.** NaaB Tools is licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**, which is certified by the Open Source Initiative (OSI) and recognized by the Free Software Foundation (FSF) as a free, copyleft software license. You have the freedom to run, study, modify, distribute, and build upon the software.

---

## Q2: Can I use NaaB Tools for free inside my company or private organization?

**Yes.** Internal private use does not constitute distribution or remote network interaction under AGPLv3. You and your employees may run, self-host, and use NaaB Tools internally on your intranet without any obligation to share your internal configuration or modifications with the public.

---

## Q3: What happens if I modify NaaB Tools and host it as a public website or cloud service (SaaS)?

Under **Section 13 of the AGPLv3**, if you modify the software and provide access to remote users over a computer network:

- You **MUST** provide all remote users a prominent, cost-free mechanism (such as an accessible web link or download archive) to obtain the complete **Corresponding Source** code of your modified version under the terms of the AGPLv3.
- Corresponding Source covers all code needed to build and run the modified Program, including direct modifications and intimately combined subprograms. It does **not** include independent external backend databases, separate microservices, or unrelated enterprise systems communicating with NaaB Tools across standard network interfaces.

---

## Q4: Can I fork the repository and launch a competing product?

**Yes.** Under AGPLv3, commercial competition is fully permitted. You may fork the project, develop new features, distribute your modified version, and even sell it. However, you must strictly comply with two governing requirements:

1. **Copyleft & Network Disclosure**: Your fork must remain licensed under AGPL-3.0-only, and if hosted as a network service, you must provide its source code to users under AGPLv3 Section 13.
2. **Trademark Rebranding**: In accordance with the [NaaB Trademark Policy](./TRADEMARK-POLICY.md), you **MUST** rebrand your independent downstream fork: choose a distinct name (not containing "NaaB"), replace all official logos and favicons, and include a clear disclaimer stating that your fork is not affiliated with or endorsed by NaaB Tech.  
   *(Note: If you fork on GitHub to contribute Pull Requests back upstream, the fork rebranding requirements in Section 5 of the Trademark Policy do not apply to your personal repository).*

---

## Q5: Can I embed NaaB Tools into my closed-source commercial software?

**No.** Under the open-source AGPL-3.0-only license, any work that incorporates, combines, or derives from NaaB Tools and is conveyed to third parties or offered as a remote network service must be licensed in its entirety under AGPLv3, with complete Corresponding Source made available. Closed-source proprietary bundling is not permitted.

---

## Q6: Do I need to sign a Contributor License Agreement (CLA) to contribute?

**No.** NaaB Tools does not require any Contributor License Agreement (CLA), Corporate CLA, or bilateral contract. All contributions are submitted under standard open-source inbound=outbound terms (GNU AGPL-3.0-only). Contributors retain copyright ownership in their own original work and certify provenance via the standard Developer Certificate of Origin (DCO) commit sign-off (`git commit -s`).

---

## Q7: Will NaaB Tools ever automatically convert to a permissive license like MIT or Apache 2.0?

**No.** NaaB Tech has explicitly decided that NaaB Tools will **not** convert to MIT, Apache 2.0, BSD, or any other permissive license after two years, five years, or any other timeframe. AGPLv3 is the permanent foundation of the open-source project.

---

## Q8: What if I inadvertently violate the license terms?

NaaB Tech adheres to a voluntary **community-first 30-day graceful cure policy** (see [Enforcement Policy](./ENFORCEMENT-POLICY.md)). If you receive a notice of inadvertent non-compliance, NaaB Tech commits to providing 30 calendar days to correct the issue (e.g. publish corresponding source or rebrand your fork) before initiating legal enforcement proceedings. Once corrected within this window, license permissions are voluntarily reinstated.
