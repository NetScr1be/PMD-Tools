# Master Seed & Technical Specification: `PMD-Tools` (Portable Markdown Suite)
**Document ID:** `SPEC-PMD-TOOLS-001`  
**Version:** `0.1.0-alpha` (First-to-Market Basic Layout & Core Functionality)  
**Target Timeline:** 10–14 Days (Alpha Sprint)  
**Repository:** `github.com/<owner>/pmd-tools`  
**Hosting & CI:** GitHub Monorepo + GitHub Releases + GitHub Pages  
**Licensing Model:** Dual License — GNU AGPL-3.0 (Open Source) / Commercial License (`COMMERCIAL-LICENSE.md`)  
**Target Platforms:** Unified Single Codebase — Obsidian Desktop + Mobile (`isDesktopOnly: false`) & Offline-First PWA Editor  

---

## Part 1: Strategic Context, Market Sizing & Commercial Model

### 1.1 Portable Markdown (`.pmd`) Introduction
**Portable Markdown (`.pmd`)** is an open-source, single-file UTF-8 container format designed as a plain-text, version-controllable alternative to PDF. Rather than separating content from layout or relying on opaque binary streams, a `.pmd` file encapsulates document text, deterministic layout rules, styles, embedded assets, interactive forms, and non-destructive annotations inside explicit section markers (`%PMD-0.1` through `%PMD:end`).

* **Core Value Proposition:** Combines the human-readability and Git diffability of Markdown with fixed, deterministic typography (integer-point layout arithmetic, embedded Base64 TTF fonts, inline SVG/raster graphics) and structural workflows (`%PMD:form`, `%PMD:comments`, `%PMD:signatures`).
* **Architectural Fit:** Ideal for contracts, governance records, technical specifications, reproducible reports, and verifiable payloads where layout drift or binary lock-in is unacceptable.

### 1.2 Obsidian Ecosystem, Cross-Platform Reach & Monetization
**Obsidian** is a local-first knowledge base and Markdown editor built on Electron (Windows, macOS, Linux) and Capacitor (iOS, iPadOS, Android) that operates directly on plain-text directories ("vaults").
* **User Base & Scale:** Estimated at **5 to 10 million users**, supported by over **2,700 community plugins**. Top workflow plugins routinely exceed **1 million to 1.5 million downloads**.
* **Single-Codebase Desktop + Mobile Execution:**
  * Obsidian loads the exact same compiled `main.js` bundle on desktop and mobile when `"isDesktopOnly": false` is declared in `manifest.json`.
  * **Hard Constraint (`REQ-CORE-01`):** To guarantee single-codebase mobile compatibility, neither `@pmd-tools/core` nor `@pmd-tools/obsidian-plugin` may import Node.js or Electron built-ins (`fs`, `path`, `crypto`, `buffer`, `os`). All file I/O routes through Obsidian's cross-platform `Vault` / `TextFileView` APIs, and all hashing/cryptography uses standard Web APIs (`TextEncoder`, `SubtleCrypto`).
* **Monetization & Commercial Licensing Strategy:**
  * **Open-Source Tier (GNU AGPL-3.0):** Free for individual users, open-source projects, and non-proprietary usage. Any organization modifying or embedding the codebase into proprietary or network-hosted software must open-source their derivative work under AGPL-3.0 or acquire a Commercial License.
  * **Commercial Tier (Proprietary Commercial License):** Sold directly to enterprises, legal/governance teams, and SaaS vendors embedding `@pmd-tools/core`, custom signing workflows, or white-label `.pmd` tooling into closed-source environments. (Requires Contributor License Agreements [CLAs] for external PRs to preserve sole commercial relicensing rights.)
  * **In-App Support (`fundingUrl`):** `manifest.json` points `"fundingUrl"` to **PayPal** (`https://paypal.me/<handle>`) to surface a native **Support** button inside Obsidian's Community Plugin directory.

### 1.3 Convergence Analysis, Use Cases & Addressable Market

