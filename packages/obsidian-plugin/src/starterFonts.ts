/**
 * @module @pmd-tools/obsidian-plugin/starterFonts
 *
 * The fonts embedded in new notes, bundled into `main.js` at build time.
 * Source, coverage and licence: `packages/core/fonts/README.md`.
 */

import type { EmbeddableFontSet } from '../../core/src/index.js';
import monoRegular from '../../core/fonts/NotoSansMono-Regular.ttf';
import serifBold from '../../core/fonts/NotoSerif-Bold.ttf';
import serifItalic from '../../core/fonts/NotoSerif-Italic.ttf';
import serifRegular from '../../core/fonts/NotoSerif-Regular.ttf';

export const STARTER_FONTS: EmbeddableFontSet = {
  faces: [
    { assetId: 'serif-regular', family: 'Noto Serif', weight: 400, style: 'normal', base64: serifRegular },
    { assetId: 'serif-italic', family: 'Noto Serif', weight: 400, style: 'italic', base64: serifItalic },
    { assetId: 'serif-bold', family: 'Noto Serif', weight: 700, style: 'normal', base64: serifBold },
    { assetId: 'mono-regular', family: 'Noto Sans Mono', weight: 400, style: 'normal', base64: monoRegular },
  ],
  bodyFamily: 'Noto Serif',
  codeFamily: 'Noto Sans Mono',
  notice: [
    'Fonts: Noto Serif and Noto Sans Mono, subsets for Latin text.',
    '   Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic).',
    '   Licensed under the SIL Open Font License, Version 1.1: https://openfontlicense.org',
  ].join('\n'),
};
