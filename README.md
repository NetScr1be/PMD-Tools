# Portable Markdown (PMD-Tools)

**Portable Markdown (`.pmd`)** is a plain-text alternative to PDF for documents that need fixed layout, forms, and review comments. A PDF is a dead end -- once you have one, you can't really edit it; you go back to whatever made it and export a brand new one from scratch.

PMD skips that. You open the same file, make a change, save it, and everything you didn't touch comes back exactly as it was -- no silent reformatting, nothing dropped. That's a lossless (no automatic reformatting), round-trip (no dead end) tool, authored and previewed across desktop and mobile.

This repo holds the format tools and the **Portable Markdown** Obsidian plugin.

> **Early-stage project.** Both the [Portable Markdown spec](https://github.com/portable-markdown/spec) and this plugin's code are under active, frequent development. Please update to the latest plugin version before filing an issue -- it may already be fixed.

## Feedback & Issues

Found a bug, have a question, or want to suggest something? Genuinely welcome, not an imposition -- real usage is how an early-stage project like this gets better.

- **Bugs and feature requests:** [GitHub Issues](https://github.com/NetScr1be/PMD-Tools/issues)
- **Questions and general discussion:** [GitHub Discussions](https://github.com/NetScr1be/PMD-Tools/discussions)
- **Reference material:** [Wiki](https://github.com/NetScr1be/PMD-Tools/wiki)

## Obsidian Plugin Usage

1. Enable **Portable Markdown** in Obsidian under **Settings -> Community plugins**.
2. Create notes using **Create new PMD note** (`create-new-pmd-note`) from the Command Palette, or right-click the File Explorer background to select **New PMD note**.
3. Switch between **Author**, **Basic Preview**, and **Raw Container** modes inside `PmdView`.