| Use Case | Current Friction in Standard `.md` | `.pmd` + Obsidian + PWA Solution |
| :--- | :--- | :--- |
| **Consultants & Technical Writers** | Exporting notes to PDF destroys plain-text diffs and requires external layout pipelines. | Author on desktop or mobile in Obsidian; save directly as a self-contained `.pmd` deliverable with locked fonts and basic layout preview. |
| **Governance, Legal & Verifiable Records** | PDFs are opaque binaries; standard `.md` shifts layout across viewers and lacks signature blocks. | Deterministic plain-text container guarantees human-readable diffability; `%PMD:signatures` provides an extensible slot for cryptographic ledger verification (e.g., XRPL/Xaman). |
| **Cross-Device & External Collaborators** | Non-Obsidian reviewers cannot open vault files cleanly or leave layout-safe comments. | The **PWA Editor** (hosted on GitHub Pages) opens `.pmd` files directly in any desktop or mobile browser offline-first without requiring logins or software installation. |

* **Addressable Market Sizing (Bottom-Up Estimate):**
  * **Total Obsidian Ecosystem:** ~5M–10M users.
  * **Power-User / Developer / Technical Writer Segment (~15%–20%):** ~750K–2M users.
  * **Serviceable Obtainable Market (SOM — Year 1):** Capturing **1%–3%** of technical power users yields **7,500 to 60,000 active installs**, establishing a top-of-funnel pipeline for voluntary PayPal sponsorships and inbound B2B commercial licensing inquiries.

### 1.4 Grant & Ecosystem Credibility Assessment
* **NLnet Foundation (NGI Zero):** €5,000–€50,000 milestone grants for open document interoperability; requires an EU co-applicant (e.g., **XRPL Labs** in the Netherlands) to satisfy the European dimension rule, aligning directly with `%PMD:signatures` cryptographic verification.
* **Non-Geographic Alternatives:** **Sovereign Tech Fund** and **Emergent Ventures** accept solo international developers building foundational open-source infrastructure.

---

## Part 2: Normative Scope & Explicit Alpha Exclusions (`v0.1.0-alpha`)

### 2.1 Alpha Scope Boundaries
To ship first while preserving architectural integrity for `v0.2.0+`, Alpha (`v0.1.0`) strictly separates **core container guarantees** from **deferred pagination and signing engines**:
* **Included in `v0.1.0-alpha` (`MUST`):**
  * Full UTF-8 `.pmd` section parsing (`%PMD-0.1` header, `meta`, `body`, `style`, `asset`, `form`, `comments`, `signatures`, `%PMD:end` footer).
  * **Byte-for-byte lossless round-trip serialization** of untouched sections during `meta` and `body` edits.
  * Clean authoring view in Obsidian (Desktop + Mobile, `"isDesktopOnly": false`) and GitHub Pages PWA Editor (offline-first, zero logins, stubbed auth/signing hooks).
  * **Basic Layout Preview:** Sandboxed Shadow DOM rendering of `%PMD:body` Markdown, `%PMD:meta` header card, embedded Base64 image resolution (`%PMD:asset`), and basic `%PMD:style` CSS variable/rule application.
  * **Interactive Forms & Table Formulas:** real `field`/`check`/`choice` editing and `table`/`column` formula checking per `SPEC.md` §3.4/§3.5/§4 -- corrected 2026-12-15, these are PMD 0.1 features, not deferred ones (see §2.3).

### 2.2 Normative Rule on Unhandled Sections (`REQ-CORE-05`)
For any PMD 0.1 / 0.2 section or capability listed as **Not Handled in Alpha**, `@pmd-tools/core` `MUST` classify the section as an **Opaque Preserved Block**:
* It `MUST NOT` crash, strip, reformat, or mutate the section's raw bytes on save (`isDirty` remains `false`).
* UI clients (`obsidian-plugin` and `pwa-editor`) `MUST` display a non-blocking status pill (`"Preserved (Read-Only in Alpha)"`) rather than silent omission or broken controls.

### 2.3 Explicit Alpha Exclusion Matrix (Must Mirror in `README.md`)

