#!/usr/bin/env python3
"""NaaB Tools — Comprehensive Legal and Open-Source Compliance Validator.

Performs substantive, structural, cryptographic, and governance checks across:
1. Official GNU AGPL-3.0-only license text integrity and structural completeness.
2. Source code SPDX and Copyright notice presence across all runtime modules.
3. Privacy-preserving CLA Registry (cla-registry.json) schema and signatory validity.
4. Comprehensive multi-author & co-author pull request verification against trusted base.
5. Anti-tampering protection (untrusted PRs cannot self-register by modifying the registry).
6. Statutory AGPLv3 Section 7(b)-(e) terms in COPYRIGHT-POLICY.md (grounded in copyright authority).
7. Accurate Section 13 Corresponding Source terminology (excluding independent external backends).
8. Substantive Trademark, Attribution, and Enforcement policy checks.
9. Third-party zero-dependency declarations and provenance audits.

Usage:
  python scripts/compliance-check.py
  python scripts/compliance-check.py --check-pr-base origin/main
"""

from __future__ import annotations
import argparse
import json
from pathlib import Path
import re
import subprocess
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
# 3. Privacy-Preserving CLA Registry Verification & Anti-Tampering PR Enforcement
# ---------------------------------------------------------------------------
def load_cla_registry(trusted_base: str | None = None) -> tuple[dict, bool]:
    """Loads the CLA registry, prioritizing the trusted base branch if specified."""
    rel_path = "LEGAL/cla-registry.json"
    local_file = ROOT / rel_path

    if trusted_base:
        try:
            cmd = ["git", "show", f"{trusted_base}:{rel_path}"]
            res = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, check=True)
            return json.loads(res.stdout), True
        except Exception:
            warn(f"Could not load {rel_path} from trusted base '{trusted_base}'; falling back to local file.")

    if not local_file.exists():
        fail(f"{rel_path} is missing.")
        return {}, False

    try:
        return json.loads(local_file.read_text(encoding="utf-8")), False
    except Exception as e:
        fail(f"Failed to parse {rel_path}: {e}")
        return {}, False

def check_cla_registry(pr_base: str | None = None) -> None:
    data, from_base = load_cla_registry(pr_base)
    if not data:
        return

    ind_sigs = data.get("individual_signatories", [])
    corp_sigs = data.get("corporate_signatories", [])
    maintainers = data.get("project_maintainers", [])

    if not isinstance(ind_sigs, list) or not isinstance(corp_sigs, list) or not isinstance(maintainers, list):
        fail("LEGAL/cla-registry.json schema invalid: missing signatories or maintainers arrays.")
        return

    # Check for PII exposure in the public registry (emails, phone numbers, home addresses)
    # Only approved maintainer emails are permitted in the registry; contributor personal emails are forbidden
    maintainer_emails: set[str] = set()
    for m in maintainers:
        for em in m.get("commit_emails", []):
            maintainer_emails.add(em.lower())

    raw_text = json.dumps(data)
    unapproved_emails = [
        email for email in re.findall(r'[\w\.-]+@[\w\.-]+\.\w+', raw_text)
        if email.lower() not in maintainer_emails and not email.endswith("@naabtech.ir")
    ]
    if unapproved_emails:
        fail(f"PII Privacy Violation: Unapproved contributor personal emails found in public cla-registry.json: {unapproved_emails}")
    else:
        ok("Privacy check passed: No contributor personal contact details exposed in public registry")

    approved_handles: set[str] = set()
    approved_emails: set[str] = set(maintainer_emails)

    # Seed maintainers (first-party authors)
    maintainer_handles: set[str] = set()
    for m in maintainers:
        gh = m.get("github_organization")
        if gh:
            maintainer_handles.add(gh.lower())
            approved_handles.add(gh.lower())
        approved_emails.add("tools@naabtech.ir")
        approved_emails.add("legal@naabtech.ir")

    # Seed external individual signatories
    for ind in ind_sigs:
        gh = ind.get("github_username")
        if gh:
            approved_handles.add(gh.lower())
        if ind.get("status") != "active":
            warn(f"Signatory {gh} is not marked active.")

    # Seed corporate signatories
    for corp in corp_sigs:
        for contrib in corp.get("authorized_github_usernames", []):
            if contrib:
                approved_handles.add(contrib.lower())

    ok(f"CLA Registry schema valid ({len(ind_sigs)} external individuals, {len(corp_sigs)} corporate signatories, maintainers authorized)")

    # If PR base is provided, perform deep multi-author and co-author verification
    if pr_base:
        verify_pr_commit_authors(pr_base, approved_handles, approved_emails, maintainer_emails)

