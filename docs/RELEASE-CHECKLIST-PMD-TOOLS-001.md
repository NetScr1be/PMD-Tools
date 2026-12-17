# Release Checklist: `PMD-Tools`
**Document ID:** `RELEASE-CHECKLIST-PMD-TOOLS-001`
**Version:** `1.0.0`

A manual checklist for things the automated suite (`npm run verify:gates`, the one Playwright e2e test) does not cover: real behavior inside an actual Obsidian vault, and the real public-facing state after a release ships. Written after a release night where most of this was done ad hoc, from screenshots, with nothing to repeat next time.

---

## Pre-release (before tagging)

1. **Automated gates.** `npm run verify:gates` and `npx playwright test tests/offline.spec.ts` both pass clean.
2. **Manifest version sync.** Already enforced by Gate G-03 (`scripts/gate-obsidian-policy.mjs`) -- confirm it still passes rather than re-checking by hand.
3. **Log line shows the real version, not a stale literal.** Load the freshly-built plugin in a real vault, check the developer console: the "Portable Markdown plugin loaded" line must show the actual installed version (real bug found and fixed once already -- a hardcoded literal never changed across releases).
4. **Settings tab.** Open Settings -> Portable Markdown in a real vault running the freshly-built plugin. Click both buttons ("Open GitHub Issues", "Support via PayPal") and confirm each actually opens the right URL.
5. **Exercise every sample in `samples/`, in a real vault, across all three editor modes (Author, Basic Preview, Raw Container):**
   - Valid samples (`minimal.pmd`, `article.pmd`, `invoice.pmd`, `form.pmd`, `report.pmd`, `pmd-protocol-tour.pmd`) render cleanly with no diagnostic banner.
   - Anti-pattern samples (`bad-attribute.pmd`, `bad-base64.pmd`, `bad-cell.pmd`, `bad-column.pmd`, `bad-comment.pmd`, `bad-directive.pmd`, `bad-field.pmd`, `bad-form.pmd`, `bad-formula.pmd`, `bad-indent.pmd`, `bad-layout.pmd`, `bad-list-marker.pmd`, `bad-meta.pmd`, `bad-table.pmd`, `duplicate-id.pmd`, `missing-end.pmd`, `unclosed-fence.pmd`, `unknown-asset.pmd`, `unsupported-version.pmd`, `wrong-value.pmd`) each trigger Read-Only Diagnostic Mode with the correct error code and line number, not a silent failure or a crash.
   - As of this writing none of these 20 anti-pattern samples are exercised by any automated test either (only `pmd-protocol-tour.pmd` is, for one specific regression) -- see the tracking issue for wiring at least some of them into `packages/core/tests/`.

## Post-release (after the tag/release exists)

1. **Release assets.** The GitHub release has exactly `main.js`, `manifest.json`, `styles.css` -- no `.sha256` clutter -- and a verified build-provenance attestation for `main.js`/`styles.css`.
2. **Real upgrade path.** In a vault with an *older* real version already installed (not a fresh install), click "Check for updates" in Obsidian's own Community plugins panel and confirm it actually upgrades to the new version -- a fresh install can hide bugs an upgrade-over-an-old-version exposes.
3. **Public listing.** `community.obsidian.md/plugins/portable-markdown` eventually shows the new version (expect a real propagation delay -- confirmed once already that the page can rebuild without yet reflecting a brand-new release).
