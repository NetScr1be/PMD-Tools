# PMD-Tools (Portable Markdown Suite)

**Version:** `0.1.0-alpha`  
**Specification:** [docs/SPEC-PMD-TOOLS-001.md](docs/SPEC-PMD-TOOLS-001.md) & [docs/pmd-spec/SPEC.md](docs/pmd-spec/SPEC.md)  
**Licensing:** Dual License — GNU AGPL-3.0 ([LICENSE](LICENSE)) / Commercial License ([COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md))

`PMD-Tools` is a single-codebase, offline-first authoring and basic preview suite for **Portable Markdown (`.pmd`)**, a single-file UTF-8 plain-text document container format framed by `%PMD-0.1` and `%PMD:end`.

---

## Monorepo Packages

* **`packages/core` (`@pmd-tools/core`)**: Pure Web-API TypeScript container parser, byte-preserving round-trip serializer, immutable AST state-transition helpers, `utf8`/`base64` asset resolver, zero-DOM Markdown sanitizer, and stubbed auth/signing hooks. Zero Node.js or DOM dependencies (`REQ-CORE-01`).
* **`packages/obsidian-plugin` (`@pmd-tools/obsidian-plugin`)**: Cross-platform Obsidian Desktop + Mobile plugin (`isDesktopOnly: false`, plugin ID `portable-markdown`) providing Author, Basic Layout Preview (Shadow DOM), and Raw Container modes.
* **`packages/pwa-editor` (`@pmd-tools/pwa-editor`)**: Offline-first GitHub Pages PWA editor using relative `./` paths, cache-first Service Worker, File System Access API + IndexedDB snapshots, and `NoOpAuthProvider`.

---

## Explicit Alpha Exclusion Matrix (`v0.1.0-alpha`)

| Category | Feature / PMD Section | Alpha (`v0.1.0`) Behavior | Engineering & Runtime Guarantee | Planned Target |
| :--- | :--- | :--- | :--- | :--- |
| **Deterministic Layout** | `%PMD:layout` & integer-point pagination math (`0.001pt` rounding, multi-page breaking, multi-column flow) | **Not Handled** (Preview uses responsive single-column Shadow DOM CSS flow rather than exact PDF-identical line/page breaks). | Existing `%PMD:layout` blocks are preserved verbatim on save; `"Stale Layout"` notice & `STALE_LAYOUT_UNRECOMPUTED` warning emitted if `%PMD:body` or `%PMD:meta` is edited. | `v0.2.0-beta` |
| **Cryptographic Signatures** | `%PMD:signature` execution, key management, & on-chain/ledger verification (XRPL/Xaman, WebAuthn) | **Not Handled** (Upstream PMD 0.1 leaves signature behavior reserved; Alpha ships stubbed `DocumentSigner` interfaces only). | Existing `%PMD:signature` sections are preserved byte-for-byte; no UI button implies cryptographic validity in Alpha. | `v0.2.0-beta` |
| **Interactive Forms** | `%PMD:form` field rendering, checkbox/radio state mutation, & form validation | **Not Handled** (Form directives in `%PMD:body` render as static read-only badges; `%PMD:form` answers are not editable via UI). | Existing `%PMD:form` answer lines are preserved untouched during `%PMD:body` edits. | `v0.2.0-beta` |
| **Table Formulas** | Row/column spreadsheet formulas & locale number reformatting inside PMD tables | **Not Handled** (Table cells render their stored literal values without recalculating or validating formulas). | Stored cell values and formula syntax in `%PMD:body` / `%PMD:style` remain untouched. | `v0.2.0-beta` |
| **Non-Destructive Annotations** | `%PMD:comments` margin threads, passage highlights, & reply creation | **Not Handled** (Comments are not overlaid on the preview pane and cannot be created/edited in Alpha). | Existing `%PMD:comments` blocks are preserved byte-for-byte on save. | `v0.2.0-beta` |
| **Authentication & Accounts** | User logins, cloud sync, OAuth, API keys, & multi-user permissions (PWA & Obsidian) | **Not Handled** (Zero login screens, zero network auth calls, zero user telemetry; `AuthSlot` runs `NoOpAuthProvider`). | All operations execute 100% locally offline; auth interfaces are strictly structural hooks for Beta. | `v0.2.0-beta` |
| **Binary PDF Export** | Direct `.pmd` -> `.pdf` binary rendering | **Not Handled** (Users rely on browser/OS print-to-PDF from Preview Mode or upstream `pmd-rs` CLI). | Core engine outputs valid UTF-8 `.pmd` containers only. | `v0.3.0` |
| **Embedded Font Shaping** | OpenType ligature tables & custom font-metric line-width calculation from Base64 TTFs | **Not Handled** (Alpha registers Base64 TTFs via standard browser `FontFace` API for visual styling without custom shaping math). | Base64 TTF blocks in `%PMD:asset` remain intact and unmodified. | `v0.2.0-beta` |

---

## Development Setup

```bash
git submodule update --init --recursive
git config core.hooksPath .githooks
npm install
npm run verify:gates
```

## Upstream Specification & Font Notice

The `docs/pmd-spec/` submodule contains the Portable Markdown 0.1 specification (MIT) and sample `.pmd` documents embedding subsets of **Noto Serif** and **Noto Sans Mono** licensed under the SIL Open Font License, Version 1.1 ([docs/pmd-spec/samples/OFL.txt](docs/pmd-spec/samples/OFL.txt)).
