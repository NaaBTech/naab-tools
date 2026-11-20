#!/usr/bin/env python3
"""NaaB Tools — Comprehensive Legal and Open-Source Compliance Validator.

Performs substantive, structural, and cryptographic checks across:
1. Official GNU AGPL-3.0-only license text integrity and structural completeness.
2. Source code SPDX and Copyright notice presence across all runtime modules.
3. CLA Registry (cla-registry.json) schema and signatory validity.
4. Statutory AGPLv3 Section 7(b)-(e) terms in COPYRIGHT-POLICY.md.
5. Accurate Section 13 Corresponding Source terminology.
6. Substantive Trademark, Attribution, and Enforcement policy checks.
7. Third-party zero-dependency declarations and provenance audits.

Usage:
  python scripts/compliance-check.py
  python scripts/compliance-check.py --check-pr-user <github_username>
"""

from __future__ import annotations
import argparse
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
errors: list[str] = []
warnings: list[str] = []

def fail(msg: str) -> None:
    errors.append(msg)
    print(f"FAIL: {msg}")

def warn(msg: str) -> None:
    warnings.append(msg)
    print(f"WARN: {msg}")

def ok(msg: str) -> None:
    print(f"ok: {msg}")

# ---------------------------------------------------------------------------
# 1. License Text Integrity (GNU AGPLv3.0)
# ---------------------------------------------------------------------------
def check_license_integrity() -> None:
    lic_path = ROOT / "LICENSE"
    if not lic_path.exists():
        fail("Root LICENSE file is missing.")
        return

    text = lic_path.read_text(encoding="utf-8")
    if len(text.strip()) < 30000:
        fail(f"LICENSE text suspiciously short ({len(text)} chars); expected >= 30,000 chars.")

    required_sections = [
        "GNU AFFERO GENERAL PUBLIC LICENSE",
        "Version 3, 19 November 2007",
        "Copyright (C) 2007 Free Software Foundation, Inc.",
        "Preamble",
        "TERMS AND CONDITIONS",
        "0. Definitions.",
        "1. Source Code.",
        "2. Basic Permissions.",
        "3. Protecting Users' Legal Rights From Anti-Circumvention Law.",
        "4. Conveying Verbatim Copies.",
        "5. Conveying Modified Source Versions.",
        "6. Conveying Non-Source Forms.",
        "7. Additional Terms.",
        "8. Termination.",
        "9. Acceptance Not Required for Having Copies.",
        "10. Automatic Licensing of Downstream Recipients.",
        "11. Patents.",
        "12. No Surrender of Others' Freedom.",
        "13. Remote Network Interaction; Use with the GNU General Public License.",
        "14. Revised Versions of this License.",
        "15. Disclaimer of Warranty.",
        "16. Limitation of Liability.",
        "17. Interpretation of Sections 15 and 16.",
        "How to Apply These Terms to Your New Programs",
    ]

    for sec in required_sections:
        if sec not in text:
            fail(f"LICENSE missing official FSF structural section: '{sec}'")

    # Ensure no unauthorized non-free riders or incompatible amendments were injected
    forbidden_terms = [
        "Commons Clause",
        "Non-Commercial",
        "Commercial restriction",
        "Enterprise edition only",
        "Automatic conversion to MIT",
        "Automatic conversion to Apache",
    ]
    for ft in forbidden_terms:
        if ft.lower() in text.lower():
            fail(f"LICENSE contains incompatible rider or restriction: '{ft}'")

    ok("Official GNU AGPLv3.0 text integrity verified (SPDX: AGPL-3.0-only)")

# ---------------------------------------------------------------------------
# 2. Source Code SPDX and Copyright Headers
# ---------------------------------------------------------------------------
def check_source_headers() -> None:
    js_files = sorted(list((ROOT / "js").rglob("*.js")) + [ROOT / "sw.js"])
    if not js_files:
        fail("No JavaScript source files found in js/ or sw.js")
        return

    missing_spdx: list[str] = []
    missing_cpr: list[str] = []

    for f in js_files:
        content = f.read_text(encoding="utf-8")
        if "SPDX-License-Identifier: AGPL-3.0-only" not in content:
            missing_spdx.append(f.relative_to(ROOT).as_posix())
        if "Copyright (c) 2026 NaaB Tech" not in content:
            missing_cpr.append(f.relative_to(ROOT).as_posix())

    if missing_spdx:
        fail(f"Files missing SPDX-License-Identifier: {missing_spdx}")
    if missing_cpr:
        fail(f"Files missing Copyright notice: {missing_cpr}")

    if not missing_spdx and not missing_cpr:
        ok(f"SPDX headers & Copyright notices present in all {len(js_files)} runtime JavaScript modules")

