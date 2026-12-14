/**
 * @module @pmd-tools/core/assets/resolver
 *
 * Extracts, validates, and resolves `%PMD:asset` sections (`utf8` and `base64` encodings)
 * into browser-compatible data URLs, decoded bytes, and `FontFace` descriptors without DOM calls.
 */

import { Result, type PmdDocument, type PmdParseError } from '../ast/types.js';

/**
 * Resolved asset representation derived from a `%PMD:asset` section.
 *
 * @Purpose Supplies safe data URLs and byte payloads for Preview renderers and `FontFace` loading.
 * @Invariants `id` is unique within a valid `PmdDocument`; `bytes` holds exact decoded UTF-8 or binary bytes.
 */
export interface ResolvedAsset {
  readonly id: string;
  readonly mediaType: string;
  readonly encoding: 'utf8' | 'base64';
  readonly bytes: Uint8Array;
  readonly textContent?: string;
  readonly dataUrl: string;
}

/**
 * Descriptor used by UI Shadow DOM renderers to register embedded TTF/OTF fonts via `FontFace`.
 *
 * @Purpose Bridges `@pmd-tools/core` asset resolution with browser `FontFace` registration without importing DOM types.
 * @Invariants `sourceCssUrl` is a `url(...)` data URI for the decoded font bytes.
 */
export interface PmdFontFaceDescriptor {
  readonly assetId: string;
  readonly family: string;
  readonly weight: string;
  readonly style: string;
  readonly sourceCssUrl: string;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}

/**
 * Validates and decodes a PMD 0.1 Base64 payload using pure Web/ECMAScript arithmetic.
 *
 * @Purpose Enforces `SPEC.md` §2.2 padded standard Base64 decoding without `node:buffer`.
 * @Invariants Line breaks (`\n`) inside the payload are ignored; non-alphabet chars or invalid padding fail.
 * @Parameters `rawPayload` Raw substring following the `%PMD:asset ... base64` header line.
 * @FailureModes Returns `Result.Err` with `BAD_BASE64` on invalid characters, unpadded length, or bad trailing bits.
 */
export function decodeBase64Strict(rawPayload: string): Result<Uint8Array, PmdParseError> {
  const cleaned = rawPayload.replaceAll('\n', '');
  if (cleaned.length === 0) {
    return Result.Ok(new Uint8Array(0));
  }
  if (cleaned.length % 4 !== 0) {
    return Result.Err({
      code: 'BAD_BASE64',
      message: 'Base64 asset payload length must be a multiple of 4 after stripping newlines.',
    });
  }

  let padding = 0;
  if (cleaned.endsWith('==')) {
    padding = 2;
  } else if (cleaned.endsWith('=')) {
    padding = 1;
  }

  const outputLength = (cleaned.length / 4) * 3 - padding;
  const bytes = new Uint8Array(outputLength);
  let outIndex = 0;

  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = cleaned.charCodeAt(i);
    const c1 = cleaned.charCodeAt(i + 1);
    const c2 = cleaned.charCodeAt(i + 2);
    const c3 = cleaned.charCodeAt(i + 3);

    const isLastQuartet = i + 4 === cleaned.length;
    if (c0 >= 128 || c1 >= 128) {
      return Result.Err({ code: 'BAD_BASE64', message: 'Invalid Base64 character in asset payload.' });
    }
    const v0 = BASE64_LOOKUP[c0] ?? 255;
    const v1 = BASE64_LOOKUP[c1] ?? 255;
    if (v0 === 255 || v1 === 255) {
      return Result.Err({ code: 'BAD_BASE64', message: 'Invalid Base64 character in asset payload.' });
    }

    const eq2 = c2 === 61;
    const eq3 = c3 === 61;
    if ((eq2 || eq3) && !isLastQuartet) {
      return Result.Err({ code: 'BAD_BASE64', message: 'Unexpected "=" padding before end of Base64 payload.' });
    }
    if (eq2 && !eq3) {
      return Result.Err({ code: 'BAD_BASE64', message: 'Invalid Base64 padding sequence.' });
    }

    const v2 = eq2 ? 0 : (c2 < 128 ? (BASE64_LOOKUP[c2] ?? 255) : 255);
    const v3 = eq3 ? 0 : (c3 < 128 ? (BASE64_LOOKUP[c3] ?? 255) : 255);
    if (v2 === 255 || v3 === 255) {
      return Result.Err({ code: 'BAD_BASE64', message: 'Invalid Base64 character in asset payload.' });
    }

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    bytes[outIndex++] = (triple >> 16) & 0xff;
    if (!eq2 && outIndex < outputLength) {
      bytes[outIndex++] = (triple >> 8) & 0xff;
    }
    if (!eq3 && outIndex < outputLength) {
      bytes[outIndex++] = triple & 0xff;
    }
  }

  return Result.Ok(bytes);
}

