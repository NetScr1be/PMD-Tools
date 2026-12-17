# PMD-Tools Post Base Material (v2)

Updated: December 15, 2026

**Status: DRAFT. Do not post until the checklist below is done.** The copy describes how things should work after the fixes, not how they work tonight.

## Before Posting

- [ ] Issue #16 fixed (`for` attribute on row formulas, marking an existing layout as stale)
- [ ] `bad-field`, `bad-form` and `bad-table` checks handled
- [ ] The spec's `invoice.pmd` opens, survives an edit and save undamaged, and passes `pmd check`
- [ ] Spec sample comparison re-run, with results recorded here: valid __/5, invalid __/23 (confirm the totals)
- [ ] Release build tested in the live Obsidian vault
- [ ] Plugin and PWA releases published
- [ ] Every `[placeholder]` below filled in
- [ ] Every `CONFIRM` note below resolved and deleted

## Wording Rules

| Use | Avoid | Why |
| :--- | :--- | :--- |
| "an early, partial implementation" | "the first" or "the second implementation" | Accurate, and nobody can knock it down |
| "PMD-Tools Editor", "PMD-Tools plugin" | "The PMD Editor" | Sounds like the official tool |
| "edit, check formulas, fill in forms" | "round-trips cleanly" | Not shown yet |
| "doesn't reproduce the fixed page layout" | "see how the layout behaves" | No layout parity |

Credit Gianluca Esposito and the portable-markdown project for the format. PMD-Tools is a separate, third-party project.

---

## Post 1: Obsidian Plugin (lead with this one)

If your Markdown lives in Obsidian, you can now work with Portable Markdown (`.pmd`) files there too.

PMD is a new draft format, created by Gianluca Esposito, that keeps a whole document in one plain-text file. That includes tables that check their own math and forms you can fill in. The PMD-Tools plugin lets you edit those files, check the formulas and fill in the forms without leaving your vault.

It's an early, partial implementation of a 0.1 spec that's still changing. It doesn't reproduce PMD's fixed page layout, and some validation rules aren't covered yet. Please try it in a test vault, on copies of your files.

It isn't in Obsidian's plugin directory yet, so you install it through BRAT: [install link]

[AI transparency statement]

Bug reports are welcome, especially `.pmd` files that break it: [issues link]

---

## Post 2: PMD-Tools Editor (PWA)

Want to try Portable Markdown without installing Rust or Obsidian? The PMD-Tools Editor runs in your browser: [PWA link]

PMD is a new draft format, created by Gianluca Esposito, that keeps a whole document in one plain-text file. Open a `.pmd` file in the editor to change the text, check the table formulas and fill in the forms.

It's an early, partial implementation of a 0.1 spec that's still changing. It doesn't reproduce PMD's fixed page layout, and some validation rules aren't covered yet. Please work on copies of your files.

[AI transparency statement]

Bug reports are welcome, especially `.pmd` files that break it: [issues link]

> CONFIRM: does the PWA do formula checking and form filling the same way the plugin does? The release notes so far only name plugin files for the form work.
>
> CONFIRM: do files stay on the user's device? If so, say so in the first paragraph. It's a strong point.

---

## Short Versions

**Plugin**

> You can now edit Portable Markdown (.pmd) files in Obsidian, check their table formulas and fill in their forms. It's an early, partial implementation, so use a test vault. [link]

**PWA**

> Try Portable Markdown (.pmd) in your browser, with no Rust and no install. It's an early, partial implementation, so use copies of your files. [link]

The short versions have no room for the AI transparency statement. Put it in the first reply and on the linked page.

---

## By Channel

- **LinkedIn:** Use the full post. Open with the problem: documents you can edit as plain text but still hand to someone else.
- **X / Bluesky / Threads:** Use a short version, then one reply per detail (formulas, forms, limits).
- **Reddit / Discord / forums:** Use the full post, and add what works, what doesn't and the spec sample results. Check each community's self-promotion rules first.
- **Hacker News:** Consider a separate "Show HN" post instead of a comment on the December 11 thread. Expect questions about AI-written code, and answer with the sample results.

---

## Installing the Plugin (through BRAT)

The plugin isn't in Obsidian's community directory yet. BRAT is a community plugin that installs others directly from GitHub.

1. In Obsidian, go to **Settings → Community plugins**, then search for and install **BRAT** (full name: Obsidian42 - BRAT). Enable it.
2. Open BRAT's settings.
3. Click **Add beta plugin**.
4. Enter `NetScr1be/PMD-Tools`.
5. BRAT downloads and installs the latest release.
6. Back in **Community plugins**, enable **Portable Markdown**.

For updating or removing it, see the [BRAT quick guide](https://tfthacker.com/brat-quick-guide).
