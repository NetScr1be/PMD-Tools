import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTableFormulas, parseDocument, parseTableDirective, renderPmdBodyToHtml } from '../src/index.js';

/**
 * `docs/pmd-spec/samples/invalid/` has 22 deliberately malformed `.pmd`
 * fixtures. Five are already exercised by `parser.test.ts`
 * (missing-end, section-order, unsupported-version, bad-meta, bad-base64)
 * at the document-parsing level. This file is the rest -- found entirely
 * unreferenced by any test (night-manager-style finding, PMD-Tools#20).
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
  it('KNOWN GAP: bad-attribute.pmd (invalid BCP-47 lang tag) renders without validating the tag', () => {
    const html = renderPmdBodyToHtml(readBody('bad-attribute.pmd'), new Map());
    expect(html).toContain('<span>liberté, égalité, fraternité</span>');
  });

  it('KNOWN GAP: bad-comment.pmd (quote anchor text not in body) renders without checking the anchor', () => {
    const html = renderPmdBodyToHtml(readBody('bad-comment.pmd'), new Map());
    // %PMD:comments is opaque-alpha regardless -- never reaches this body-only render path.
    expect(html).toContain('Revenue grew in every region.');
  });

  it('KNOWN GAP: bad-directive.pmd (:page[] literal text) is silently discarded, not flagged', () => {
    const html = renderPmdBodyToHtml(readBody('bad-directive.pmd'), new Map());
    expect(html).toContain('pmd-page-badge');
    expect(html).not.toContain('>12<');
  });

  it('KNOWN GAP: bad-field.pmd (two :field{} directives, same name) renders two colliding inputs, no dedup check', () => {
    const html = renderPmdBodyToHtml(readBody('bad-field.pmd'), new Map());
    const matches = html.match(/data-pmd-field-name="name"/g);
    expect(matches).toHaveLength(2);
  });

  it('KNOWN GAP: bad-form.pmd (%PMD:form key with no matching body :field{}) is accepted without cross-validation', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'bad-form.pmd'));
    const result = parseDocument(bytes);
    if (!result.ok) throw new Error('bad-form.pmd failed to parse');
    const form = result.value.sections.find((s) => s.kind === 'form');
    expect(form?.isOpaqueAlpha).toBe(false);
    expect(form?.parsedData).toMatchObject({ newsletter: 'yes' });
  });

  it('KNOWN GAP: duplicate-id.pmd (two headings, same {#id}) both land in output HTML, no collision check', () => {
    const html = renderPmdBodyToHtml(readBody('duplicate-id.pmd'), new Map());
    const matches = html.match(/id="same"/g);
    expect(matches).toHaveLength(2);
  });
});

describe('invalid samples: already handled gracefully (real, verified positive behavior)', () => {
  it('unknown-asset.pmd renders a real missing-asset placeholder, not a crash or silent drop', () => {
    const html = renderPmdBodyToHtml(readBody('unknown-asset.pmd'), new Map());
    expect(html).toContain('pmd-missing-asset');
    expect(html).toContain('missing asset: chart');
  });

  it('unclosed-fence.pmd is implicitly closed at the body boundary, not left dangling or crashing', () => {
    const html = renderPmdBodyToHtml(readBody('unclosed-fence.pmd'), new Map());
    expect(html).toContain('<pre><code');
    expect(html).toContain('echo never closed');
  });

  it("NO LONGER A GAP (upstream rule changed, 4cb967b/fd439f7/690415d/171b34c/403fb94; our own fix verified directly): bad-indent.pmd's 4-space nested list genuinely nests now -- both the sample's own premise and upstream's own fixture were retired, since the rule itself changed, not just our catching up to it", () => {
    const html = renderPmdBodyToHtml(readBody('bad-indent.pmd'), new Map());
    expect(html).toMatch(/<ul><li>.*<ul><li>.*nested with four spaces/s);
  });

  it("NO LONGER A GAP (upstream rule changed, 51dc04d; our own fix verified directly): bad-list-marker.pmd's asterisk bullet is a real list now, same reasoning as bad-indent.pmd above", () => {
    const html = renderPmdBodyToHtml(readBody('bad-list-marker.pmd'), new Map());
    expect(html).toContain('<ul><li>');
    expect(html).toContain('an asterisk bullet');
  });
});

describe('invalid samples: opaque-by-design, unaffected by rendering at all', () => {
  it('bad-layout.pmd stays opaque -- %PMD:layout is never validated or rendered in Alpha', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'bad-layout.pmd'));
    const result = parseDocument(bytes);
    if (!result.ok) throw new Error('bad-layout.pmd failed to parse');
    const layout = result.value.sections.find((s) => s.kind === 'layout');
    expect(layout?.isOpaqueAlpha).toBe(true);
  });
});
