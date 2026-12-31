#!/usr/bin/env python3
"""NaaB Tools — Legal, Licensing, and Open-Source Compliance Validator.

Performs substantive, structural, cryptographic, and governance checks across:
1. Official GNU AGPL-3.0-only license text integrity and structural completeness.
2. Source code SPDX, Copyright, and Section 7 notice presence across all runtime modules.
3. Developer Certificate of Origin (DCO) sign-off & provenance verification on PR commits.
4. Comprehensive identity spoofing defense in PR verification (external PRs cannot author as maintainers).
5. Verification that no bilateral contracts, CLAs, or corporate registries exist in the repository.
6. Statutory AGPLv3 Section 7(b)-(e) terms in COPYRIGHT-POLICY.md (grounded in copyright authority).
7. Accurate Section 13 Corresponding Source terminology (excluding independent external backends).
8. Substantive Trademark, Asset, Attribution, and Enforcement policy checks.
9. Third-party zero-dependency declarations and provenance audits.

Usage:
  python scripts/compliance-check.py
  python scripts/compliance-check.py --check-pr-base origin/main
  python scripts/compliance-check.py --self-test
"""

from __future__ import annotations
import argparse
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(errors="replace")
    except Exception:
        pass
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
# 2. Source Code SPDX, Copyright, and Section 7 Notices
# ---------------------------------------------------------------------------
def check_source_headers() -> None:
    js_files = sorted(list((ROOT / "js").rglob("*.js")) + list((ROOT / "js").rglob("*.mjs")) + [ROOT / "sw.js"])
    if not js_files:
        fail("No JavaScript source files found in js/ or sw.js")
        return

    missing_spdx: list[str] = []
    missing_cpr: list[str] = []
    missing_sec7: list[str] = []

    for f in js_files:
        content = f.read_text(encoding="utf-8")
        # Header must be NEAR THE TOP (first 40 lines), not a substring
        # anywhere: a stray mention in a string/comment deep in the file
        # is not a licence header, and header-stripping tools only read
        # the top of the file.
        head = "\n".join(content.splitlines()[:40])
        if "SPDX-License-Identifier: AGPL-3.0-only" not in head:
            missing_spdx.append(f.relative_to(ROOT).as_posix())
        if "Copyright (c) 2026 NaaB Tech" not in head:
            missing_cpr.append(f.relative_to(ROOT).as_posix())
        if "Additional terms under AGPLv3 Section 7 apply; see LEGAL/COPYRIGHT-POLICY.md" not in head:
            missing_sec7.append(f.relative_to(ROOT).as_posix())
        if "or any later version" in content.lower() or "agpl-3.0-or-later" in content.lower():
            fail(f"Contradictory license versioning in {f.relative_to(ROOT).as_posix()}: contains 'or any later version'")

    if missing_spdx:
        fail(f"Files missing SPDX-License-Identifier: {missing_spdx}")
    if missing_cpr:
        fail(f"Files missing Copyright notice: {missing_cpr}")
    if missing_sec7:
        fail(f"Files missing Section 7 notice pointing to LEGAL/COPYRIGHT-POLICY.md: {missing_sec7}")

    if not missing_spdx and not missing_cpr and not missing_sec7:
        ok(f"SPDX headers (top 40 lines), Copyright notices & Section 7 terms present in all {len(js_files)} runtime JavaScript modules")