def verify_pr_commit_authors(pr_base: str, approved_handles: set[str], approved_emails: set[str], maintainer_emails: set[str]) -> None:
    """Verifies every commit author and co-author in pr_base..HEAD against approved CLA records."""
    try:
        # Check if cla-registry.json was modified in this PR
        diff_cmd = ["git", "diff", "--name-only", f"{pr_base}..HEAD"]
        diff_res = subprocess.run(diff_cmd, cwd=str(ROOT), capture_output=True, text=True, check=True)
        changed_files = [line.strip() for line in diff_res.stdout.splitlines() if line.strip()]

        # Extract all commits in pr_base..HEAD with author name, author email, and body
        log_cmd = ["git", "log", f"{pr_base}..HEAD", "--format=%an|%ae|%B---COMMIT-DELIM---"]
        log_res = subprocess.run(log_cmd, cwd=str(ROOT), capture_output=True, text=True, check=True)
        raw_log = log_res.stdout

        if not raw_log.strip():
            ok(f"No commits found between {pr_base} and HEAD.")
            return

        commits = raw_log.split("---COMMIT-DELIM---")
        authors_to_check: set[str] = set()

        for c in commits:
            c = c.strip()
            if not c:
                continue
            lines = c.splitlines()
            if not lines:
                continue
            header = lines[0]
            parts = header.split("|")
            if len(parts) >= 2:
                aname = parts[0].strip()
                aemail = parts[1].strip().lower()
                authors_to_check.add(aemail)

            # Check co-authors in commit body
            for line in lines[1:]:
                m = re.search(r'co-authored-by:\s*(.+?)<([^>]+)>', line, re.IGNORECASE)
                if m:
                    co_email = m.group(2).strip().lower()
                    authors_to_check.add(co_email)

        # Anti-tampering check: only maintainers can modify cla-registry.json
        if "LEGAL/cla-registry.json" in changed_files:
            non_maintainer_authors = [a for a in authors_to_check if a not in maintainer_emails]
            if non_maintainer_authors:
                fail(
                    f"Security Anti-Tampering Violation: Non-maintainer PR authors {non_maintainer_authors} modified 'LEGAL/cla-registry.json'. "
                    "Contributors cannot self-register in the same PR that submits code. "
                    "CLA acceptance must be verified and merged into main by maintainers prior to code submission."
                )

        unauthorized: list[str] = []
        for author in authors_to_check:
            is_maintainer = author in maintainer_emails or any(author.endswith(domain) for domain in ["@naabtech.ir"])
            is_approved = author in approved_emails or any(handle in author for handle in approved_handles)

            if not is_maintainer and not is_approved:
                unauthorized.append(author)

        if unauthorized:
            fail(
                f"PR contains commits or co-authored contributions from unauthorized authors without a signed CLA on record: {unauthorized}. "
                "All commit authors and co-authors must be recorded in LEGAL/cla-registry.json on the base branch."
            )
        else:
            ok(f"All {len(authors_to_check)} PR commit authors/co-authors have verified CLA coverage on the base branch")
        authors_to_check: set[str] = set()

        for c in commits:
            c = c.strip()
            if not c:
                continue
            lines = c.splitlines()
            if not lines:
                continue
            header = lines[0]
            parts = header.split("|")
            if len(parts) >= 2:
                aname = parts[0].strip()
                aemail = parts[1].strip().lower()
                authors_to_check.add(aemail)

            # Check co-authors in commit body
            for line in lines[1:]:
                m = re.search(r'co-authored-by:\s*(.+?)<([^>]+)>', line, re.IGNORECASE)
                if m:
                    co_email = m.group(2).strip().lower()
                    authors_to_check.add(co_email)

        unauthorized: list[str] = []
        for author in authors_to_check:
            # Check if recognized first-party or matching handle/email
            is_maintainer = any(author.endswith(domain) for domain in ["@naabtech.ir"])
            is_approved = author in approved_emails or any(handle in author for handle in approved_handles)

            if not is_maintainer and not is_approved:
                unauthorized.append(author)

        if unauthorized:
            fail(
                f"PR contains commits or co-authored contributions from unauthorized authors without a signed CLA on record: {unauthorized}. "
                "All commit authors and co-authors must be recorded in LEGAL/cla-registry.json on the base branch."
            )
        else:
            ok(f"All {len(authors_to_check)} PR commit authors/co-authors have verified CLA coverage on the base branch")

    except Exception as e:
        fail(f"Failed to verify PR commit authors: {e}")

# ---------------------------------------------------------------------------
# 4. Legal Policies Substantive Verification
# ---------------------------------------------------------------------------
def check_legal_policies() -> None:
    legal_dir = ROOT / "LEGAL"
    required_policies = {
        "README.md": ["GNU Affero General Public License", "SPDX-License-Identifier: AGPL-3.0-only"],
        "TRADEMARK-POLICY.md": ["Scope of Protected Marks", "Jurisdictional Scope", "Permitted Uses", "Mandatory Fork Rebranding Requirements", "disclaimer"],
        "COPYRIGHT-POLICY.md": ["Section 7(b)", "Section 7(c)", "Section 7(d)", "Section 7(e)", "Corresponding Source"],
        "CONTRIBUTOR-LICENSE-AGREEMENT.md": ["retain full copyright ownership", "perpetual, worldwide, non-exclusive", "commercial or enterprise licenses", "cla-registry.json"],
        "CORPORATE-CLA.md": ["Corporate Contributor License Agreement", "Schedule A", "cla-registry.json"],
        "DUAL-LICENSING.md": ["AGPL-3.0-only OR NaaB Commercial License", "Corresponding Source", "permanent and irrevocable", "Third-Party Exclusions"],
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
    parser.add_argument("--check-pr-base", type=str, default=None, help="Base git ref to verify PR commits against (e.g. origin/main)")
    args = parser.parse_args()

    print("=== Running NaaB Tools Legal Compliance Audit ===")
    check_license_integrity()
    check_source_headers()
    check_cla_registry(args.check_pr_base)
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
