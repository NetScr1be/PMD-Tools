import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTableFormulas, parseDocument, parseTableDirective, renderPmdBodyToHtml } from '../src/index.js';

/**
 * `docs/pmd-spec/samples/invalid/` has 24 deliberately malformed `.pmd`
 * fixtures (raw-html.pmd/duplicate-definition.pmd/unused-definition.pmd
 * added, bad-indent.pmd/bad-list-marker.pmd retired, by advancing the
 * submodule pin to c1f6f0d -- PMD-Tools#16). Five are already exercised
 * by `parser.test.ts` (missing-end, section-order, unsupported-version,
 * bad-meta, bad-base64) at the document-parsing level. This file is the
 * rest -- found entirely unreferenced by any test (night-manager-style
 * finding, PMD-Tools#20).
 *
 * Every assertion below is against the REAL file's actual, verified
 * output (confirmed by running it, not inferred from the filename) --
 * several of these filenames promise a rejection the engine doesn't
 * actually produce yet. Those are marked KNOWN GAP and pin today's real
 * (incomplete) behavior as a regression marker, not a fabricated pass.
 */

const INVALID_DIR = path.resolve('docs/pmd-spec/samples/invalid');

function readBody(fileName: string): string {
  const bytes = fs.readFileSync(path.join(INVALID_DIR, fileName));
  const result = parseDocument(bytes);
  if (!result.ok) throw new Error(`${fileName} failed to parse: ${result.error.code}`);
  const body = result.value.sections.find((s) => s.kind === 'body');
  if (!body) throw new Error(`${fileName} has no body section`);
  return body.parsedData as string;
}

function extractTableInnerLines(bodyText: string): string[] {
  const lines = bodyText.split('\n');
  const start = lines.findIndex((l) => l.trim().startsWith(':::') && l.includes('table'));
  const end = lines.findIndex((l, i) => i > start && l.trim() === ':::');
  return lines.slice(start + 1, end);
}

describe('invalid samples: table/formula errors (real file content, not inline duplicates)', () => {
  it('rejects bad-cell.pmd with bad-cell (malformed number cell)', () => {
    const parsed = parseTableDirective(extractTableInnerLines(readBody('bad-cell.pmd')));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-cell')).toBe(true);
  });

  it('rejects bad-column.pmd with bad-column (decimals out of 0-9 range)', () => {
    const parsed = parseTableDirective(extractTableInnerLines(readBody('bad-column.pmd')));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-column')).toBe(true);
  });

  it('rejects bad-formula.pmd with bad-formula (formula names a column the table lacks)', () => {
    const parsed = parseTableDirective(extractTableInnerLines(readBody('bad-formula.pmd')));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const errors = checkTableFormulas(parsed.value);
    expect(errors.some((e) => e.code === 'bad-formula')).toBe(true);
  });

  it('rejects wrong-value.pmd with wrong-value (stated total does not match its formula)', () => {
    const parsed = parseTableDirective(extractTableInnerLines(readBody('wrong-value.pmd')));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const errors = checkTableFormulas(parsed.value);
    expect(errors.some((e) => e.code === 'wrong-value')).toBe(true);
  });

  it('#17 FIXED: bad-table.pmd (mismatched plain-pipe-table cell count) now renders a real bad-table error', () => {
    const html = renderPmdBodyToHtml(readBody('bad-table.pmd'), new Map());
    expect(html).not.toContain('<table>');
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('bad-table');
    expect(html).toContain('Row has 1 cell(s), but the delimiter row has 2');
  });
});

describe('invalid samples: rendering gaps not yet validated (real file content)', () => {
  // All five below were KNOWN GAP (PMD-Tools#24, SPEC.md §4) until this pass.
  // bad-comment.pmd is not among them -- see the opaque-by-design describe
  // block further down for why that one isn't a gap this code can close.

  it('#24 FIXED: bad-attribute.pmd (invalid BCP-47 lang tag) renders without the tag and flags bad-attribute', () => {
    const html = renderPmdBodyToHtml(readBody('bad-attribute.pmd'), new Map());
    expect(html).toContain('<span>liberté, égalité, fraternité</span>');
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('bad-attribute');
  });

  it('#24 FIXED: bad-directive.pmd (:page[] literal text) still shows the page badge but flags bad-directive', () => {
    const html = renderPmdBodyToHtml(readBody('bad-directive.pmd'), new Map());
    expect(html).toContain('pmd-page-badge');
    expect(html).not.toContain('>12<');
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('bad-directive');
  });

  it('#24 FIXED: bad-field.pmd (two :field{} directives, same name) still renders both inputs but flags bad-field', () => {
    const html = renderPmdBodyToHtml(readBody('bad-field.pmd'), new Map());
    const matches = html.match(/data-pmd-field-name="name"/g);
    expect(matches).toHaveLength(2);
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('bad-field');
  });

  it('#24 FIXED: bad-form.pmd (%PMD:form key with no matching body :field{}) is parsed as before but flags bad-form at render', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'bad-form.pmd'));
    const result = parseDocument(bytes);
    if (!result.ok) throw new Error('bad-form.pmd failed to parse');
    const form = result.value.sections.find((s) => s.kind === 'form');
    expect(form?.isOpaqueAlpha).toBe(false);
    expect(form?.parsedData).toMatchObject({ newsletter: 'yes' });
    const formAnswers = new Map(Object.entries(form!.parsedData as Record<string, string>));
    const html = renderPmdBodyToHtml(readBody('bad-form.pmd'), new Map(), formAnswers);
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('bad-form');
  });

  it('#24 FIXED: duplicate-id.pmd (two headings, same {#id}) still renders both ids but flags duplicate-id', () => {
    const html = renderPmdBodyToHtml(readBody('duplicate-id.pmd'), new Map());
    const matches = html.match(/id="same"/g);
    expect(matches).toHaveLength(2);
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('duplicate-id');
  });
});

