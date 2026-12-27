import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseDocument,
  serializeDocument,
  updateBodySection,
  updateFormSection,
  updateMetaSection,
} from '../src/index.js';

const SAMPLES_DIR = path.resolve('docs/pmd-spec/samples');

describe('Gate G-01 & G-06: Lossless Round-Trip & Unhandled Passthrough', () => {
  it('G-01: round-trips report.pmd (TTF fonts, PNG, SVG, style, comments) byte-for-byte when unedited', async () => {
    const original = fs.readFileSync(path.join(SAMPLES_DIR, 'report.pmd'), 'utf8');
    const parsed = parseDocument(original);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const serialized = await serializeDocument(parsed.value);
    expect(serialized.ok).toBe(true);
    if (serialized.ok) {
      expect(serialized.value).toBe(original);
    }
  });

  it('G-01: mutating %PMD:body on report.pmd leaves style, assets, comments, and markers byte-identical', async () => {
    const original = fs.readFileSync(path.join(SAMPLES_DIR, 'report.pmd'), 'utf8');
    const parsed = parseDocument(original);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const transition = updateBodySection(parsed.value, '# Updated Report\n\nBody changed.\n');
    expect(transition.ok).toBe(true);
    if (!transition.ok) return;

    // Original AST must remain immutable.
    expect(parsed.value.sections.find((s) => s.kind === 'body')?.isDirty).toBe(false);
    expect(transition.value.document.sections.find((s) => s.kind === 'body')?.isDirty).toBe(true);
    expect(transition.value.warnings).toEqual([]);

    const serialized = await serializeDocument(transition.value.document);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    const styleStart = original.indexOf('%PMD:style\n');
    const serializedStyleStart = serialized.value.indexOf('%PMD:style\n');
    expect(serialized.value.slice(serializedStyleStart)).toBe(original.slice(styleStart));
  });

  it('G-06: preserves %PMD:layout, %PMD:form, %PMD:comments, %PMD:signature verbatim and emits STALE_LAYOUT_UNRECOMPUTED', async () => {
    const layoutBlock = [
      '%PMD:layout',
      'version 1',
      'page 595276 841890 1',
      'text 90626 70866 Hello',
      '',
    ].join('\n');
    const formBlock = '%PMD:form\nfull-name: Ada Lovelace\nterms: yes\n';
    const commentsBlock = '%PMD:comments\n::: comment {#c1 at=1 by="Sam" date=2026-10-06}\nNote\n:::\n';
    const signatureBlock = '%PMD:signature xrpl sha256=deadbeef\nsig-payload-line-1\n';

    const fixture = [
      '%PMD-0.1\n',
      '%PMD:meta\ntitle: Full Container\n',
      '%PMD:body\n# Full Container\n\nInitial text.\n',
      '%PMD:style\nbody { color: #111; }\n',
      layoutBlock,
      formBlock,
      commentsBlock,
      signatureBlock,
      '%PMD:end\n',
    ].join('');

    const parsed = parseDocument(fixture);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    for (const kind of ['layout', 'comments', 'signature'] as const) {
      const sec = parsed.value.sections.find((s) => s.kind === kind);
      expect(sec?.isOpaqueAlpha).toBe(true);
      expect(sec?.isDirty).toBe(false);
      expect(sec?.parsedData).toBeNull();
    }

    // form is genuinely parsed now (SPEC.md §2.3 -- corrected 2026-12-15), not opaque.
    const formSection = parsed.value.sections.find((s) => s.kind === 'form');
    expect(formSection?.isOpaqueAlpha).toBe(false);
    expect(formSection?.parsedData).toEqual({ 'full-name': 'Ada Lovelace', terms: 'yes' });

    const bodyTransition = updateBodySection(parsed.value, '# Full Container\n\nEdited body text.\n');
    expect(bodyTransition.ok).toBe(true);
    if (!bodyTransition.ok) return;

    expect(bodyTransition.value.warnings).toContain('STALE_LAYOUT_UNRECOMPUTED');

    const metaTransition = updateMetaSection(bodyTransition.value.document, [
      { key: 'title', value: 'Edited Title' },
    ]);
    expect(metaTransition.ok).toBe(true);
    if (!metaTransition.ok) return;
    expect(metaTransition.value.warnings).toContain('STALE_LAYOUT_UNRECOMPUTED');

    // SPEC.md §2.3 (upstream eb476e8): a file with a layout section is the
    // exception to "filling in a form changes the form section and nothing
    // else" -- the layout section repeats the answers as the pages show
    // them, so it is stale too.
    const formTransition = updateFormSection(metaTransition.value.document, { 'full-name': 'Grace Hopper', terms: 'yes' });
    expect(formTransition.ok).toBe(true);
    if (!formTransition.ok) return;
    expect(formTransition.value.warnings).toContain('STALE_LAYOUT_UNRECOMPUTED');

    const serialized = await serializeDocument(metaTransition.value.document);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    expect(serialized.value).toContain(layoutBlock);
    expect(serialized.value).toContain(formBlock);
    expect(serialized.value).toContain(commentsBlock);
    expect(serialized.value).toContain(signatureBlock);
    expect(serialized.value.endsWith('%PMD:end\n')).toBe(true);
  });

  it('updateFormSection writes through form edits without touching body/style/assets (SPEC.md §2.3)', async () => {
    const fixture = [
      '%PMD-0.1\n',
      '%PMD:meta\ntitle: Form Write-Through Test\n',
      '%PMD:body\nReviewer: :field{name=reviewer}\n',
      '%PMD:form\nreviewer: Ada\n',
      '%PMD:end\n',
    ].join('');

    const parsed = parseDocument(fixture);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const bodySection = parsed.value.sections.find((s) => s.kind === 'body');
    const formTransition = updateFormSection(parsed.value, { reviewer: 'Grace Hopper' });
    expect(formTransition.ok).toBe(true);
    if (!formTransition.ok) return;

    const nextBodySection = formTransition.value.document.sections.find((s) => s.kind === 'body');
    expect(nextBodySection?.rawSlice).toBe(bodySection?.rawSlice); // body untouched, per spec
    expect(nextBodySection?.isDirty).toBe(false);

    const nextFormSection = formTransition.value.document.sections.find((s) => s.kind === 'form');
    expect(nextFormSection?.parsedData).toEqual({ reviewer: 'Grace Hopper' });
    expect(nextFormSection?.isDirty).toBe(true);

    // No %PMD:layout section in this fixture -- no staleness to report.
    expect(formTransition.value.warnings).toEqual([]);

    const serialized = await serializeDocument(formTransition.value.document);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(serialized.value).toContain('%PMD:form\nreviewer: Grace Hopper\n');
    expect(serialized.value).toContain(':field{name=reviewer}'); // body text verbatim
  });

  it('clearing a field removes its entry instead of erroring (SPEC.md §2.3: "A field with no entry is empty", real bug: an empty value was rejected as BAD_FORM)', async () => {
    const fixture = [
      '%PMD-0.1\n',
      '%PMD:meta\ntitle: Clear Field Test\n',
      '%PMD:body\nReviewer: :field{name=reviewer}\nNotes: :field{name=notes}\n',
      '%PMD:form\nreviewer: Ada\nnotes: Looks good\n',
      '%PMD:end\n',
    ].join('');

    const parsed = parseDocument(fixture);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const cleared = updateFormSection(parsed.value, { reviewer: 'Ada', notes: '' });
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;

    const formSection = cleared.value.document.sections.find((s) => s.kind === 'form');
    expect(formSection?.parsedData).toEqual({ reviewer: 'Ada' });

    const serialized = await serializeDocument(cleared.value.document);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(serialized.value).toContain('%PMD:form\nreviewer: Ada\n');
    expect(serialized.value).not.toContain('notes:');

    // Clearing every field leaves no entries at all -- still a valid, empty %PMD:form section.
    const clearedAll = updateFormSection(parsed.value, { reviewer: '', notes: '' });
    expect(clearedAll.ok).toBe(true);
    if (!clearedAll.ok) return;
    const allFormSection = clearedAll.value.document.sections.find((s) => s.kind === 'form');
    expect(allFormSection?.parsedData).toEqual({});

    const serializedAll = await serializeDocument(clearedAll.value.document);
    expect(serializedAll.ok).toBe(true);
    if (!serializedAll.ok) return;
    expect(serializedAll.value).toContain('%PMD:form\n');

    // Must still round-trip through the parser cleanly (no leftover blank/invalid line).
    const reparsed = parseDocument(serializedAll.value);
    expect(reparsed.ok).toBe(true);
  });

  it('updateFormSection inserts a new %PMD:form section when none exists yet (real regression: a document with :field directives but no form section yet silently wrote nothing)', async () => {
    const fixture = [
      '%PMD-0.1\n',
      '%PMD:meta\ntitle: No Form Section Yet\n',
      '%PMD:body\nReviewer: :field{name=reviewer}\n',
      '%PMD:comments\n::: comment {#c1 by="Sam"}\nHi\n:::\n',
      '%PMD:end\n',
    ].join('');

    const parsed = parseDocument(fixture);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.sections.some((s) => s.kind === 'form')).toBe(false);

    const formTransition = updateFormSection(parsed.value, { reviewer: 'Ada Lovelace' });
    expect(formTransition.ok).toBe(true);
    if (!formTransition.ok) return;

    const kinds = formTransition.value.document.sections.map((s) => s.kind);
    // Inserted in canonical container order (SPEC.md section 2): after body/style/asset/layout, before comments/signature.
    expect(kinds).toEqual(['meta', 'body', 'form', 'comments']);

    const newFormSection = formTransition.value.document.sections.find((s) => s.kind === 'form');
    expect(newFormSection?.parsedData).toEqual({ reviewer: 'Ada Lovelace' });
    expect(newFormSection?.isDirty).toBe(true);

    const serialized = await serializeDocument(formTransition.value.document);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(serialized.value).toContain('%PMD:form\nreviewer: Ada Lovelace\n');
    expect(serialized.value.indexOf('%PMD:form')).toBeLessThan(serialized.value.indexOf('%PMD:comments'));
  });

  it('rejects unescaped %PMD: lines when updating body', () => {
    const parsed = parseDocument('%PMD-0.1\n%PMD:meta\ntitle: T\n%PMD:body\nhi\n%PMD:end\n');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const bad = updateBodySection(parsed.value, 'line 1\n%PMD:end\n');
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe('UNESCAPED_MARKER_IN_CONTENT');
    }
  });

  it('REQ-CORE-05: a malformed %PMD:form section falls back to opaque/preserved instead of failing the whole document (real regression -- the first tour document predated real form parsing and had JSON there)', () => {
    const raw = '%PMD-0.1\n%PMD:meta\ntitle: T\n%PMD:body\nText\n%PMD:form\n{"schemaVersion":"0.1","fields":[]}\n%PMD:end\n';
    const parsed = parseDocument(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const formSection = parsed.value.sections.find((s) => s.kind === 'form');
    expect(formSection?.isOpaqueAlpha).toBe(true);
    expect(formSection?.parsedData).toBeNull();
    expect(formSection?.rawSlice).toContain('schemaVersion');
  });
});
