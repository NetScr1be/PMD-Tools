# PDF Support Plan

**Status:** Proposal, 2026-12-26. Nothing here is built, and the scope and library choices are not final.

## Summary

People will need PDF and PMD side by side while they switch, so PMD-Tools should have basic PDF support. This plan proposes three features:

1. **Export:** save a `.pmd` file as a PDF.
2. **Import:** turn a PDF's text into a draft `.pmd` marked "needs review".
3. **Compare:** show the original PDF beside the draft while the user cleans it up.

The proposed route is to reuse the upstream PMD layout engine for export, and PDF.js for import and viewing. The first step is a small trial of the upstream engine inside Obsidian, because export depends on it.

## Why

- People already have PDFs, and the people they send files to will still expect PDFs.
- Today PMD-Tools users can only print to PDF from the preview. The preview does not calculate real pages, so page breaks may not match other PMD tools.
- `SPEC-PMD-TOOLS-001.md` already plans exact layout for `v0.2.0-beta` and direct PDF export for `v0.3.0`. It does not mention import.

**Out of scope:** merging, splitting, compressing, signing or editing PDFs. Free tools already do these, and they don't help anyone move to PMD.

## Feature 1: Export PMD to PDF

Tracked in #23 (Download PDF button in Obsidian). Starter fonts are tracked in #29.

A PDF library can write a PDF file, but it cannot decide where PMD's lines and pages break. That layout work is the hard part, and PMD-Tools does not have it yet.

Upstream [pmd-rs](https://github.com/portable-markdown/pmd-rs) does. Its `pmd-web` crate compiles the layout engine to WebAssembly (code that runs in a browser) and includes a function that returns the file as a PDF. It is MIT licensed.

| Option | For | Against |
| :--- | :--- | :--- |
| **A. Use the upstream module (proposed)** | Layout and PDF export are already written, and pages should match other PMD tools. | Adds a Rust build step and a dependency on a young project. PMD-Tools would no longer be entirely its own code. |
| **B. Write our own layout, then use LibPDF** | Keeps PMD-Tools independent. | Means implementing the upstream layout rules (`LAYOUT.md`, about 12,000 words, still a draft for PMD 0.2) before export can work. |

**Fonts: embed them as assets, as we already do.** The upstream rules require every font a file uses to be embedded in it. PMD-Tools already has a working approach: the font data goes in the file as a base64 `%PMD:asset`, and an `@font-face` rule in `%PMD:style` points to it. `article.pmd`, `form.pmd`, `invoice.pmd` and `report.pmd` in `samples/` are built this way, and both previews load their fonts.

Export would apply the same approach to notes that have no font yet, such as those made with "New PMD note", by adding a standard set of font assets and the matching style. Two details to cover:

- **Styles:** regular, plus bold and italic where the note uses them. Upstream does not fake a missing bold or italic.
- **Characters:** the font must contain every character in the note, or upstream reports an error.

For a sense of size, `article.pmd` embeds four font files and is about 140 KB in total.

## Feature 2: Import a PDF as a draft

The import would read the text, make a best guess at headings and paragraphs, and save a new `.pmd` marked "needs review". The original PDF would not be changed.

Manual cleanup is unavoidable, and a newer PMD spec will not fix it. Many PDFs store only text and its position, without saying what is a heading, a paragraph or a table.

| Content | What to expect |
| :--- | :--- |
| Paragraphs | Usable, but line breaks need rejoining. |
| Headings | Guessed from font size. |
| Tables | Text comes through, but rows and columns have to be guessed or rebuilt by hand. |
| Page headers, footers and page numbers | Mixed in with the text unless filtered out. |
| Images, forms and comments | Not in the first version. |
| Scans | No text to read without OCR. The import should say so and stop. |

Neither the PMD spec nor pmd-rs describes PDF import, so there is nothing upstream to reuse.

## Feature 3: Compare the original and the draft

Show the PDF in one pane and the draft in the other, so cleanup is a matter of checking rather than trial and error. Synchronized scrolling can wait.

## Libraries

| Library | Licence | Proposed use |
| :--- | :--- | :--- |
| [pmd-rs / pmd-web](https://github.com/portable-markdown/pmd-rs) | MIT | Layout and PDF export. |
| [PDF.js](https://github.com/mozilla/pdf.js) 6.5.438 | Apache-2.0 | Import and viewing. Obsidian's plugin API already provides it through `loadPdfJs()`, so only the PWA would need to bundle it. |
| [LibPDF](https://github.com/LibPDF-js/core) 0.5.4 | MIT, with some Apache-2.0 code | Fallback: export option B, or import if PDF.js falls short. Calls itself beta. |
| [pdf-lib](https://www.npmjs.com/package/pdf-lib) 1.17.1 | MIT | Not proposed. Last released in 2021, and it does not extract text. |
| [MuPDF.js](https://www.npmjs.com/package/mupdf) 1.28.6 | AGPL-3.0-or-later | Not proposed, because of its licence. |
| PaperKnife+ | GPL-3.0 | Not proposed. It is an Android app in Kotlin, and its licence is a problem too. |

**Why licences matter here:** PMD-Tools is offered under AGPL-3.0 and under a separate commercial licence. GPL or AGPL code from someone else cannot be included in the commercial version without that owner's permission. MIT and Apache-2.0 code can, as long as their notices are kept.

## What was checked

| Check | Result |
| :--- | :--- |
| LibPDF 0.5.4 text extraction | Read a one-page test file and a page of a 1,023-page PDF. A small table came out as plain lines ("Item Qty"), with its columns lost. |
| PDF.js 6.5.438 text extraction | Read the same two files, with a position and size for each piece of text. |
| LibPDF size | About 990 KB minified (261 KB compressed). The whole plugin is about 106 KB today. |
| LibPDF and the CI gates | Its browser bundle has no `require()` of a Node module, so it should pass G-03. G-02 checks only our own source and does not look inside dependencies. |
| pmd-rs and pmd-web | Source and documentation read only. **Not built or run.** |

**Not yet known:**

- Whether the upstream module runs in Obsidian, especially on mobile, and how large it is.
- Which PDF.js version Obsidian provides. The test above used the npm version, in Node.
- How good a draft import produces from real documents such as invoices, contracts and reports.

## Proposed order

1. **Trial the upstream module.** Build it, load it in Obsidian on desktop and mobile, and export one sample. This settles option A or B.
2. **Reuse the font-as-asset approach for ordinary notes**, by adding the standard font assets and style when a note has none.
3. **Ship export** in the plugin and the PWA.
4. **Trial import** on about ten real PDFs, then decide whether the drafts save enough time to be worth shipping.
5. **Ship import and compare together**, since import is hard to clean up without the original in view.

If option A works, export could arrive before the planned `v0.3.0`.

## Decisions needed

1. Is the scope right: export, import as a draft, and compare?
2. Is it acceptable for PMD-Tools to depend on the upstream engine, or should it stay entirely its own code?
3. Should the font assets be added when a note is created, or only at export? Adding them at creation makes every note larger but keeps it self-contained.
