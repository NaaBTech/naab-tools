# NaaB Tech — Brand Asset & Graphic Artwork Licensing Policy

**Version**: 1.0  
**Effective Date**: 2026-11-22  
**Maintained by**: NaaB Tech Legal Affairs (`legal@naabtech.ir`)  

---

## 1. Separation of Software and Graphic Asset Licensing

The software source code of **NaaB Tools** is licensed to the public under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**.

However, in accordance with standard open-source governance practices (similar to the Mozilla Foundation, Python Software Foundation, and Linux Foundation), **official logos, icons, favicons, and graphic brand assets are NOT licensed under the GNU AGPLv3**.

All official graphic assets are original artistic works protected under international copyright law and remain the property of the registered company operating under the commercial trade name **NaaB Tech** (originally authored for the company).

> [!IMPORTANT]
> **Copyright vs. Trademark Distinction**:
>
> - **Trademark Law** protects the names and symbols (`NaaB`, `NaaB Tech`, `NaaB Tools`) against consumer confusion, deceptive affiliation, and unauthorized commercial branding.
> - **Copyright Law** protects the visual artwork and underlying SVG/PNG/ICO files against unauthorized copying, adaptation, distribution, and display.
> Both frameworks independently govern official brand assets.

---

## 2. Inventory of Excluded Graphic Assets

The following visual assets are expressly excluded from the AGPLv3 software license:

| Asset Path | Asset Description | Format & Dimensions | Copyright Status | Applicable License |
| :--- | :--- | :--- | :--- | :--- |
| `assets/logo.svg` | Official NaaB Tech Logo & Monogram | Vector SVG | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `docs/brand/logo-dark.svg` | Official NaaB Tools README Logo (Dark Mode) | Vector SVG | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `docs/brand/logo-light.svg` | Official NaaB Tools README Logo (Light Mode) | Vector SVG | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `assets/favicon.svg` | Official NaaB Tools Browser Favicon | Vector SVG | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `favicon.ico` | Multi-resolution legacy favicon | ICO (16x16, 32x32, 48x48) | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `assets/apple-touch-icon.png` | iOS Home-Screen Webclip Icon | PNG (180&times;180 px) | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `assets/icon-192.png` | Standard PWA Application Icon | PNG (192&times;192 px) | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `assets/icon-512.png` | High-Resolution PWA Launch Icon | PNG (512&times;512 px) | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `assets/icon-maskable-512.png` | Adaptive Maskable PWA Icon | PNG (512&times;512 px) | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |
| `assets/og-image.png` | Open Graph & Social Preview Banner | PNG (1200&times;630 px) | &copy; 2026 NaaB Tech | Proprietary Brand Asset License |

---

## 3. Terms of the Proprietary Brand Asset License

NaaB Tech grants a limited copyright license to reproduce and display the excluded graphic assets strictly under the following conditions:

### 3.1 Permitted Uses

1. **Unmodified Verbatim Software Distribution**:
   - If you distribute or host unmodified, verbatim copies of the official NaaB Tools application without altering the source code, functionality, or user interface, you are granted permission to display and distribute these bundled graphic assets as part of that verbatim package.
2. **Upstream Development & Pull Request Forks**:
   - If you create a personal fork of the NaaB Tools repository on GitHub or GitLab strictly for the purpose of developing, testing, and submitting contributions or Pull Requests back upstream, you are granted permission to keep all official graphic assets intact within your development fork.
3. **Factual & Educational Editorial Reference**:
   - Authors, journalists, and educators may reproduce unaltered logos in articles, tutorials, and reviews specifically discussing the official NaaB Tools project, subject to nominative fair use principles.

### 3.2 Prohibited Uses (Mandatory Asset Replacement)

1. **Independent Downstream Forks & Derivative Works**:
   - If you modify the codebase, fork the project to create an independent distribution, or deploy an independent public network service (SaaS), you are **NOT** licensed to use, reproduce, modify, or distribute these official graphic assets.
   - You **MUST** remove and replace all official logos, favicons, PWA icons, and social preview banners with your own original graphics before distributing your fork or offering it to network users.
2. **Derivative Logos & Modifications**:
   - You may **NOT** create derivative visual artwork by modifying, altering colors, distorting, or combining the official NaaB logos or icons with other symbols without prior written authorization from NaaB Tech.
3. **Misleading Affiliation**:
   - You may **NOT** display these assets in any manner that implies official sponsorship, partnership, certification, or endorsement by NaaB Tech.

---

## 4. Preservation of Downstream Open-Source Freedoms

To ensure that the exclusion of official graphic artwork in no way weakens or conditions the open-source freedoms guaranteed by the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**:

1. **Unimpaired Software Freedom**:
   - The proprietary copyright on official graphic assets applies solely to the visual design files themselves (`assets/logo.svg`, `assets/favicon.svg`, `favicon.ico`, `assets/icon-*.png`, `assets/og-image.png`). It does **NOT** condition, restrict, or encumber the source code of the application.
2. **Replacement Artwork Instructions**:
   - Downstream developers, fork maintainers, and independent redistributors are free to fork, modify, compile, package, and distribute the software source code under AGPLv3 by replacing the official graphic files with their own original artwork, open-source icons, or generic placeholders.
3. **No Brand Asset Integrity Verification**:
   - The application build, linting, and static validation checks do not enforce cryptographic hash or checksum verification tied to official brand graphics. Independent forks may replace the eight official visual assets with generic or custom files matching standard file formats and dimensions (e.g. 1200x630 px for `og-image.png`), and all automated test and validation scripts will pass without impediment.

---

## 5. Inquiries and Permission Requests

To request permission to use official NaaB brand artwork outside the scope of this policy:

- **Email**: `legal@naabtech.ir`
- **Subject**: `[Brand Asset Permission Request] <Organization / Project Name>`
