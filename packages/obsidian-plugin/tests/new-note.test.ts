import { describe, expect, it } from 'vitest';
import { parseDocument, type EmbeddableFontSet } from '@pmd-tools/core';
import { buildInitialPmdContent } from '../src/newNote.js';
import { readSettings } from '../src/settings.js';

const FONTS: EmbeddableFontSet = {
  faces: [{ assetId: 'serif-regular', family: 'Noto Serif', weight: 400, style: 'normal', base64: 'AAEAAA==' }],
  bodyFamily: 'Noto Serif',
  codeFamily: 'Noto Sans Mono',
  notice: 'Test notice',
};

describe('new PMD note', () => {
  it('has fonts when a font set is given and none otherwise', async () => {
    for (const [fonts, kinds] of [
      [FONTS, ['meta', 'body', 'style', 'asset']],
      [null, ['meta', 'body']],
    ] as const) {
      const content = await buildInitialPmdContent('Untitled PMD Note', fonts);
      if (!content.ok) throw new Error(content.error.message);
      const parsed = parseDocument(content.value);
      expect(parsed.ok && parsed.value.sections.map((s) => s.kind)).toEqual(kinds);
    }
  });
});

describe('settings', () => {
  it('embeds fonts unless the user has turned it off', () => {
    expect(readSettings(null).embedFontsInNewNotes).toBe(true);
    expect(readSettings({}).embedFontsInNewNotes).toBe(true);
    expect(readSettings({ embedFontsInNewNotes: 'no' }).embedFontsInNewNotes).toBe(true);
    expect(readSettings({ embedFontsInNewNotes: false }).embedFontsInNewNotes).toBe(false);
  });
});