| Category | Feature / PMD Section | Alpha (`v0.1.0`) Behavior | Engineering & Runtime Guarantee | Planned Target |
| :--- | :--- | :--- | :--- | :--- |
| **Deterministic Layout** | `%PMD:layout` & integer-point pagination math (`0.001pt` rounding, multi-page breaking, multi-column flow) | **Not Handled** (Preview uses responsive single-column Shadow DOM CSS flow rather than exact PDF-identical line/page breaks). | Existing `%PMD:layout` blocks are preserved verbatim on save; `"Stale Layout"` notice shown if `%PMD:body` is edited. | `v0.2.0-beta` |
| **Cryptographic Signatures** | `%PMD:signatures` execution, key management, & on-chain/ledger verification (XRPL/Xaman, WebAuthn) | **Not Handled** (Upstream PMD 0.1 also leaves signature behavior unspecified; Alpha ships stubbed `DocumentSigner` interfaces only). | Existing `%PMD:signatures` sections are preserved byte-for-byte; no UI button implies cryptographic validity in Alpha. | `v0.2.0-beta` |
| **Interactive Forms** | `field`/`check`/`choice` inline directives, `%PMD:form` answer section | **Handled in `v0.1.0-alpha`** (corrected 2026-12-15: deferring this was the wrong call -- `field`/`check`/`choice` are part of PMD 0.1 itself per `SPEC.md` §3.4/§4, not a future-version feature. Rendered as real editable controls per the spec's own validity rules: a `name` belongs to one `field`, one `check`, or one group of `choice`s; a `choice` has a `value`; the `%PMD:form` section's answers match the body's field names 1:1, each check's value is `yes`/`no`, each choice group's value is one member's `value`.). | Edits write through to `%PMD:form` on save; `bad-field`/`bad-form` validity errors surface per spec. | `v0.1.0-alpha` |
| **Table Formulas** | `table`/`column` directives and the formula grammar of `SPEC.md` §3.5 (`is=` attribute, named cell/column references, `sum(above)`/`count`/`min`/`max`/`abs`/`round`) | **Handled in `v0.1.0-alpha`** (corrected 2026-12-15: deferring this was the wrong call -- table formulas are part of PMD 0.1 itself, with a fully specified grammar and exact-rational arithmetic rules, not a future-version feature). Formulas are checked, not computed for display -- the file's stored value is the source of truth; a mismatch is `wrong-value`. | Exact-fraction arithmetic per spec (numerator/denominator below 10^18); `bad-table`/`bad-column`/`bad-cell`/`bad-formula`/`wrong-value` validity errors implemented per `SPEC.md` §3.5/§4. | `v0.1.0-alpha` |
| **Non-Destructive Annotations** | `%PMD:comments` margin threads, passage highlights, & reply creation | **Not Handled** (Comments are not overlaid on the preview pane and cannot be created/edited in Alpha). | Existing `%PMD:comments` blocks are preserved byte-for-byte on save. | `v0.2.0-beta` |
| **Authentication & Accounts** | User logins, cloud sync, OAuth, API keys, & multi-user permissions (PWA & Obsidian) | **Not Handled** (Zero login screens, zero network auth calls, zero user telemetry; `AuthSlot` runs `NoOpAuthProvider`). | All operations execute 100% locally offline; auth interfaces are strictly structural hooks for Beta. | `v0.2.0-beta` |
| **Binary PDF Export** | Direct `.pmd` $\rightarrow$ `.pdf` binary rendering | **Not Handled** (Users rely on browser/OS print-to-PDF from Preview Mode or upstream `pmd-rs` CLI). | Core engine outputs valid UTF-8 `.pmd` containers only. | `v0.3.0` |
| **Embedded Font Shaping** | OpenType ligature tables & custom font-metric line-width calculation from Base64 TTFs | **Not Handled** (Alpha registers Base64 TTFs via standard browser `FontFace` API for visual styling without custom shaping math). | Base64 TTF blocks in `%PMD:asset` remain intact and unmodified. | `v0.2.0-beta` |

---

## Part 3: Technical Framework & Monorepo Architecture

All code, issues, CI workflows, Obsidian release artifacts, and PWA hosting live in a single **GitHub Monorepo** (`pmd-tools`), enforcing strict separation between the core engine and UI adapters:

```text
pmd-tools/
├── docs/
│   └── SPEC-PMD-TOOLS-001.md        # Master Seed & Technical Specification
├── packages/
│   ├── core/                        # @pmd-tools/core (Pure Web-API TypeScript)
│   │   ├── src/
│   │   │   ├── ast/types.ts         # Immutable AST & section node definitions
│   │   │   ├── parser/parse.ts      # UTF-8 tokenizer & section boundary parser
│   │   │   ├── serializer/write.ts  # Byte-preserving round-trip serializer
│   │   │   ├── assets/resolver.ts   # Base64 asset & FontFace descriptor extractor
│   │   │   ├── hooks/auth.ts        # IdentityProvider & DocumentSigner interfaces
│   │   │   └── index.ts             # Public barrel export
│   │   └── tests/                   # Golden-file round-trip & corrupt input tests
│   ├── obsidian-plugin/             # @pmd-tools/obsidian-plugin
│   │   ├── src/
│   │   │   ├── main.ts              # Plugin lifecycle & .pmd extension registration
│   │   │   ├── views/PmdView.ts     # TextFileView (Edit / Basic Preview / Raw modes)
│   │   │   └── render/Preview.ts    # Shadow DOM sandboxed preview renderer
│   │   ├── manifest.json            # isDesktopOnly: false, fundingUrl: PayPal
│   │   └── styles.css               # Scoped Obsidian workspace UI styles
│   └── pwa-editor/                  # @pmd-tools/pwa-editor (PWA Factory Shell)
│       ├── public/
│       │   ├── manifest.webmanifest # Relative paths for GitHub Pages subpath
│       │   └── sw.js                # Offline-first cache-first Service Worker
│       └── src/
│           ├── app.ts               # Responsive shell & AuthSlot DI container
│           ├── storage/local.ts     # File System Access API + Blob/IndexedDB fallback
│           └── render/Preview.ts    # Shared Shadow DOM basic layout renderer
├── .github/workflows/
│   ├── ci.yml                       # Gate runner (G-01 through G-06)
│   ├── release-plugin.yml           # Publishes main.js, manifest.json, styles.css
│   └── deploy-pwa.yml               # Deploys static PWA bundle to GitHub Pages
├── README.md                        # Public docs + explicit Alpha Exclusions matrix
├── LICENSE                          # GNU AGPL-3.0
└── COMMERCIAL-LICENSE.md            # Commercial relicensing terms & contact
```

### 3.1 Core Engine Specification (`@pmd-tools/core`)
* **Runtime Purity (`REQ-CORE-01`):** Zero Node.js built-ins (`fs`, `path`, `crypto`, `buffer`, `os`) and zero DOM dependencies (`window`, `document`). Uses strictly standard ECMAScript + Web APIs (`Uint8Array`, `TextEncoder`, `TextDecoder`, `crypto.subtle`).
* **Lossless Section Preservation (`REQ-CORE-02`):**

```typescript
/**
 * Represents a discrete top-level block inside a Portable Markdown container.
 *
 * @invariant Unmodified sections (`isDirty === false`) retain `rawSlice` verbatim
 * to guarantee byte-for-byte preservation across edit-save cycles.
 */
export interface PmdSection {
  /** Section identifier (e.g., 'meta', 'body', 'style', 'asset', 'signatures'). */
  readonly kind: string;
  /** Optional section parameter (e.g., asset ID or mime-type). */
  readonly qualifier?: string;
  /** Exact original substring from `%PMD:<kind>` up to the next section header. */
  readonly rawSlice: string;
  /** Parsed structured payload (populated for 'meta' and 'body'; null for opaque blocks). */
  parsedData: Record<string, string> | string | null;
  /** True only if the user explicitly mutated `parsedData` in the active session. */
  isDirty: boolean;
}
```

* **Fail-Safe Error Handling (`REQ-CORE-03`):** Missing `%PMD-0.1` opening magic, missing `%PMD:end` closing marker, or malformed section headers `MUST` return `Result.Err(PmdParseError)` and lock UI views into **Read-Only Diagnostic Mode** with save disabled.
* **Alpha Auth & Signing Hooks (`REQ-CORE-04`):** Exports `IdentityProvider` and `DocumentSigner` interfaces alongside `NoOpAuthProvider` (`authenticated: false`, `mode: 'alpha-local'`). `serializeDocument()` accepts an optional `DocumentSigner` hook before writing `%PMD:end`.