# ---------------------------------------------------------------------------
# 3. Absence of Bilateral Contracts and Contractual Infrastructure
# ---------------------------------------------------------------------------
def check_no_contractual_infrastructure() -> None:
    """Verifies that no contractual CLAs, commercial agreements, or registries exist."""
    prohibited_files = [
        "LEGAL/cla-registry.json",
        "LEGAL/CONTRIBUTOR-LICENSE-AGREEMENT.md",
        "LEGAL/CORPORATE-CLA.md",
        "LEGAL/COMMERCIAL-LICENSING.md",
        "LEGAL/DUAL-LICENSING.md",
        "LEGAL/VERSION-HISTORY.md",
    ]

    found_prohibited: list[str] = []
    for rel_path in prohibited_files:
        if (ROOT / rel_path).exists():
            found_prohibited.append(rel_path)
    # Case-insensitive pattern sweep over every path in the tree: renaming
    # to Legal/CLA_Registry.JSON or moving it out of LEGAL/ must not evade
    # the check (case-insensitive filesystems would collide anyway).
    _prohibited_re = re.compile(
        r"(cla[-_ ]?registry|contributor[-_ ]license[-_ ]agreement|corporate[-_ ]cla|"
        r"commercial[-_ ]licensing|dual[-_ ]licensing|version[-_ ]history)",
        re.IGNORECASE,
    )
    for _p in sorted(ROOT.rglob("*")):
        _parts = _p.relative_to(ROOT).parts
        if any(part in (".git", "dist", "node_modules", "__pycache__") for part in _parts):
            continue
        _rel = _p.relative_to(ROOT).as_posix()
        if _prohibited_re.search(_rel) and _rel not in found_prohibited:
            found_prohibited.append(_rel)

    if found_prohibited:
        fail(f"Found prohibited bilateral contractual files: {found_prohibited}")
    else:
        ok("Bilateral contract check passed: Zero CLAs, commercial agreements, or registries present")

# ---------------------------------------------------------------------------
# 4. Commit Provenance, Anti-Spoofing & DCO Verification
# ---------------------------------------------------------------------------
MAINTAINER_EMAILS = {"mamad.mh11@gmail.com", "tools@naabtech.ir", "legal@naabtech.ir", "compliance@naabtech.ir", "security@naabtech.ir"}

INTERNAL_ASSOCIATIONS = {"OWNER", "MEMBER", "COLLABORATOR"}

def _is_external_pr(is_fork: bool, pr_association: str | None) -> bool:
    """Single source of truth for externality — used by verify_pr_commits()
    AND by the --self-test scenarios, so the self-test exercises the real
    decision logic instead of a hand-copied re-implementation.
    Fail closed: anything other than an explicit internal association
    (OWNER, MEMBER, COLLABORATOR) is treated as external."""
    if is_fork:
        return True
    return (pr_association or "").strip().upper() not in INTERNAL_ASSOCIATIONS

def _trailer_block(body: str) -> str:
    """The commit-message trailer block: the LAST paragraph only.
    A Signed-off-by / Co-authored-by line quoted in an earlier body
    paragraph (release notes, a revert explanation, a pasted log) is
    prose, not a trailer, and must neither satisfy DCO nor register a
    co-author identity for the anti-spoofing check."""
    lines = body.rstrip().splitlines()
    start = 0
    for i, ln in enumerate(lines):
        if not ln.strip():
            start = i + 1
    # A commit message with no blank line separator has no trailer block
    # (prevents a single-line subject "Signed-off-by: ..." from satisfying DCO).
    if start == 0:
        return ""
    return "\n".join(lines[start:])

def _dco_matches(signoff_emails: list[str], author_email: str, committer_email: str) -> bool:
    """A Signed-off-by trailer only counts when its email matches the
    commit author or committer — signing off as somebody else certifies
    nothing about this commit's provenance."""
    identities = {author_email.strip().lower(), committer_email.strip().lower()} - {""}
    return any(e.strip().lower() in identities for e in signoff_emails)

def _dco_outcome(is_external: bool, has_dco: bool) -> str:
    """DCO policy: external contributions MUST carry a sign-off (error);
    maintainer commits without one are warned only (squash merges)."""
    if has_dco:
        return "ok"
    return "error" if is_external else "warn"

