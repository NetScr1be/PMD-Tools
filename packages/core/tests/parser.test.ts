import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/index.js';

const SAMPLES_DIR = path.resolve('docs/pmd-spec/samples');
const INVALID_DIR = path.join(SAMPLES_DIR, 'invalid');

describe('@pmd-tools/core parseDocument()', () => {
  it.each(['minimal.pmd', 'article.pmd', 'form.pmd', 'invoice.pmd', 'report.pmd'])(
    'parses valid upstream sample %s cleanly',
    (sampleName) => {
      const bytes = fs.readFileSync(path.join(SAMPLES_DIR, sampleName));
      const result = parseDocument(bytes);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.formatVersion).toBe('0.1');
        expect(result.value.sections.some((s) => s.kind === 'meta')).toBe(true);
        expect(result.value.sections.some((s) => s.kind === 'body')).toBe(true);
      }
    },
  );

  it('rejects missing-end.pmd with MISSING_END_MARKER', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'missing-end.pmd'));
    const result = parseDocument(bytes);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('MISSING_END_MARKER');
    }
  });

  it('rejects section-order.pmd with MALFORMED_SECTION_HEADER / MISSING_REQUIRED_SECTION', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'section-order.pmd'));
    const result = parseDocument(bytes);
    expect(result.ok).toBe(false);
  });

  it('rejects unsupported-version.pmd with UNSUPPORTED_VERSION', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'unsupported-version.pmd'));
    const result = parseDocument(bytes);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('UNSUPPORTED_VERSION');
    }
  });

  it('rejects bad-meta.pmd with BAD_META', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'bad-meta.pmd'));
    const result = parseDocument(bytes);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('BAD_META');
    }
  });

  it('rejects bad-base64.pmd with BAD_BASE64', () => {
    const bytes = fs.readFileSync(path.join(INVALID_DIR, 'bad-base64.pmd'));
    const result = parseDocument(bytes);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('BAD_BASE64');
    }
  });

  it('rejects UTF-8 BOM, CR characters, and trailing content after %PMD:end', () => {
    const withBom = '\uFEFF%PMD-0.1\n%PMD:meta\ntitle: A\n%PMD:body\nhi\n%PMD:end\n';
    const bomRes = parseDocument(withBom);
    expect(bomRes.ok).toBe(false);
    if (!bomRes.ok) expect(bomRes.error.code).toBe('BOM_DETECTED');

    const withCr = '%PMD-0.1\r\n%PMD:meta\r\ntitle: A\r\n%PMD:body\r\nhi\r\n%PMD:end\r\n';
    const crRes = parseDocument(withCr);
    expect(crRes.ok).toBe(false);
    if (!crRes.ok) expect(crRes.error.code).toBe('CARRIAGE_RETURN_DETECTED');

    const afterEnd = '%PMD-0.1\n%PMD:meta\ntitle: A\n%PMD:body\nhi\n%PMD:end\nextra\n';
    const afterRes = parseDocument(afterEnd);
    expect(afterRes.ok).toBe(false);
    if (!afterRes.ok) expect(afterRes.error.code).toBe('CONTENT_AFTER_END');
  });

  it('rejects out-of-order sections after body', () => {
    const badOrder = '%PMD-0.1\n%PMD:meta\ntitle: A\n%PMD:body\nhi\n%PMD:form\na: 1\n%PMD:style\np { color: #000; }\n%PMD:end\n';
    const res = parseDocument(badOrder);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('INVALID_SECTION_ORDER');
    }
  });

  it('preserves escaped \\%PMD: lines inside %PMD:body without breaking boundaries', () => {
    const doc = [
      '%PMD-0.1',
      '%PMD:meta',
      'title: Escaped marker test',
      '%PMD:body',
      '```',
      '\\%PMD:end',
      '```',
      '%PMD:end',
      '',
    ].join('\n');
    const res = parseDocument(doc);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const body = res.value.sections.find((s) => s.kind === 'body');
      expect(body?.parsedData).toContain('\\%PMD:end');
    }
  });
});