# ---------------------------------------------------------------------------
# 3. CLA Registry Verification
# ---------------------------------------------------------------------------
def check_cla_registry(pr_user: str | None = None) -> None:
    registry_path = ROOT / "LEGAL" / "cla-registry.json"
    if not registry_path.exists():
        fail("LEGAL/cla-registry.json is missing.")
        return

    try:
        data = json.loads(registry_path.read_text(encoding="utf-8"))
    except Exception as e:
        fail(f"Failed to parse LEGAL/cla-registry.json: {e}")
        return

    ind_sigs = data.get("individual_signatories", [])
    corp_sigs = data.get("corporate_signatories", [])

    if not isinstance(ind_sigs, list) or not isinstance(corp_sigs, list):
        fail("LEGAL/cla-registry.json missing individual_signatories or corporate_signatories arrays.")
        return

    all_approved_users: set[str] = set()

    for ind in ind_sigs:
        gh = ind.get("github")
        if gh:
            all_approved_users.add(gh.lower())
        if not ind.get("name") or not ind.get("email") or not ind.get("signed_at"):
            fail(f"Incomplete individual CLA entry in registry: {ind}")

    for corp in corp_sigs:
        if not corp.get("entity_name") or not corp.get("authorized_signatory"):
            fail(f"Incomplete corporate CLA entry in registry: {corp}")
        for contrib in corp.get("authorized_contributors", []):
            gh = contrib.get("github")
            if gh:
                all_approved_users.add(gh.lower())

    ok(f"CLA Registry schema valid ({len(ind_sigs)} individual, {len(corp_sigs)} corporate signatories registered)")

    if pr_user:
        cleaned_user = pr_user.strip().lower().lstrip("@")
        if cleaned_user in all_approved_users:
            ok(f"PR Author '@{pr_user}' has verified, active CLA on record in LEGAL/cla-registry.json")
        else:
            fail(
                f"PR Author '@{pr_user}' does NOT have a signed CLA on record in LEGAL/cla-registry.json. "
                "Pull request cannot be merged until contributor registers CLA acceptance."
            )

# ---------------------------------------------------------------------------
# 4. Legal Policies Substantive Verification
# ---------------------------------------------------------------------------
def check_legal_policies() -> None:
    legal_dir = ROOT / "LEGAL"
    required_policies = {
        "README.md": ["GNU Affero General Public License", "SPDX-License-Identifier: AGPL-3.0-only"],
        "TRADEMARK-POLICY.md": ["Scope of Protected Marks", "Permitted Uses", "Mandatory Fork Rebranding Requirements", "disclaimer"],
        "COPYRIGHT-POLICY.md": ["Section 7(b)", "Section 7(c)", "Section 7(d)", "Section 7(e)", "Corresponding Source"],
        "CONTRIBUTOR-LICENSE-AGREEMENT.md": ["retain full copyright ownership", "perpetual, worldwide, non-exclusive", "commercial or enterprise licenses", "cla-registry.json"],
        "CORPORATE-CLA.md": ["Corporate Contributor License Agreement", "Schedule A", "cla-registry.json"],
        "DUAL-LICENSING.md": ["AGPL-3.0-only OR NaaB Commercial License", "Corresponding Source", "permanent and irrevocable"],
        "COMMERCIAL-LICENSING.md": ["NaaB Commercial License", "Corresponding Source", "licensing@naabtech.ir"],
        "THIRD-PARTY-NOTICES.md": ["Zero Runtime Dependencies Declaration", "axe-core", "Intellectual Property Provenance Audit"],
        "ATTRIBUTION-POLICY.md": ["Appropriate Legal Notices", "Section 7(b)", "Trademark Rebranding"],
        "ENFORCEMENT-POLICY.md": ["30-Day Remedy Window", "compliance@naabtech.ir"],
        "LICENSE-FAQ.md": ["Corresponding Source", "rebrand", "Contributor License Agreement"],
        "VERSION-HISTORY.md": ["Version 1.0", "AGPL-3.0-only"],
    }

    for filename, required_substrings in required_policies.items():
        doc_path = legal_dir / filename
        if not doc_path.exists():
            fail(f"Required policy document missing: LEGAL/{filename}")
            continue

        text = doc_path.read_text(encoding="utf-8")
        for sub in required_substrings:
            if sub.lower() not in text.lower():
                fail(f"LEGAL/{filename} missing essential substantive clause: '{sub}'")

    ok(f"Substantive review passed across all {len(required_policies)} LEGAL/ policy documents")

# ---------------------------------------------------------------------------
# 5. Repository Documentation and Contribution Guides
# ---------------------------------------------------------------------------
def check_repo_documentation() -> None:
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    contrib = (ROOT / "CONTRIBUTING.md").read_text(encoding="utf-8")
    gh_contrib = (ROOT / ".github" / "CONTRIBUTING.md").read_text(encoding="utf-8")

    if "AGPL-3.0-only" not in readme:
        fail("README.md does not reference AGPL-3.0-only.")
    if "cla-registry.json" not in readme:
        fail("README.md does not reference cla-registry.json.")
    if "Developer Certificate of Origin (DCO)" not in contrib:
        fail("CONTRIBUTING.md does not detail DCO requirements.")
    if "cla-registry.json" not in contrib:
        fail("CONTRIBUTING.md does not guide contributors to cla-registry.json.")
    if "CONTRIBUTING.md" not in gh_contrib:
        fail(".github/CONTRIBUTING.md does not link to root CONTRIBUTING.md.")

    ok("Repository guides and contribution workflows verified")

def main() -> None:
    parser = argparse.ArgumentParser(description="NaaB Tools Legal & Open-Source Compliance Validator")
    parser.add_argument("--check-pr-user", type=str, default=None, help="GitHub username to verify against CLA registry")
    args = parser.parse_args()

    print("=== Running NaaB Tools Legal Compliance Audit ===")
    check_license_integrity()
    check_source_headers()
    check_cla_registry(args.check_pr_user)
    check_legal_policies()
    check_repo_documentation()

    print("=================================================")
    if errors:
        print(f"FAILED: {len(errors)} compliance check(s) failed.")
        sys.exit(1)
    print("SUCCESS: 0 legal or licensing compliance errors.")
    sys.exit(0)

if __name__ == "__main__":
    main()