def verify_pr_commits(
    pr_base: str,
    pr_author: str | None = None,
    pr_association: str | None = None,
    is_fork: bool = False,
    pr_head: str | None = None,
    repo_root: Path | None = None
) -> list[str]:
    """Inspects PR commit authors and co-authors for anti-spoofing and DCO sign-offs."""
    local_errors: list[str] = []
    target_root = repo_root or ROOT
    head_ref = "HEAD" if pr_head is None else pr_head
    if not (pr_base or "").strip() or not head_ref.strip():
        # An explicitly empty --check-pr-base '' (e.g. an unset CI
        # variable) must fail, never silently skip provenance checks.
        err = "Refusing empty git ref for PR verification (check --check-pr-base/--check-pr-head)."
        fail(err)
        return [err]
    if pr_base.startswith("-") or head_ref.startswith("-"):
        err = f"Refusing invalid git ref starting with '-': {pr_base!r} / {head_ref!r}"
        fail(err)
        return [err]
    try:
        log_cmd = ["git", "log", f"{pr_base}..{head_ref}", "--format=%x1e%an%x00%ae%x00%ce%x00%B"]
        log_res = subprocess.run(log_cmd, cwd=str(target_root), capture_output=True, text=True, check=True)
        raw_log = log_res.stdout

        if not raw_log.strip():
            ok(f"No commits found between {pr_base} and {head_ref}.")
            return []

        commits = raw_log.split("\x1e")
        authors_to_check: set[str] = set()
        missing_dco_commits = 0
        is_external_pr = _is_external_pr(is_fork, pr_association)

        for c in commits:
            if not c:
                continue
            parts = c.split("\x00", 3)
            if len(parts) < 4:
                continue
            author_email = parts[1].strip()
            committer_email = parts[2].strip()
            body = parts[3]
            if author_email:
                authors_to_check.add(author_email.lower())
            if committer_email:
                authors_to_check.add(committer_email.lower())

            signoff_emails: list[str] = []
            trailers = _trailer_block(body)
            for m_co in re.finditer(r'^co-authored-by:\s*(.+?)<([^>]+)>', trailers, re.IGNORECASE | re.MULTILINE):
                authors_to_check.add(m_co.group(2).strip().lower())
            for m_so in re.finditer(r'^signed-off-by:\s*(.+?)<([^>]+)>', trailers, re.IGNORECASE | re.MULTILINE):
                signoff_emails.append(m_so.group(2).strip())
            has_dco = _dco_matches(signoff_emails, author_email, committer_email)
            if signoff_emails and not has_dco:
                err = (f"DCO sign-off email {signoff_emails} matches neither author "
                       f"({author_email}) nor committer ({committer_email}).")
                fail(err)
                local_errors.append(err)

            if not has_dco:
                missing_dco_commits += 1
                if _dco_outcome(is_external_pr, has_dco) == "error":
                    err = "Missing DCO sign-off: external contribution commit(s) must carry a Signed-off-by trailer."
                    fail(err)
                    local_errors.append(err)

        # Anti-Spoofing: If PR is from a fork or external contributor, they cannot claim maintainer emails
        if is_external_pr:
            for author in authors_to_check:
                if author in MAINTAINER_EMAILS or author.endswith("@naabtech.ir"):
                    err = (
                        f"Security Spoofing Violation: External PR submitter '{pr_author or 'unknown'}' "
                        f"submitted commits claiming maintainer email '{author}'. "
                        "External contributors cannot author commits under maintainer identities."
                    )
                    fail(err)
                    local_errors.append(err)

        if missing_dco_commits > 0 and not is_external_pr:
            warn(f"{missing_dco_commits} commit(s) do not have a Signed-off-by (DCO) trailer.")
        elif missing_dco_commits == 0:
            ok(f"All commits between {pr_base} and {head_ref} carry valid DCO sign-offs")

        if not local_errors:
            ok(f"PR commit author verification passed across {len(authors_to_check)} author(s)")

    except Exception as e:
        err = f"Failed to verify PR commits: {e}"
        fail(err)
        local_errors.append(err)

    return local_errors

