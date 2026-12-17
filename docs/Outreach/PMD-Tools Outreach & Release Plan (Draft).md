# PMD-Tools Outreach & Release Plan (Draft)

## Purpose & How to Use This Doc

This document is a handoff brief for **Claude Web** (and a working reference for PMD-Tools outreach).

If you paste or attach this file in Claude Web, Claude should be able to:
1. Understand the exact state of **PMD-Tools** (`~/Projects/PMD-Tools`, `NetScr1be/PMD-Tools`, branch `main`) as of **December 15, 2026**.
2. Use the **accurate framing** ("an early implementation" — Obsidian plugin + PWA — rather than claiming to be the *first* implementation).
3. Draft tailored, low-pressure outreach notes/pitches for relevant journalists, creators, and community threads *after* the new plugin and PWA releases are cut and verified.
4. Keep track of which outlets/threads are high-fit, moderate-fit, or community-only, and what still needs to be confirmed before sending anything.

---

## Background & Current Project State

### What PMD-Tools Is
- **Repo:** `NetScr1be/PMD-Tools` (`~/Projects/PMD-Tools`, branch `main`)
- **Goal:** Provide an early implementation of **Portable Markdown (PMD 0.1)** (by Gianluca Esposito) across an **Obsidian plugin** (`@pmd-tools` / `portable-markdown`) and a **PWA** (`packages/pwa-editor`), enabling plain-text editing alongside PMD 0.1 features such as checked tables/formulas and `%PMD:form` interactive fields.

