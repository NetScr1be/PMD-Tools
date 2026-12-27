import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildShadowPreviewContent,
  embedFonts,
  extractFontFaceDescriptors,
  parseDocument,
  preparePreviewStylesheet,
  serializeDocument,
  type EmbeddableFontSet,
  type PmdDocument,
} from '../src/index.js';

const FONT_DIR = path.resolve(import.meta.dirname, '../fonts');
const SAMPLES_DIR = path.resolve(import.meta.dirname, '../../../samples');
const font = (name: string) => fs.readFileSync(path.join(FONT_DIR, name)).toString('base64');

const FONTS: EmbeddableFontSet = {
  faces: [
    { assetId: 'serif-regular', family: 'Noto Serif', weight: 400, style: 'normal', base64: font('NotoSerif-Regular.ttf') },
    { assetId: 'serif-bold', family: 'Noto Serif', weight: 700, style: 'normal', base64: font('NotoSerif-Bold.ttf') },
    { assetId: 'mono-regular', family: 'Noto Sans Mono', weight: 400, style: 'normal', base64: font('NotoSansMono-Regular.ttf') },
  ],
  bodyFamily: 'Noto Serif',
  codeFamily: 'Noto Sans Mono',
  notice: 'Test notice',
};

function parse(text: string): PmdDocument {
  const parsed = parseDocument(text);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

async function embed(text: string): Promise<string> {
  const embedded = embedFonts(parse(text), FONTS);
  if (!embedded.ok) throw new Error(embedded.error.message);
  const out = await serializeDocument(embedded.value.document);
  if (!out.ok) throw new Error(out.error.message);
  return out.value;
}

const PLAIN = '%PMD-0.1\n%PMD:meta\ntitle: T\n%PMD:body\n# T\n\nText.\n%PMD:end\n';

describe('embedFonts', () => {
  it('adds faces a renderer can load, and changes nothing else', async () => {
    const out = await embed(PLAIN);
    const doc = parse(out);
    const { styleCss, assets } = buildShadowPreviewContent(doc, []);
    const faces = extractFontFaceDescriptors(styleCss, assets);
    expect(faces.map((f) => [f.family, f.weight])).toEqual([
      ['Noto Serif', '400'],
      ['Noto Serif', '700'],
      ['Noto Sans Mono', '400'],
    ]);
    expect(assets.get('serif-regular')?.bytes).toEqual(
      new Uint8Array(fs.readFileSync(path.join(FONT_DIR, 'NotoSerif-Regular.ttf'))),
    );

    const start = out.indexOf('%PMD:style\n');
    const end = out.indexOf('%PMD:end\n');
    expect(out.slice(0, start) + out.slice(end)).toBe(PLAIN);
  });

  it('is stable: a second pass and a parse/serialize cycle change no bytes', async () => {
    const once = await embed(PLAIN);
    expect(await embed(once)).toBe(once);
  });

  it.each(['article.pmd', 'form.pmd', 'invoice.pmd', 'report.pmd'])(
    'leaves %s, which has its own fonts, unchanged',
    async (name) => {
      const text = fs.readFileSync(path.join(SAMPLES_DIR, name), 'utf8');
      expect(await embed(text)).toBe(text);
    },
  );

  it('keeps existing style, assets and later sections, and avoids a taken asset id', async () => {
    const out = await embed(
      '%PMD-0.1\n%PMD:meta\ntitle: T\n%PMD:body\nText.\n%PMD:style\nh1 { color: #123456; }\n' +
        '%PMD:asset serif-regular image/svg+xml utf8\n<svg/>\n%PMD:layout\nx\n%PMD:form\na: b\n%PMD:end\n',
    );
    const doc = parse(out);
    expect(doc.sections.map((s) => s.assetHeader?.id ?? s.kind)).toEqual([
      'meta', 'body', 'style', 'serif-regular', 'serif-regular-2', 'serif-bold', 'mono-regular', 'layout', 'form',
    ]);
    expect(out).toContain('src: url(asset:serif-regular-2)');
    expect(out).toContain('\nh1 { color: #123456; }\n%PMD:asset serif-regular image/svg+xml utf8\n<svg/>\n');
    expect(out).toContain('\n%PMD:layout\nx\n%PMD:form\na: b\n%PMD:end\n');
  });

  it('reports a precomputed layout as stale, and rejects bad font data', () => {
    const withLayout = embedFonts(parse(PLAIN.replace('%PMD:end', '%PMD:layout\nx\n%PMD:end')), FONTS);
    expect(withLayout.ok && withLayout.value.warnings).toEqual(['STALE_LAYOUT_UNRECOMPUTED']);

    for (const base64 of ['', 'not base64']) {
      const bad = embedFonts(parse(PLAIN), { ...FONTS, faces: [{ ...FONTS.faces[0]!, base64 }] });
      expect(!bad.ok && bad.error.code).toBe('BAD_BASE64');
    }
  });
});

describe('preview of document fonts', () => {
  it('applies body rules to the preview body, and only as a type selector', () => {
    const css = preparePreviewStylesheet(
      'body { font-family: "Body"; }\nh1, body > p { color: red; }\n.body, #body, tbody { color: blue; }',
    );
    expect(css).toBe(
      '.pmd-preview-body { font-family: "Body"; }\nh1, .pmd-preview-body > p { color: red; }\n.body, #body, tbody { color: blue; }',
    );
  });

  it('keeps the stylesheet inside the root element, where an HTML parser leaves it', () => {
    expect(buildShadowPreviewContent(parse(PLAIN), []).html).toMatch(/^<div class="pmd-preview-root"><style>/);
  });
});