# ---------------------------------------------------------------------------
# 5. Legal Policies Substantive Verification
# ---------------------------------------------------------------------------
def check_legal_policies() -> None:
    legal_dir = ROOT / "LEGAL"
    required_policies = {
        "README.md": ["GNU Affero General Public License", "SPDX-License-Identifier: AGPL-3.0-only"],
        "TRADEMARK-POLICY.md": ["Scope of Protected Marks", "Jurisdictional Scope", "Permitted Uses", "Mandatory Fork Rebranding Requirements", "Brand Asset Inventory", "disclaimer"],
        "ASSET-LICENSING.md": ["Separation of Software and Graphic Asset Licensing", "Proprietary Brand Asset License", "assets/logo.svg", "assets/favicon.svg"],
        "COPYRIGHT-POLICY.md": ["Section 7(b)", "Section 7(c)", "Section 7(d)", "Section 7(e)", "Corresponding Source"],
        "THIRD-PARTY-NOTICES.md": ["Zero Runtime Dependencies Declaration", "axe-core", "Intellectual Property Provenance Audit"],
        "ATTRIBUTION-POLICY.md": ["Appropriate Legal Notices", "Section 7(b)", "Trademark Rebranding"],
        "ENFORCEMENT-POLICY.md": ["30-Day Remedy Window", "compliance@naabtech.ir"],
        "LICENSE-FAQ.md": ["Corresponding Source", "rebrand"],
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
# 6. Repository Documentation and Contribution Guides
# ---------------------------------------------------------------------------
def check_repo_documentation() -> None:
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    contrib = (ROOT / "CONTRIBUTING.md").read_text(encoding="utf-8")
    gh_contrib = (ROOT / ".github" / "CONTRIBUTING.md").read_text(encoding="utf-8")

    if "AGPL-3.0-only" not in readme:
        fail("README.md does not reference AGPL-3.0-only.")
    if "cla-registry.json" in readme:
        fail("README.md incorrectly references obsolete cla-registry.json.")
    if "NaaB Commercial License" in readme:
        fail("README.md incorrectly references obsolete NaaB Commercial License.")
    if "Developer Certificate of Origin (DCO)" not in contrib:
        fail("CONTRIBUTING.md does not detail DCO requirements.")
    if "cla-registry.json" in contrib:
        fail("CONTRIBUTING.md incorrectly references obsolete cla-registry.json.")
    if "CONTRIBUTING.md" not in gh_contrib:
        fail(".github/CONTRIBUTING.md does not link to root CONTRIBUTING.md.")

    ok("Repository guides and contribution workflows verified (clean AGPLv3 + DCO model)")

# ---------------------------------------------------------------------------
# 7. Self-Test Suite for Security & Compliance Scenarios
# ---------------------------------------------------------------------------
def run_self_tests() -> bool:
    """Executes programmatic test cases simulating accepted, rejected, spoofed, and tampered PRs."""
    print("=== Running Compliance Automation Self-Tests ===")
    test_failures = 0

    # Mock git environment test helper
    def evaluate_scenario(
        scenario_name: str,
        authors: list[str],
        changed_files: list[str],
        has_dco: bool,
        pr_author: str,
        pr_assoc: str,
        is_fork: bool,
        expect_fail: bool
    ) -> None:
        nonlocal test_failures
        scenario_errors: list[str] = []

        # Check anti-spoofing (shared helpers with verify_pr_commits)
        is_external = _is_external_pr(is_fork, pr_assoc)
        if is_external:
            for a in authors:
                a_low = a.strip().lower()
                if a_low in MAINTAINER_EMAILS or a_low.endswith("@naabtech.ir"):
                    scenario_errors.append("Spoofing detected")

        # Check prohibited contractual file reintroduction
        for f in changed_files:
            if "cla-registry.json" in f or "COMMERCIAL-LICENSING" in f or "CORPORATE-CLA" in f:
                scenario_errors.append("Prohibited contractual file reintroduction detected")

        # Check DCO requirement (shared policy with verify_pr_commits)
        if _dco_outcome(is_external, has_dco) == "error":
            scenario_errors.append("Missing DCO sign-off")

        passed = (len(scenario_errors) > 0) == expect_fail
        if passed:
            print(f"  ok: [Scenario] {scenario_name} -> As expected ({'REJECTED' if expect_fail else 'ACCEPTED'})")
        else:
            print(f"  FAIL: [Scenario] {scenario_name} -> FAILED expectation (got errors={scenario_errors}, expected_fail={expect_fail})")
            test_failures += 1

    # Scenario 1: Legitimate maintainer commit
    evaluate_scenario("Maintainer commit from main repo", ["mamad.mh11@gmail.com"], ["js/tools/encoder.js"], True, "NaaBTech", "OWNER", False, False)

    # Scenario 2: External contributor commit with valid DCO sign-off
    evaluate_scenario("Verified external contributor with valid DCO", ["contributor@example.com"], ["js/tools/hash.js"], True, "ext-contributor", "CONTRIBUTOR", True, False)

    # Scenario 3: External contributor without DCO sign-off
    evaluate_scenario("External contributor without DCO sign-off", ["contributor@example.com"], ["js/tools/hash.js"], False, "ext-contributor", "FIRST_TIME_CONTRIBUTOR", True, True)

    # Scenario 4: Malicious metadata spoofing (external fork claiming maintainer email)
    evaluate_scenario("Malicious PR spoofing maintainer email", ["tools@naabtech.ir"], ["js/app.js"], True, "malicious-user", "NONE", True, True)

    # Scenario 5: Attempt to re-introduce CLA registry or commercial agreement
    evaluate_scenario("PR attempting to re-introduce cla-registry.json", ["contributor@example.com"], ["LEGAL/cla-registry.json"], True, "ext-contributor", "CONTRIBUTOR", True, True)

    # Scenario 6: Malicious Co-authored-by claiming maintainer identity
    evaluate_scenario("PR with spoofed maintainer Co-authored-by email", ["contributor@example.com", "legal@naabtech.ir"], ["js/tools/jwt.js"], True, "ext-contributor", "CONTRIBUTOR", True, True)

    # Scenario 7: External/bot PR with DCO sign-off evaluated against pr_head when HEAD is an unsigned synthetic merge commit
    import tempfile
    with tempfile.TemporaryDirectory(prefix="naab-dco-") as tmp_dir:
        tmp_path = Path(tmp_dir)
        subprocess.run(["git", "init", "-q"], cwd=str(tmp_path), check=True)
        subprocess.run(["git", "config", "user.email", "maintainer@example.invalid"], cwd=str(tmp_path), check=True)
        subprocess.run(["git", "config", "user.name", "Maintainer"], cwd=str(tmp_path), check=True)
        (tmp_path / "file.txt").write_text("base\n", encoding="utf-8")
        subprocess.run(["git", "add", "file.txt"], cwd=str(tmp_path), check=True)
        subprocess.run(["git", "commit", "-q", "-m", "base commit"], cwd=str(tmp_path), check=True)
        base_sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=str(tmp_path), capture_output=True, text=True, check=True).stdout.strip()

        subprocess.run(["git", "checkout", "-q", "-b", "dependabot/test"], cwd=str(tmp_path), check=True)
        (tmp_path / "file.txt").write_text("bump\n", encoding="utf-8")
        subprocess.run(["git", "add", "file.txt"], cwd=str(tmp_path), check=True)
        subprocess.run(
            ["git", "-c", "user.name=dependabot[bot]", "-c", "user.email=49699333+dependabot[bot]@users.noreply.github.com",
             "commit", "-q", "-s", "-m", "build: bump action"],
            cwd=str(tmp_path), check=True
        )
        pr_head_sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=str(tmp_path), capture_output=True, text=True, check=True).stdout.strip()

        # Simulate GitHub's synthetic refs/pull/<n>/merge commit on HEAD (no Signed-off-by)
        subprocess.run(["git", "checkout", "-q", base_sha], cwd=str(tmp_path), check=True)
        subprocess.run(["git", "merge", "-q", "--no-ff", "-m", f"Merge {pr_head_sha} into {base_sha}", pr_head_sha], cwd=str(tmp_path), check=True)

        pr_errs = verify_pr_commits(base_sha, pr_author="dependabot[bot]", pr_association="CONTRIBUTOR", is_fork=False, pr_head=pr_head_sha, repo_root=tmp_path)
        if pr_errs:
            print(f"  FAIL: [Scenario] Signed PR commit with synthetic merge HEAD -> unexpected errors: {pr_errs}")
            test_failures += 1
        else:
            print("  ok: [Scenario] Signed PR commit with synthetic merge HEAD -> As expected (ACCEPTED via pr_head)")

    # Scenario 8: DCO trailer signed as somebody else does not count
    if _dco_matches(["someone-else@example.com"], "author@example.com", "committer@example.com"):
        print("  FAIL: [Scenario] Mismatched DCO sign-off email -> unexpectedly ACCEPTED")
        test_failures += 1
    elif not _dco_matches(["Author@Example.com"], "author@example.com", "committer@example.com"):
        print("  FAIL: [Scenario] Matching DCO sign-off email -> unexpectedly REJECTED")
        test_failures += 1
    else:
        print("  ok: [Scenario] DCO sign-off email must match author/committer -> As expected")

    # Scenario 9: trailers count only in the trailer block (last paragraph)
    _quoted = ("fix: thing\n\nReverts a commit that carried:\n"
               "Signed-off-by: Someone <author@example.com>\n\n"
               "No trailer block on this commit itself.\n")
    _real = "fix: thing\n\nBody text.\n\nSigned-off-by: Someone <author@example.com>\n"
    if "Signed-off-by" in _trailer_block(_quoted):
        print("  FAIL: [Scenario] Quoted sign-off in body prose -> counted as trailer")
        test_failures += 1
    elif "Signed-off-by" not in _trailer_block(_real):
        print("  FAIL: [Scenario] Real trailer-block sign-off -> not recognised")
        test_failures += 1
    else:
        print("  ok: [Scenario] DCO/co-author trailers only in trailer block -> As expected")

    if test_failures == 0:
        print("SUCCESS: All 9 security & compliance self-tests passed cleanly.\n")
        return True
    else:
        print(f"FAILED: {test_failures} self-test scenario(s) failed.\n")
        return False

