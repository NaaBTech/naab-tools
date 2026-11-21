# NaaB Tools — Attribution & Notice Retention Policy

**Version**: 1.0  
**Effective Date**: 2026-11-20  
**Governing Standard**: GNU AGPLv3 Section 4, 5, and Section 7(b)  

---

## 1. Overview

Attribution is a foundational principle of the open-source social contract and a binding legal obligation under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**.

This policy defines the precise standards required to satisfy attribution and copyright notice preservation obligations when redistributing, embedding, or hosting modified versions of **NaaB Tools**.

---

## 2. Source Code Notice Retention

Under **AGPLv3 Section 4** and **Section 5**:

1. **Header Preservation**: You must **NOT** remove, obscure, or alter any copyright notice, license header, or SPDX identifier present in the source code files (`.js`, `.html`, `.css`, `.py`, `.sh`).
2. **Change Notification**: If you modify any file, you must include a prominent notice in that file stating that you altered it, along with the date of alteration (e.g., `// Modified in 2026 by Acme Corp`).
3. **Repository Preservation**: If you distribute or host a git repository containing this code, you must preserve the complete commit history reflecting original contributions by NaaB Tech.

---

## 3. Preservation of Appropriate Legal Notices (Section 7(b))

Pursuant to **AGPLv3 Section 7(b)**, which authorizes requiring preservation of specified reasonable legal notices or author attributions in that material or in the Appropriate Legal Notices displayed by works containing it:

### 3.1 Interactive User Interface Notice Preservation
The original NaaB Tools web application displays *Appropriate Legal Notices* (as defined in AGPLv3 Section 0) in its page footers and legal dialogs:
- A copyright notice identifying NaaB Tech.
- A statement that the software is licensed under the GNU AGPLv3 with no warranty.
- A functional link to view the license and access the source code.

Downstream redistributors and operators of modified versions that present an interactive user interface must **preserve** these Appropriate Legal Notices or an equivalent prominent, conveniently accessible notice conveying:
> *"Contains material from [NaaB Tools](https://github.com/NaaBTech/naab-tools) &copy; 2026 NaaB Tech, licensed under AGPL-3.0-only."*

### 3.2 Marking of Modified Versions (Section 7(c))
In accordance with AGPLv3 Section 5(a) and Section 7(c), modified versions must be marked in reasonable ways as different from the original version. Downstream distributors must not misrepresent the origin of the software or obscure the distinction between their derivative work and the official upstream release.

---

## 4. Interaction Between Attribution and Trademark Rebranding

There is a vital legal distinction between **Trademark Rebranding** and **Copyright Attribution**:

| Requirement | Governed By | Action Required |
| :--- | :--- | :--- |
| **Trademark Rebranding** | [Trademark Policy](./TRADEMARK-POLICY.md) | **Must change** product name, top header, page titles, logos, and favicons to avoid brand confusion. |
| **Copyright Attribution** | [Attribution Policy](./ATTRIBUTION-POLICY.md) | **Must retain** copyright and attribution notices identifying NaaB Tech in the footer, about screen, and source headers. |

> [!IMPORTANT]
> Rebranding your fork does **not** permit you to erase or omit the required attribution to NaaB Tech. A compliant fork changes its own identity (e.g. *"SecUtility"*) while acknowledging its heritage:  
> *"SecUtility is an independent fork based on NaaB Tools (c) 2026 NaaB Tech under AGPL-3.0-only."*

---

## 5. Exemption for Commercial License Holders

Holders of a valid **NaaB Commercial License** are contractually exempt from UI attribution obligations and may white-label the software completely in accordance with the terms of their commercial agreement.