describe('invalid samples: already handled gracefully (real, verified positive behavior)', () => {
  it('unknown-asset.pmd renders a real missing-asset placeholder, not a crash or silent drop', () => {
    const html = renderPmdBodyToHtml(readBody('unknown-asset.pmd'), new Map());
    expect(html).toContain('pmd-missing-asset');
    expect(html).toContain('missing asset: chart');
  });

  it('FIXED (upstream 403fb94): unclosed-fence.pmd still renders -- its content implicitly extends to the body boundary, not left dangling or crashing -- but the document is now flagged not valid (unclosed-fence), which it wasn\'t before', () => {
    const html = renderPmdBodyToHtml(readBody('unclosed-fence.pmd'), new Map());
    expect(html).toContain('<pre><code');
    expect(html).toContain('echo never closed');
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('unclosed-fence');
  });

  it('FIXED (upstream 6c9d3d0): raw-html.pmd renders its HTML as the literal text it is, and flags the document not valid (raw-html)', () => {
    const html = renderPmdBodyToHtml(readBody('raw-html.pmd'), new Map());
    expect(html).toContain('&lt;sub&gt;2&lt;/sub&gt;');
    expect(html).not.toContain('<sub>');
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('raw-html');
  });

  it('FIXED (upstream c1f6f0d): duplicate-definition.pmd keeps the first definition of a name and flags the document not valid (duplicate-definition)', () => {
    const html = renderPmdBodyToHtml(readBody('duplicate-definition.pmd'), new Map());
    expect(html).toContain('href="https://example.org/spec"');
    expect(html).not.toContain('https://example.org/other');
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('duplicate-definition');
  });

  it('FIXED (upstream c1f6f0d): unused-definition.pmd still renders the link that IS named, and flags the document not valid (unused-definition) for the one that holds a target nothing names', () => {
    const html = renderPmdBodyToHtml(readBody('unused-definition.pmd'), new Map());
    expect(html).toContain('href="https://example.org/spec"');
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('unused-definition');
  });

  // bad-indent.pmd and bad-list-marker.pmd's own "NO LONGER A GAP" tests
  // were retired from here, not just left broken: advancing the
  // docs/pmd-spec pin to c1f6f0d (to pick up raw-html.pmd/duplicate-
  // definition.pmd/unused-definition.pmd above) removed both fixture
  // files upstream, since the rule change that obsoleted them is now far
  // enough in the past that upstream itself dropped the samples. The
  // real behavior they pinned is still covered, fixture-free, in
  // markdown.test.ts ("a 4-space nested list item genuinely nests now,
  // and an asterisk-bulleted item is a real list").
});

describe('invalid samples: opaque-by-design, unaffected by rendering at all', () => {
  it('bad-layout.pmd stays opaque -- %PMD:layout is never validated or rendered in Alpha', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'bad-layout.pmd'));
    const result = parseDocument(bytes);
    if (!result.ok) throw new Error('bad-layout.pmd failed to parse');
    const layout = result.value.sections.find((s) => s.kind === 'layout');
    expect(layout?.isOpaqueAlpha).toBe(true);
  });

  // PMD-Tools#24 listed bad-comment.pmd as a known gap too, but %PMD:comments
  // is in OPAQUE_ALPHA_KINDS (parser/parse.ts) alongside layout and
  // signature -- genuinely unparsed in Alpha, same category as bad-layout.pmd
  // above, not a partial implementation gap like the five FIXED above it.
  // Validating a comment's `quote` against its anchored block would mean
  // parsing a section the design deliberately leaves opaque.
  it('bad-comment.pmd stays opaque -- %PMD:comments is never validated or rendered in Alpha, same as layout', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'bad-comment.pmd'));
    const result = parseDocument(bytes);
    if (!result.ok) throw new Error('bad-comment.pmd failed to parse');
    const comments = result.value.sections.find((s) => s.kind === 'comments');
    expect(comments?.isOpaqueAlpha).toBe(true);
    const body = result.value.sections.find((s) => s.kind === 'body');
    const html = renderPmdBodyToHtml(body!.parsedData as string, new Map());
    expect(html).toContain('Revenue grew in every region.');
  });
});