/**
 * Encodes arbitrary bytes to a standard padded Base64 string without `node:buffer`.
 *
 * @Purpose Builds safe `data:` URIs for both `utf8` (e.g. SVG) and `base64` assets.
 * @Invariants Output uses standard `+/` alphabet with `=` padding.
 * @Parameters `bytes` Raw byte array.
 * @FailureModes None.
 */
export function encodeBase64(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    const triple = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);

    result += BASE64_ALPHABET[(triple >> 18) & 0x3f];
    result += BASE64_ALPHABET[(triple >> 12) & 0x3f];
    result += b1 === undefined ? '=' : BASE64_ALPHABET[(triple >> 6) & 0x3f];
    result += b2 === undefined ? '=' : BASE64_ALPHABET[triple & 0x3f];
  }
  return result;
}

/**
 * Resolves all `%PMD:asset` sections in a parsed `PmdDocument` into an immutable `Map`.
 *
 * @Purpose Gives Obsidian/PWA preview renderers direct `asset:<id>` lookup for images and fonts.
 * @Invariants Supports both `utf8` and `base64` encodings per `SPEC.md` §2.2.
 * @Parameters `document` Parsed immutable `PmdDocument`.
 * @FailureModes Returns `Result.Err` if any asset has malformed Base64 data.
 */
export function resolveAssets(
  document: PmdDocument,
): Result<ReadonlyMap<string, ResolvedAsset>, PmdParseError> {
  const map = new Map<string, ResolvedAsset>();
  const encoder = new TextEncoder();

  for (const section of document.sections) {
    if (section.kind !== 'asset' || !section.assetHeader) {
      continue;
    }
    const { id, mediaType, encoding } = section.assetHeader;
    const newlineIdx = section.rawSlice.indexOf('\n');
    const rawPayload = newlineIdx === -1 ? '' : section.rawSlice.slice(newlineIdx + 1);
    const trimmedPayload = rawPayload.endsWith('\n') ? rawPayload.slice(0, -1) : rawPayload;

    if (encoding === 'utf8') {
      const bytes = encoder.encode(trimmedPayload);
      const b64 = encodeBase64(bytes);
      map.set(id, {
        id,
        mediaType,
        encoding,
        bytes,
        textContent: trimmedPayload,
        dataUrl: `data:${mediaType};base64,${b64}`,
      });
    } else {
      const decoded = decodeBase64Strict(trimmedPayload);
      if (!decoded.ok) {
        return decoded;
      }
      const compactB64 = trimmedPayload.replaceAll('\n', '');
      map.set(id, {
        id,
        mediaType,
        encoding,
        bytes: decoded.value,
        dataUrl: `data:${mediaType};base64,${compactB64}`,
      });
    }
  }

  return Result.Ok(map);
}

/**
 * Extracts `@font-face` descriptors from `%PMD:style` referencing `asset:<id>` font assets.
 *
 * @Purpose Enables Alpha UI renderers to register embedded TTF/OTF fonts via browser `FontFace`.
 * @Invariants Ignores rules whose `asset:<id>` does not correspond to a `font/*` asset.
 * @Parameters `styleCss` Raw `%PMD:style` CSS text; `assets` Resolved asset map.
 * @FailureModes Never throws; unparseable or missing font references are skipped in Alpha.
 */
export function extractFontFaceDescriptors(
  styleCss: string,
  assets: ReadonlyMap<string, ResolvedAsset>,
): readonly PmdFontFaceDescriptor[] {
  const descriptors: PmdFontFaceDescriptor[] = [];
  const faceRegex = /@font-face\s*\{([^}]*)\}/gi;
  let match: RegExpExecArray | null;

  while ((match = faceRegex.exec(styleCss)) !== null) {
    const block = match[1] ?? '';
    const familyMatch = /font-family\s*:\s*["']([^"']+)["']/i.exec(block);
    const srcMatch = /src\s*:\s*url\(\s*["']?asset:([a-z0-9][a-z0-9._-]*)["']?\s*\)/i.exec(block);
    if (!familyMatch || !srcMatch) {
      continue;
    }

    const assetId = srcMatch[1] ?? '';
    const asset = assets.get(assetId);
    if (!asset || !asset.mediaType.startsWith('font/')) {
      continue;
    }

    const weightMatch = /font-weight\s*:\s*([a-z0-9]+)/i.exec(block);
    const styleMatch = /font-style\s*:\s*([a-z]+)/i.exec(block);

    descriptors.push({
      assetId,
      family: familyMatch[1] ?? '',
      weight: weightMatch?.[1] ?? '400',
      style: styleMatch?.[1] ?? 'normal',
      sourceCssUrl: `url("${asset.dataUrl}")`,
    });
  }

  return descriptors;
}