### Where Things Stand (Dec 15, 2026)
- **Base commit / release context:** `HEAD` at `f2ae797` on `origin/main` following PMD 0.1 table/column/formula grammar and form (`:field` / `:check` / `:choice`, `%PMD:form`) implementation across `c5b98cd`–`f2ae797` (Issue #14). Obsidian plugin manifest is at `0.1.5` (published release `0.1.5` is live as Latest).
- **In-flight work being committed & released next:**
  - Version-string / logger fixes and inserting missing `%PMD:form` sections in valid order (`packages/core/src/serializer/write.ts`, `packages/core/src/logging/logger.ts`, `packages/core/tests/roundtrip.test.ts`, `packages/obsidian-plugin/src/main.ts`).
  - Fixing Author → Preview → Author edit revert races, making Raw Container editable, surfacing body-edit rejections, and wiring `:field` / `:check` / `:choice` inputs in Basic Preview to persist into `%PMD:form` (`PmdView.ts`, `Preview.ts`).
  - CodeMirror 6 editor (`packages/obsidian-plugin/src/editor/cmEditor.ts`) replacing `<textarea>` for Author Mode body editing and Raw Container (Issue #15), plus `esbuild.config.mjs`, `package.json`, and `references/obsidian-sample-plugin`.
  - Moving toward a **new release for both the Obsidian plugin and the PWA**, followed by end-to-end verification in the live Obsidian test vault (`/home/patrick/Projects/ObsidianPlugInTest`) before reaching out externally.

### Pre-Outreach Gate
Do **not** send pitches until:
1. The new commits and releases (Obsidian plugin + PWA) are actually published/live.
2. Live vault testing confirms CodeMirror editing (line numbers, undo/redo, mode switching) and `%PMD:form` persistence work end-to-end.
3. Any unconfirmed details (such as final release tags/dates or exact feature status) are verified rather than guessed.

---

## Messaging & Framing Rules

### 1. Call It "An Early Implementation"
- **Say:** *"an early implementation"* (or *"an early third-party implementation"*).
- **Do not claim:** *"the first implementation."* Gianluca Esposito's spec effort includes the `pmd-rs` Rust toolkit and reference browser viewer, and other community tools may appear quickly. "Early implementation" is accurate, credible, and defensible.

### 2. Ground Every Claim in What Actually Works
- Highlight the concrete angle that fits journalists and readers who care about plain-text formats and note-taking workflows:
  - Editing `.pmd` in **Obsidian** (CodeMirror 6 editor + live `%PMD:form` persistence + table/formula evaluation) alongside a **PWA**.
  - Keeping plain-text ergonomics while handling structured tables/formulas and forms.
- Be transparent that PMD 0.1 is an early draft specification (with layout/style proposals discussed for `0.2`) and that this is an early implementation rather than full specification/layout parity.

### 3. Tone & Channel Discipline
- Keep messages concise, factual, and helpful—no hype or spam.
- Tailor to what the writer/creator actually focused on (plain-text workflows, testing `pmd-rs` limitations, or `.pmd` form/table mechanics).
- Treat community threads (like Hacker News) as community updates/discussions rather than press pitches.

---

## Coverage List: Outlets, Authors & Threads

### High-Fit Targets

| Outlet / Platform | Author / Handle | Title & Link | Date | Why It Fits / Angle |
| :--- | :--- | :--- | :--- | :--- |
| **It's FOSS** | **Sourav Rudra** | *"Portable Markdown Wants the Same Pages on Every Computer"* ([itsfoss.com](https://itsfoss.com/news/portable-markdown-document-format/)) | Dec 14, 2026 | Covers open text formats and plain-text workflows; good fit for an early Obsidian plugin + PWA implementation. |
| **the for loops** | **N. Noaman** | *"One file that reads as text and prints as pages: PMD, tested"* ([theforloops.com](https://theforloops.com/posts/portable-markdown-pmd-pdf-alternative-tested)) | Dec 12, 2026 | **Very high fit.** Explicitly noted that only one implementation (`pmd-rs`) existed during testing and tested forms, tables/formulas, and editing behavior. |
| **YouTube** | Creator unlisted in snippet | *"This New Open-Source Format Wants to Replace PDF With One"* ([youtube.com](https://www.youtube.com/watch?v=B8jJktugx3I)) | Dec 15, 2026 | **High fit.** Covers `.pmd` structure, checked tables/formulas, and `%PMD:form` editing—matches the plugin/PWA feature set closely. |

### Moderate-Fit / Language-Specific Targets

| Outlet / Platform | Author / Handle | Title & Link | Date | Why It Fits / Angle |
| :--- | :--- | :--- | :--- | :--- |
| **Zisima** | Author unlisted in snippet | *"Portable Markdown : un format auto‑vérifiant qui remplace le PDF"* ([service.zisima.com](https://service.zisima.com/portable-markdown-un-format-auto-verifiant-qui-remplace-le-pdf/)) | Dec 14, 2026 | French-language coverage of PMD as a self-verifying format; optional French tip if desired. |

### Community Threads (Not Press Pitches)

| Platform | Participants / Notes | Thread & Link | Date | How to Use |
| :--- | :--- | :--- | :--- | :--- |
| **Hacker News** | Thread participants (e.g., `olivia-banks`, `breakwaterlabs`, `api`) | *"Portable Markdown – A PDF Alternative"* ([news.ycombinator.com](https://news.ycombinator.com/item?id=50859578)) | Dec 11, 2026 | Share a factual update once both the plugin and PWA releases are live—useful for technical feedback, not a journalist pitch. |

---

## How Claude Web Can Help Next

When you share this doc with Claude Web, you can ask it to:
1. **Draft short, tailored outreach notes** (for example, one for *the for loops*, one for *It's FOSS*, and a comment for the *YouTube* video or *Hacker News* thread) once you confirm the exact release version numbers and URLs.
2. **Review any additional articles** you found in your earlier search to decide whether they belong in High-Fit, Moderate-Fit, or Skip.
3. **Tighten or localize** a pitch (such as a clean French note for Zisima) while keeping the *"early implementation"* framing intact.

### Information to Supply to Claude Web Before Finalizing Outreach
- Final release versions / tags and links for **both** the Obsidian plugin and the PWA
- Confirmation that live vault testing passed for CodeMirror editing and `%PMD:form` persistence
- Any extra article URLs or author names from your earlier search