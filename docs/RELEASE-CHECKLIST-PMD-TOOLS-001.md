# Release Checklist: `PMD-Tools`
**Document ID:** `RELEASE-CHECKLIST-PMD-TOOLS-001`
**Version:** `1.1.0`

A manual checklist for things the automated suite (`npm run verify:gates`, the one Playwright e2e test) does not cover: real behavior inside an actual Obsidian vault, and the real public-facing state after a release ships. Written after a release night where most of this was done ad hoc, from screenshots, with nothing to repeat next time.

---

## Pre-release (before tagging)

1. **Automated gates.** `npm run verify:gates` and `npx playwright test tests/offline.spec.ts` both pass clean.
2. **Manifest version sync.** Already enforced by Gate G-03 (`scripts/gate-obsidian-policy.mjs`) -- confirm it still passes rather than re-checking by hand.
3. **Log line shows the real version, not a stale literal.** Load the freshly-built plugin in a real vault, check the developer console: the "Portable Markdown plugin loaded" line must show the actual installed version (real bug found and fixed once already -- a hardcoded literal never changed across releases).
4. **Settings tab.** Open Settings -> Portable Markdown in a real vault running the freshly-built plugin. Click both buttons ("Open GitHub Issues", "Support via PayPal") and confirm each actually opens the right URL.
5. **Exercise every sample in `samples/`, in a real vault, across all three editor modes (Author, Basic Preview, Raw Container):**
   - Valid samples (`minimal.pmd`, `article.pmd`, `invoice.pmd`, `form.pmd`, `report.pmd`, `pmd-protocol-tour.pmd`) render cleanly with no diagnostic banner.
   - Anti-pattern samples do **not** all behave the same way -- confirmed against `packages/core/tests/invalid-samples.test.ts` and `parser.test.ts`, not assumed. Three real categories, not one:
     - **Trigger Read-Only Diagnostic Mode for real**, with the correct error code and line number: `missing-end.pmd` (`MISSING_END_MARKER`), `unsupported-version.pmd` (`UNSUPPORTED_VERSION`), `bad-meta.pmd` (`BAD_META`), `bad-base64.pmd` (`BAD_BASE64`), `bad-cell.pmd` (`bad-cell`), `bad-column.pmd` (`bad-column`), `bad-formula.pmd` (`bad-formula`), `wrong-value.pmd` (`wrong-value`), `bad-table.pmd` (`bad-table`).
     - **Known gaps -- render clean, no banner, on purpose, not yet validated:** `bad-attribute.pmd`, `bad-comment.pmd`, `bad-directive.pmd`, `bad-field.pmd`, `bad-form.pmd`, `bad-indent.pmd`, `bad-list-marker.pmd`, `duplicate-id.pmd`. Each has its own `KNOWN GAP`-prefixed test in `invalid-samples.test.ts` pinning this exact behavior -- a clean render here is a pass, not a bug.
     - **Handled gracefully without a diagnostic banner:** `unknown-asset.pmd` (inline missing-asset placeholder), `unclosed-fence.pmd` (implicitly closed at the body boundary).
     - **Opaque by design, not rendered/validated at all in Alpha:** `bad-layout.pmd`.
   - All 20 are exercised by real automated tests as of #20 (closed) -- the earlier claim here that none were tested is stale.

6. **Try a beta on a real phone.** In GitHub: Actions -> "Publish Obsidian Plugin Beta" -> Run workflow, with the branch to test and a version such as `0.1.12-beta.1`. On the phone, install BRAT from Obsidian's community plugins, run "BRAT: Plugins: Add a beta plugin for testing", enter `NetScr1be/PMD-Tools` and pick the beta. When the full release is out, reinstall the plugin from the community directory: Obsidian does not offer 0.1.12 as an update to someone on 0.1.12-beta.1.

## Post-release (after the tag/release exists)

1. **Release assets.** The GitHub release has exactly `main.js`, `manifest.json`, `styles.css` -- no `.sha256` clutter -- and a verified build-provenance attestation for `main.js`/`styles.css`.
2. **Real upgrade path.** In a vault with an *older* real version already installed (not a fresh install), click "Check for updates" in Obsidian's own Community plugins panel and confirm it actually upgrades to the new version -- a fresh install can hide bugs an upgrade-over-an-old-version exposes.
3. **Public listing.** `community.obsidian.md/plugins/portable-markdown` eventually shows the new version (expect a real propagation delay -- confirmed once already that the page can rebuild without yet reflecting a brand-new release).
