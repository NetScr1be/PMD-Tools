import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decodeBase64Strict,
  extractFontFaceDescriptors,
  parseDocument,
  resolveAssets,
} from '../src/index.js';

const SAMPLES_DIR = path.resolve('docs/pmd-spec/samples');

describe('@pdm-tools/core assets resolver', () => {
  it('resolves utf8 SVG, base64 PNG, and TTF fonts from report.pmd', () => {
    const raw = fs.readFileSync(path.join(SAMPLES_DIR, 'report.pmd'), 'utf8');
    const parsed = parseDocument(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const resolved = resolveAssets(parsed.value);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const svg = resolved.value.get('revenue-chart');
    expect(svg?.encoding).toBe('utf8');
    expect(svg?.mediaType).toBe('image/svg+xml');
    expect(svg?.textContent).toContain('<svg');
    expect(svg?.dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);

    const png = resolved.value.get('logo');
    expect(png?.encoding).toBe('base64');
    expect(png?.mediaType).toBe('image/png');
    expect(png?.bytes.slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));

    const styleSec = parsed.value.sections.find((s) => s.kind === 'style');
    const styleText = typeof styleSec?.parsedData === 'string' ? styleSec.parsedData : '';
    const fonts = extractFontFaceDescriptors(styleText, resolved.value);
    expect(fonts.length).toBeGreaterThanOrEqual(4);
    expect(fonts[0]?.family).toBe('Noto Serif');
  });

  it('rejects malformed base64 payloads', () => {
    expect(decodeBase64Strict('not*base64').ok).toBe(false);
    expect(decodeBase64Strict('abc').ok).toBe(false);
    expect(decodeBase64Strict('ab=d').ok).toBe(false);
  });
});