### 3.2 Obsidian Plugin (`@pmd-tools/obsidian-plugin`) (`REQ-OBS-01`)
* **Manifest Compliance:** `id`: `"portable-markdown"` (no `"obsidian"` substring), `isDesktopOnly`: `false`, `fundingUrl`: `"https://paypal.me/<handle>"`.
* **Three-Mode `TextFileView` (`PmdView.ts`):**
  1. **Author Mode (Default):** Edits `%PMD:meta` and `%PMD:body` cleanly while isolating Base64 `%PMD:asset` payloads in memory.
  2. **Basic Layout Preview Mode:** Renders `%PMD:meta`, `%PMD:body`, Base64 `%PMD:asset` images, and `%PMD:style` inside an isolated **Shadow DOM** root (`attachShadow({ mode: 'open' })`).
  3. **Raw Container Mode:** Read-only inspection of the raw UTF-8 `.pmd` stream.

### 3.3 PWA Factory Editor (`@pmd-tools/pwa-editor`) (`REQ-PWA-01`)
* **GitHub Pages Hosting:** Configured with relative asset paths (`./`) so the app runs cleanly at `https://<owner>.github.io/pmd-tools/`.
* **Storage Pipeline:** Browser File System Access API (`showOpenFilePicker`) with `<input type="file">` / Blob download fallback + **IndexedDB** crash-recovery snapshots.
* **Alpha Auth Slot:** Mounts `AuthSlot` initialized to `NoOpAuthProvider` with zero login walls in Alpha.

---

## Part 4: Development Standard & Automated CI Gates

Every file `MUST` contain a top-level module purpose header, and every exported symbol `MUST` include TSDoc contracts (`Purpose`, `Invariants`, `Parameters`, `Failure Modes`). All releases `MUST` pass six automated CI gates:

| Gate | Name | Verification Method | Pass Criterion |
| :--- | :--- | :--- | :--- |
| **G-01** | **Lossless Round-Trip** | Mutate `%PMD:body` on fixture with TTF font + PNG asset + signature block. | Byte diff shows 0 changes outside `%PMD:body`. |
| **G-02** | **Cross-Platform Purity** | Static AST/import check on `packages/core` and `packages/obsidian-plugin`. | 0 imports from `node:*`, `fs`, `path`, `crypto`, `electron`. |
| **G-03** | **Obsidian Policy Lint** | Automated check on `manifest.json` and `main.js`. | Valid ID, description $\le$ 250 chars ending in `.`, `isDesktopOnly: false`. |
| **G-04** | **Shadow DOM Isolation** | Render preview inside hostile host stylesheet (`* { color: red !important; }`). | Preview computed styles remain unaffected. |
| **G-05** | **Offline PWA Boot** | Playwright headless test with network disabled after initial load. | PWA opens, edits, and exports `.pmd` file with 0 failed requests. |
| **G-06** | **Unhandled Passthrough** | Mutate `%PMD:body` on fixture containing `%PMD:layout`, `%PMD:form`, `%PMD:comments`, `%PMD:signatures`. | All deferred sections preserved byte-for-byte; `STALE_LAYOUT_UNRECOMPUTED` warning emitted. |

---

## Part 5: 12-Day Execution Schedule (Alpha Sprint)

* **Days 1–4 (`@pmd-tools/core`):** Implement AST types, UTF-8 section parser, byte-preserving serializer, Base64 asset resolver, `NoOpAuthProvider` hooks, and Gate **G-01 / G-02 / G-06** tests.
* **Days 5–8 (`@pmd-tools/obsidian-plugin`):** Scaffold `esbuild` plugin, implement `PmdView` (Author / Basic Layout Preview / Raw modes), Shadow DOM renderer, mobile viewport CSS, and Gate **G-03 / G-04** checks.
* **Days 9–11 (`@pmd-tools/pwa-editor`):** Scaffold PWA Factory shell, Service Worker, IndexedDB + File System Access storage, shared Shadow DOM preview, and Gate **G-05** offline test.
* **Day 12 (Release & Outreach):** Tag `v0.1.0-alpha` on GitHub, publish GitHub Release artifacts + GitHub Pages PWA, submit PR to `obsidian-releases`, and send the live spec + working demo link to Wietse Wind (`@WietseWind`).