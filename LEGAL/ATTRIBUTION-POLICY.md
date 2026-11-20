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

## 3. User Interface (UI) Attribution

Under **AGPLv3 Section 7(b)**, which authorizes requirements to preserve specified reasonable legal notices in the *Appropriate Legal Notices* displayed by works containing the material:

### 3.1 Web Application Footer / About Screen
If your deployment of the software displays a visual user interface (such as a website or web application), it must display an Appropriate Legal Notice accessible to end users:

- **Placement**: In the global page footer, navigation menu, or an accessible "About / Legal" modal dialog.
- **Content Requirement**: The notice must state:
  > *"Powered by [NaaB Tools](https://github.com/NaaBTech/naab-tools) &copy; 2026 NaaB Tech. Licensed under AGPL-3.0-only."*
- **Clickable Link**: The name "NaaB Tools" must be an active hyperlink pointing directly to the official repository or project website.

### 3.2 Command-Line Interfaces (CLI) & API Services
If the tools are deployed as a command-line utility or API service, executing `--version` or `--help` or querying `GET /health` or `GET /about` must return a notice acknowledging NaaB Tools and AGPLv3.

---

## 4. Interaction Between Attribution and Trademark Rebranding

There is a vital legal distinction between **Trademark Rebranding** and **Copyright Attribution**:

| Requirement | Governed By | Action Required |
| :--- | :--- | :--- |
| **Trademark Rebranding** | [Trademark Policy](./TRADEMARK-POLICY.md) | **Must change** product name, top header, page titles, logos, and favicons to avoid brand confusion. |
| **Copyright Attribution** | [Attribution Policy](./ATTRIBUTION-POLICY.md) | **Must retain** credit to NaaB Tech as the original author in the footer, about screen, and source headers. |

> [!IMPORTANT]
> Rebranding your fork does **not** permit you to erase or omit the required attribution to NaaB Tech. A compliant fork changes its own identity (e.g. *"SecUtility"*) while acknowledging its heritage:  
> *"SecUtility is an independent fork based on NaaB Tools (c) 2026 NaaB Tech under AGPL-3.0-only."*

---

## 5. Exemption for Commercial License Holders

Holders of a valid **NaaB Commercial License** are contractually exempt from UI attribution obligations and may white-label the software completely in accordance with the terms of their commercial agreement.
