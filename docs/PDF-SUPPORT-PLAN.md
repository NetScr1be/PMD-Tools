# PDF Support Plan

**Status:** Direction agreed 2026-12-26. Nothing here is built yet.

## Summary

People will need PDF and PMD side by side while they switch, so PMD-Tools should have basic PDF support. The first version has three features, each kept simple:

1. **Export:** save a `.pmd` file as a PDF.
2. **Import:** turn a PDF's text into a draft `.pmd` marked "needs review".
3. **Compare:** show the original PDF beside the draft while the user cleans it up.

If something has to wait, it is compare, not import.

Export will use the upstream PMD layout engine. Import and compare will use PDF.js and don't depend on that engine, so the two parts can move separately.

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
| **A. Use the upstream module (chosen)** | Layout and PDF export are already written, and pages should match other PMD tools. | Adds a Rust build step and a dependency on a young project. PMD-Tools would no longer be entirely its own code. |
| **B. Write our own layout, then use LibPDF (fallback)** | Keeps PMD-Tools independent. | Means implementing the upstream layout rules (`LAYOUT.md`, about 12,000 words, still a draft for PMD 0.2) before export can work. |

**Fonts: embed them as assets, as we already do.** The upstream rules require every font a file uses to be embedded in it. PMD-Tools already has a working approach: the font data goes in the file as a base64 `%PMD:asset`, and an `@font-face` rule in `%PMD:style` points to it. `article.pmd`, `form.pmd`, `invoice.pmd` and `report.pmd` in `samples/` are built this way, and both previews load their fonts.

New notes would get the same treatment, controlled by a setting:

- **"Embed fonts in new notes", on by default:** a new note starts with a standard set of font assets and the matching style. The file is larger but self-contained.
- **Off:** new notes stay small.

Either way, export adds the fonts to any note that has none, so export works regardless of the setting. Two details to cover:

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

| Library | Licence | Use |
| :--- | :--- | :--- |
| [pmd-rs / pmd-web](https://github.com/portable-markdown/pmd-rs) | MIT | Layout and PDF export. |
| [PDF.js](https://github.com/mozilla/pdf.js) 6.5.438 | Apache-2.0 | Import and viewing. Obsidian's plugin API already provides it through `loadPdfJs()`, so only the PWA would need to bundle it. |
| [LibPDF](https://github.com/LibPDF-js/core) 0.5.4 | MIT, with some Apache-2.0 code | Fallback: export option B, or import if PDF.js falls short. Calls itself beta. |
| [pdf-lib](https://www.npmjs.com/package/pdf-lib) 1.17.1 | MIT | Not used. Last released in 2021, and it does not extract text. |
| [MuPDF.js](https://www.npmjs.com/package/mupdf) 1.28.6 | AGPL-3.0-or-later | Not used, because of its licence. |
| PaperKnife+ | GPL-3.0 | Not used. It is an Android app in Kotlin, and its licence is a problem too. |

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

## Order of work

**Export**

1. **Trial the upstream module.** Build it, load it in Obsidian on desktop and mobile, and export one sample. If it doesn't work there, fall back to option B.
2. **Add the starter fonts** (#29) and the setting for new notes.
3. **Ship export** in the plugin and the PWA (#23).

**Import and compare**

1. **Trial import** on about ten real PDFs to see what the drafts get right and wrong.
2. **Ship import**, starting with headings and paragraphs. Table text comes through as plain lines.
3. **Ship compare**, with import if it is ready and soon after if not. Until then, users can open the PDF in a second pane themselves.

If the export trial works, export could arrive before the planned `v0.3.0`.

## Decisions (2026-12-26)

1. **Scope:** export, import and compare, each kept simple at first. Compare is the one that can wait.
2. **Upstream engine:** PMD-Tools may depend on it.
3. **Fonts:** always available, with a configurable option for new notes.
