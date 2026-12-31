# NaaB Tech — Copyright & AGPLv3 Section 7 Policy

**Version**: 1.0  
**Effective Date**: 2026-11-20  
**Governing License**: GNU Affero General Public License v3.0 (`AGPL-3.0-only`)  

---

## 1. Copyright Ownership and Authorship Structure

All original source code, markup, styles, scripts, test suites, architecture, documentation, and graphical assets comprising the **NaaB Tools** repository are the intellectual property of and copyrighted by the registered company operating under the commercial trade name and public brand identity **NaaB Tech** (&copy; 2026 NaaB Tech. All rights reserved under applicable copyright conventions).

### 1.1 Authorship, Corporate Ownership, and Licensing Governance

- **Copyright Owner & Registered Entity**: Copyright in NaaB Tools is owned by an already incorporated and registered legal entity. **NaaB Tech** serves as the company's official commercial trade name and public business identity. In accordance with corporate governance policy, the registered corporate legal name is confidential and not published in open repository records.
- **Original Human Author & Primary Developer**: **Mohammad Hadadpour** conceived, designed, engineered, and authored the software for the company. He is the founder, sole owner/shareholder, CEO, and authorized decision-maker of the company.
- **Licensing Authority**: The registered company, operating under the trade name **NaaB Tech**, holds the intellectual property rights and acts as the primary licensor to the public under the GNU Affero General Public License v3.0 (`AGPL-3.0-only`). There are no adverse title claims or competing co-authors.
- **Public-Facing Attribution**: Public notices, source headers, commit attributions, and repository metadata use **NaaB Tech** as the organization-first public identity (`Copyright (c) 2026 NaaB Tech`) to maintain consistent brand recognition while legal ownership remains vested in the underlying registered company.

By licensing the software under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**, NaaB Tech grants the public freedom to use, study, modify, distribute, and interact with the software, subject to the conditions of the AGPLv3 and the lawful additional terms authorized under **AGPLv3 Section 7**.

---

## 2. Additional Terms Under AGPLv3 Section 7

Pursuant to AGPLv3 Section 7 (which authorizes copyright holders to supplement license terms for material they add to a covered work), the original material authored by NaaB Tech (and material for which NaaB Tech holds explicit copyright holder authorization) is subject to the following non-permissive additional terms:

### 2.1 Preservation of Legal Notices and Author Attributions (Section 7(b))

- Any copy, modified version, or derivative work containing material authored by NaaB Tech must preserve all existing copyright notices, license notices, and author attributions present in that material.
- Where NaaB Tools displays Appropriate Legal Notices (as defined in AGPLv3 Section 0) in its interactive user interface, downstream works containing this material must preserve these Appropriate Legal Notices (or equivalent prominent legal notices) informing users of the copyright, license, lack of warranty, and access to Corresponding Source:  
  `Contains material from NaaB Tools (c) 2026 NaaB Tech — AGPL-3.0-only`.

### 2.2 Prohibition Against Misrepresenting Origin (Section 7(c))

- No person or entity may misrepresent the origin of this software or any part thereof.
- You must **NOT** claim that you or your organization originally authored or conceived the original NaaB Tools software.
- In accordance with AGPLv3 Section 5(a), modified versions must carry prominent notices stating that you altered the files, identifying the date and nature of any changes.
- In accordance with Section 7(c), modified versions must be marked in reasonable ways as different from the original version (including distinct product titles and derivative disclaimers).

### 2.3 Publicity and Endorsement Restrictions (Section 7(d))

- Neither the name of **NaaB Tech**, nor the names of its founders, contributors, or developers, may be used to endorse, sponsor, or promote any product, commercial offering, or service derived from this software without prior express written permission.

### 2.4 Trademark Exclusions (Section 7(e))

- This license expressly declines to grant any rights under trademark law for the use of trade names, trademarks, or service marks of NaaB Tech, as specified in detail in the [NaaB Trademark Policy](./TRADEMARK-POLICY.md).

---

## 3. Strict Compliance with Section 7 Integrity

NaaB Tech specifically affirms that the additional terms articulated above conform strictly to the enumerations of AGPLv3 Section 7(b), 7(c), 7(d), and 7(e).

No additional term in this policy:

1. Imposes field-of-use restrictions.
2. Restricts commercial competition, commercial hosting, or commercial sale of software copies.
3. Prohibits any class of persons or groups from running or modifying the software.
4. Violates the Open Source Definition (OSD) or the Free Software Definition (FSD).

Any attempt by a downstream redistributor to strip lawful Section 7(b)–(e) notices is a breach of the license conditions.

---

## 4. Standard Source Header Format

Pursuant to AGPLv3 Section 7, the runtime JavaScript modules (`js/**` and `sw.js`, verified near the top of each file by `scripts/compliance-check.py`) carry a statement of the additional terms and a notice indicating where to find them. Other files — markup, styles, build/test scripts, and documentation — are governed by the repository `LICENSE` and this `LEGAL/` suite rather than per-file headers:

```javascript
/*
 * NaaB Tools — Modern Privacy-First Web Tools Suite
 * Copyright (c) 2026 NaaB Tech <tools@naabtech.ir>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * Additional terms under AGPLv3 Section 7 apply; see LEGAL/COPYRIGHT-POLICY.md
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
```

---

## 5. Derivative Works and Section 13 Corresponding Source Obligations

Under **Section 13 of the AGPLv3**, if you modify NaaB Tools and run the modified Program on a server that interacts with users remotely through a computer network (e.g. as a web application or cloud service), your modified version must prominently offer all network users an opportunity to receive the **Corresponding Source** of your modified version at no charge, through a network server.

### 5.1 Scope of Corresponding Source

As defined in AGPLv3 Section 1, "Corresponding Source" includes all the source code needed to generate, install, run, and modify the covered work, including any shared libraries or subprograms dynamically combined with the covered work by intimate data communication or control flow.

### 5.2 Independent External Systems Are Not Captured

Section 13 applies strictly to the covered Program and its direct derivative works. Independent, separate programs communicating with NaaB Tools across standard network interfaces or decoupled protocols (such as separate external databases, independent authentication proxies, or unrelated microservices) do **NOT** become part of the Corresponding Source merely because they communicate over a network boundary.

Deploying a modified version of the NaaB Tools codebase as a network service without providing its Corresponding Source constitutes a breach of AGPLv3 Section 13.
