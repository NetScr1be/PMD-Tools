# Portable Markdown (PMD-Tools)

**Portable Markdown (`.pmd`)** is a plain-text alternative to PDF that you can keep editing. Create documents with tables, forms, and calculated totals, on desktop and mobile.

A PDF is a dead end -- once you have one, you can't really edit it; you go back to whatever made it and export a brand new one from scratch.

PMD skips that. You open the same file, make a change, save it, and everything you didn't touch comes back exactly as it was -- no silent reformatting, nothing dropped. That's a lossless tool, authored and previewed across desktop and mobile.

This repo holds the format tools, the **Portable Markdown** Obsidian plugin, and a standalone PWA editor.

## What it does

A `.pmd` file is one plain-text file that holds a whole document: its text, tables, forms, pictures and styling. In Obsidian, you can:

- **Write in plain text and see the result.** Author is for writing, and Basic Preview shows the finished document with its own styles, fonts and pictures.
- **See mistakes as you type.** A line with a problem gets a red underline. Rest the pointer on it, and a plain explanation tells you what is wrong.
- **Make tables that check their own math.** Line totals, subtotals and tax can be formulas. If you change a number, press Recalculate to update everything that depends on it.
- **Catch table slips.** A missing cell, an extra cell or a wrong total is pointed out, with the row it is in. Columns can be lined up left, center or right.
- **Fill in forms.** Text fields, tick boxes and choices work in Basic Preview, on a computer or a phone, and the answers are saved in the file.
- **Keep everything in one file.** Pictures and fonts travel inside the document, so nothing goes missing when you send it.
- **Look under the hood.** Raw Container shows the whole file as text, exactly as it is saved.

> **Early-stage project.** Both the [Portable Markdown spec](https://github.com/portable-markdown/spec) and this plugin's code are under active, frequent development. Please update to the latest plugin version before filing an issue -- it may already be fixed.

## How it compares

- **PDF:** a PDF is for the finished copy. A .pmd is the copy you keep editing. PMD-Tools doesn't export PDF yet; the separate pmd-rs tool does.
- **Markdown:** headings, lists and links are written the same way. PMD adds forms, tables that calculate, and pictures and fonts inside the file.
- **HTML:** use HTML when text should reflow to fit the screen. PMD is meant for documents where "page 3, line 12" is the same words for every reader.
- **Typst and LaTeX:** better for math and bibliographies. PMD 0.1 treats math like `$x^2$` as plain text.

Adapted from [portablemarkdown.com](https://portablemarkdown.com/).

## Feedback & Issues

Found a bug, have a question, or want to suggest something? Genuinely welcome, not an imposition -- real usage is how an early-stage project like this gets better.

- **Bugs and feature requests:** [GitHub Issues](https://github.com/NetScr1be/PMD-Tools/issues)
- **Questions and general discussion:** [GitHub Discussions](https://github.com/NetScr1be/PMD-Tools/discussions)
- **Reference material:** [Wiki](https://github.com/NetScr1be/PMD-Tools/wiki)

## Obsidian Plugin Usage

1. Enable **Portable Markdown** in Obsidian under **Settings -> Community plugins**.
2. Create notes using **Create new PMD note** (`create-new-pmd-note`) from the Command Palette, or right-click the File Explorer background to select **New PMD note**.
3. Switch between **Author**, **Basic Preview**, and **Raw Container** with the buttons at the top of the note.

## PWA Editor Usage

No Obsidian, no install, no account -- open a `.pmd` file straight from the browser.

1. Open the live editor: **[netscr1be.github.io/PMD-Tools](https://netscr1be.github.io/PMD-Tools/)**.
2. Use **Open .pmd** / **Export .pmd** to load and save files from your device.
3. Switch between the same **Author**, **Basic Preview**, and **Raw Container** modes as the Obsidian plugin.

The web editor does everything in the list above too. It opens with a short tour that you can try things out in.

It's a real installable PWA (offline-first once loaded, no server round-trip to read or edit a file) -- source lives in [`pmd-pwa-editor`](https://github.com/NetScr1be/pmd-pwa-editor), vendored here as a git submodule (`packages/pwa-editor`).