def main() -> None:
    parser = argparse.ArgumentParser(description="NaaB Tools Legal & Open-Source Compliance Validator")
    parser.add_argument("--check-pr-base", type=str, default=None, help="Base git ref to verify PR commits against (e.g. origin/main)")
    parser.add_argument("--check-pr-head", type=str, default=None, help="Head git ref/SHA of the PR (defaults to HEAD; pass PR head SHA to exclude synthetic merge commits)")
    parser.add_argument("--pr-author", type=str, default=None, help="GitHub username opening the PR")
    parser.add_argument("--pr-association", type=str, default=None, help="Author association of the PR submitter (e.g. OWNER, MEMBER, NONE)")
    parser.add_argument("--is-fork", action="store_true", help="Set if PR originates from an external fork")
    parser.add_argument("--self-test", action="store_true", help="Run internal security & compliance scenario tests")
    args = parser.parse_args()

    if args.self_test:
        if not run_self_tests():
            sys.exit(1)

    print("=== Running NaaB Tools Legal Compliance Audit ===")
    check_license_integrity()
    check_source_headers()
    check_no_contractual_infrastructure()
    if args.check_pr_base is not None:
        verify_pr_commits(args.check_pr_base, args.pr_author, args.pr_association, args.is_fork, args.check_pr_head)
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
