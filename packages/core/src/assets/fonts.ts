/**
 * @module @pmd-tools/core/assets/fonts
 *
 * Embeds fonts into a `.pmd` document: one base64 `%PMD:asset` per face plus the
 * matching `@font-face` and `font-family` rules in `%PMD:style`. PMD layout uses
 * only fonts carried by the file itself (`LAYOUT.md` section 3.5).
 */

import {
  PMD_SECTION_ORDER,
  Result,
  type PmdAssetHeader,
  type PmdDocument,
  type PmdParseError,
  type PmdSection,
  type PmdTransitionResult,
} from '../ast/types.js';
import { decodeBase64Strict } from './resolver.js';

/**
 * One font face to embed. The host supplies the bytes, so `core` carries no font data itself.
 *
 * @Invariants `assetId` follows the `%PMD:asset` id rules; `base64` is standard padded Base64 of a static TTF.
 */
export interface EmbeddableFontFace {
  readonly assetId: string;
  readonly family: string;
  readonly weight: 400 | 700;
  readonly style: 'normal' | 'italic';
  readonly base64: string;
}

/**
 * Fonts to embed and the families to apply.
 *
 * @Invariants `notice` is written as a CSS comment, so it must not contain a comment terminator.
 */
export interface EmbeddableFontSet {
  readonly faces: readonly EmbeddableFontFace[];
  readonly bodyFamily: string;
  readonly codeFamily: string;
  /** Copyright and licence text to travel with the fonts. */
  readonly notice: string;
}

const BASE64_LINE_LENGTH = 76;

function documentHasFonts(document: PmdDocument): boolean {
  return document.sections.some(
    (section) =>
      (section.kind === 'asset' && section.assetHeader?.mediaType.toLowerCase().startsWith('font/')) ||
      (section.kind === 'style' && /@font-face\b/i.test(section.rawSlice)),
  );
}

function uniqueAssetId(preferred: string, taken: Set<string>): string {
  let id = preferred;
  for (let n = 2; taken.has(id); n += 1) {
    id = `${preferred}-${n}`;
  }
  taken.add(id);
  return id;
}

function wrapBase64(base64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += BASE64_LINE_LENGTH) {
    lines.push(base64.slice(i, i + BASE64_LINE_LENGTH));
  }
  return lines.join('\n');
}

/**
 * Adds a font set to a document that has no fonts of its own.
 *
 * @Purpose Makes a note self-contained, so its text looks the same everywhere and can be laid out for PDF export.
 * @Invariants A document that already has a font asset or an `@font-face` rule is returned as is. Otherwise only
 * `%PMD:style` and the new assets change; existing style text is kept verbatim after the new rules, so it wins.
 * @Parameters `document` Source immutable `PmdDocument`; `fonts` Faces, families and licence notice to embed.
 * @FailureModes Returns `Result.Err` with `BAD_BASE64` if a face's data is empty or not valid Base64.
 */
export function embedFonts(
  document: PmdDocument,
  fonts: EmbeddableFontSet,
): Result<PmdTransitionResult, PmdParseError> {
  if (documentHasFonts(document)) {
    return Result.Ok({ document, warnings: [] });
  }

  const takenIds = new Set<string>();
  for (const section of document.sections) {
    if (section.assetHeader) {
      takenIds.add(section.assetHeader.id);
    }
  }

  const faceRules: string[] = [];
  const fontSections: PmdSection[] = [];
  for (const face of fonts.faces) {
    const decoded = decodeBase64Strict(face.base64);
    if (!decoded.ok) {
      return decoded;
    }
    if (decoded.value.length === 0) {
      return Result.Err({ code: 'BAD_BASE64', message: `Font "${face.assetId}" has no data.` });
    }

    const id = uniqueAssetId(face.assetId, takenIds);
    const assetHeader: PmdAssetHeader = { id, mediaType: 'font/ttf', encoding: 'base64' };
    const qualifier = `${id} font/ttf base64`;
    faceRules.push(
      `@font-face { font-family: "${face.family}"; src: url(asset:${id}); font-weight: ${face.weight}; font-style: ${face.style}; }`,
    );
    const payload = `${wrapBase64(face.base64)}\n`;
    fontSections.push({
      kind: 'asset',
      qualifier,
      rawSlice: `%PMD:asset ${qualifier}\n${payload}`,
      parsedData: payload,
      assetHeader,
      isDirty: true,
      isOpaqueAlpha: false,
    });
  }

  const existingStyle = document.sections.find((section) => section.kind === 'style');
  const existingCss = existingStyle ? existingStyle.rawSlice.slice('%PMD:style\n'.length) : '';
  const css = [
    `/* ${fonts.notice} */`,
    ...faceRules,
    '',
    `body { font-family: "${fonts.bodyFamily}"; }`,
    `pre, code { font-family: "${fonts.codeFamily}"; }`,
    existingCss.length > 0 ? `\n${existingCss}` : '',
  ].join('\n');
  const styleSection: PmdSection = {
    kind: 'style',
    rawSlice: `%PMD:style\n${css}`,
    parsedData: css,
    isDirty: true,
    isOpaqueAlpha: false,
  };

  // Sections keep their order: the style first, new fonts after any existing assets.
  const before = (order: number) =>
    document.sections.filter((section) => PMD_SECTION_ORDER[section.kind] < order);
  const sections: readonly PmdSection[] = [
    ...before(PMD_SECTION_ORDER.style),
    styleSection,
    ...document.sections.filter((section) => section.kind === 'asset'),
    ...fontSections,
    ...document.sections.filter((section) => PMD_SECTION_ORDER[section.kind] > PMD_SECTION_ORDER.asset),
  ];

  return Result.Ok({
    document: { ...document, sections },
    warnings: document.sections.some((section) => section.kind === 'layout')
      ? ['STALE_LAYOUT_UNRECOMPUTED']
      : [],
  });
}
