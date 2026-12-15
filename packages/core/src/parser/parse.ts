/**
 * @module @pmd-tools/core/parser/parse
 *
 * Strict UTF-8 Portable Markdown (PMD 0.1) container parser following `docs/pmd-spec/SPEC.md`.
 * Preserves exact `rawSlice` substrings for lossless round-trip serialization (`REQ-CORE-02`).
 */

import { decodeBase64Strict } from '../assets/resolver.js';
import {
  PMD_SECTION_ORDER,
  Result,
  type PmdAssetHeader,
  type PmdDocument,
  type PmdMetaEntry,
  type PmdParseError,
  type PmdSection,
  type PmdSectionKind,
} from '../ast/types.js';

interface LineSlice {
  readonly lineNumber: number;
  readonly text: string;
  readonly startOffset: number;
  readonly endOffsetWithNewline: number;
}

const MAGIC_HEADER_RE = /^%PMD-(\d+)\.(\d+)$/;
const META_KEY_RE = /^[a-z][a-z0-9-]*$/;
const ASSET_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
const MEDIA_TYPE_RE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;
const LANG_TAG_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2}))?$/;
const SINGLETON_META_KEYS = new Set(['title', 'date', 'lang', 'subject']);
// 'form' handled for real now (SPEC.md §2.3/§3.4/§4 -- corrected 2026-12-15, see
// docs/SPEC-PMD-TOOLS-001.md §2.3); layout/comments/signature remain genuinely deferred.
const OPAQUE_ALPHA_KINDS = new Set<PmdSectionKind>(['layout', 'comments', 'signature']);

/**
 * Validates that a string represents a real calendar date (and optional zoned timestamp).
 */
export function isValidPmdDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return false;
  }
  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    if (hour > 23 || minute > 59 || second > 59) {
      return false;
    }
    const tz = match[7];
    if (tz && tz !== 'Z') {
      const [tzH, tzM] = tz.slice(1).split(':').map(Number);
      if (tzH === undefined || tzM === undefined || tzH > 23 || tzM > 59) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Splits LF-terminated text into exact offset-preserving line slices.
 */
function scanLines(text: string): LineSlice[] {
  const lines: LineSlice[] = [];
  let start = 0;
  let lineNumber = 1;

  while (start < text.length) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      lines.push({
        lineNumber,
        text: text.slice(start),
        startOffset: start,
        endOffsetWithNewline: text.length,
      });
      break;
    }
    lines.push({
      lineNumber,
      text: text.slice(start, nl),
      startOffset: start,
      endOffsetWithNewline: nl + 1,
    });
    start = nl + 1;
    lineNumber += 1;
  }

  return lines;
}

/**
 * Parses and validates `%PMD:meta` lines per `SPEC.md` §2.1.
 */
function parseMetaLines(
  bodyText: string,
  startLineNumber: number,
): Result<{ entries: PmdMetaEntry[]; record: Record<string, string> }, PmdParseError> {
  const entries: PmdMetaEntry[] = [];
  const record: Record<string, string> = {};
  const singletonSeen = new Set<string>();

  if (bodyText.length === 0) {
    return Result.Ok({ entries, record });
  }

  const rawLines = bodyText.endsWith('\n') ? bodyText.slice(0, -1).split('\n') : bodyText.split('\n');
  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const line = rawLines[idx] ?? '';
    const lineNo = startLineNumber + idx;
    const colon = line.indexOf(':');
    if (colon === -1) {
      return Result.Err({
        code: 'BAD_META',
        message: 'Meta entry must be formatted as "key: value".',
        line: lineNo,
      });
    }
    const key = line.slice(0, colon);
    const value = line.slice(colon + 1).trim();
    if (!META_KEY_RE.test(key) || value.length === 0) {
      return Result.Err({
        code: 'BAD_META',
        message: `Invalid meta entry key or empty value for "${key}".`,
        line: lineNo,
      });
    }
    if (SINGLETON_META_KEYS.has(key)) {
      if (singletonSeen.has(key)) {
        return Result.Err({
          code: 'BAD_META',
          message: `Meta key "${key}" may appear at most once.`,
          line: lineNo,
        });
      }
      singletonSeen.add(key);
    }
    if (key === 'date' && !isValidPmdDate(value)) {
      return Result.Err({
        code: 'BAD_META',
        message: `Invalid PMD date value "${value}".`,
        line: lineNo,
      });
    }
    if (key === 'lang' && !LANG_TAG_RE.test(value)) {
      return Result.Err({
        code: 'BAD_META',
        message: `Invalid PMD language tag "${value}".`,
        line: lineNo,
      });
    }

    entries.push({ key, value });
    record[key] = value;
  }

  return Result.Ok({ entries, record });
}

/**
 * Parses `%PMD:form` lines per `SPEC.md` §2.3: "one name: value entry per
 * line, written as a meta entry is, with at most one entry for a name."
 */
function parseFormLines(bodyText: string, startLineNumber: number): Result<Record<string, string>, PmdParseError> {
  const record: Record<string, string> = {};

  if (bodyText.length === 0) {
    return Result.Ok(record);
  }

  const rawLines = bodyText.endsWith('\n') ? bodyText.slice(0, -1).split('\n') : bodyText.split('\n');
  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const line = rawLines[idx] ?? '';
    const lineNo = startLineNumber + idx;
    const colon = line.indexOf(':');
    if (colon === -1) {
      return Result.Err({ code: 'BAD_FORM', message: 'Form entry must be formatted as "name: value".', line: lineNo });
    }
    const key = line.slice(0, colon);
    const value = line.slice(colon + 1).trim();
    if (!META_KEY_RE.test(key) || value.length === 0) {
      return Result.Err({ code: 'BAD_FORM', message: `Invalid form entry name or empty value for "${key}".`, line: lineNo });
    }
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      return Result.Err({ code: 'BAD_FORM', message: `Form entry "${key}" may appear at most once.`, line: lineNo });
    }
    record[key] = value;
  }

  return Result.Ok(record);
}

interface ParsedSectionHeader {
  readonly kind: PmdSectionKind;
  readonly qualifier?: string;
  readonly assetHeader?: PmdAssetHeader;
}

/**
 * Parses a `%PMD:<kind>` section header line.
 */
function parseSectionHeader(
  headerLine: string,
  lineNumber: number,
): Result<ParsedSectionHeader, PmdParseError> {
  const afterPrefix = headerLine.slice('%PMD:'.length);
  const firstSpace = afterPrefix.indexOf(' ');
  const keyword = firstSpace === -1 ? afterPrefix : afterPrefix.slice(0, firstSpace);
  const rest = firstSpace === -1 ? '' : afterPrefix.slice(firstSpace + 1);

  if (keyword === 'asset') {
    const parts = rest.split(' ');
    if (parts.length !== 3) {
      return Result.Err({
        code: 'BAD_ASSET_HEADER',
        message: 'Asset section header must be "%PMD:asset <id> <media-type> <encoding>".',
        line: lineNumber,
      });
    }
    const [id = '', mediaType = '', encoding = ''] = parts;
    if (!ASSET_ID_RE.test(id) || !MEDIA_TYPE_RE.test(mediaType) || (encoding !== 'utf8' && encoding !== 'base64')) {
      return Result.Err({
        code: 'BAD_ASSET_HEADER',
        message: `Malformed asset header attributes for "${id}".`,
        line: lineNumber,
      });
    }
    return Result.Ok({
      kind: 'asset',
      qualifier: rest,
      assetHeader: { id, mediaType, encoding },
    });
  }

  if (keyword === 'signature') {
    return Result.Ok({
      kind: 'signature',
      qualifier: rest.length > 0 ? rest : undefined,
    });
  }

  if (
    keyword === 'meta' ||
    keyword === 'body' ||
    keyword === 'style' ||
    keyword === 'layout' ||
    keyword === 'form' ||
    keyword === 'comments'
  ) {
    if (rest.length > 0) {
      return Result.Err({
        code: 'MALFORMED_SECTION_HEADER',
        message: `Section "%PMD:${keyword}" does not accept header arguments.`,
        line: lineNumber,
      });
    }
    return Result.Ok({ kind: keyword });
  }

  return Result.Err({
    code: 'MALFORMED_SECTION_HEADER',
    message: `Unknown PMD section marker "${headerLine}".`,
    line: lineNumber,
  });
}

/**
 * Decodes input UTF-8 bytes or string and validates BOM/LF container rules.
 */
function decodeInput(input: string | Uint8Array): Result<string, PmdParseError> {
  let text: string;
  if (typeof input === 'string') {
    text = input;
  } else {
    if (input.length >= 3 && input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf) {
      return Result.Err({
        code: 'BOM_DETECTED',
        message: 'UTF-8 byte order mark (BOM) is prohibited in PMD files.',
        line: 1,
      });
    }
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(input);
    } catch {
      return Result.Err({
        code: 'INVALID_ENCODING',
        message: 'Input bytes are not valid UTF-8.',
      });
    }
  }

  if (text.startsWith('\uFEFF')) {
    return Result.Err({
      code: 'BOM_DETECTED',
      message: 'UTF-8 byte order mark (BOM) is prohibited in PMD files.',
      line: 1,
    });
  }

  const crIndex = text.indexOf('\r');
  if (crIndex !== -1) {
    const line = text.slice(0, crIndex).split('\n').length;
    return Result.Err({
      code: 'CARRIAGE_RETURN_DETECTED',
      message: 'Carriage return (CR) characters are forbidden in PMD 0.1 containers.',
      line,
    });
  }

  return Result.Ok(text);
}

/**
 * Parses a Portable Markdown (`.pmd` 0.1) container into an immutable AST.
 *
 * @Purpose Validates UTF-8/LF encoding, magic header, section order, metadata, assets, and `%PMD:end`.
 * @Invariants Every returned `PmdSection` retains its exact `rawSlice` substring; opaque blocks keep `parsedData: null`.
 * @Parameters `input` UTF-8 string or raw `Uint8Array` bytes of a `.pmd` document.
 * @FailureModes Returns `Result.Err(PmdParseError)` on BOM, CR, bad version, missing markers, ordering errors, or invalid meta/base64.
 */
export function parseDocument(input: string | Uint8Array): Result<PmdDocument, PmdParseError> {
  const decoded = decodeInput(input);
  if (!decoded.ok) {
    return decoded;
  }
  const text = decoded.value;
  const lines = scanLines(text);
  const firstLine = lines[0];

  if (!firstLine) {
    return Result.Err({
      code: 'MISSING_MAGIC_HEADER',
      message: 'Empty file: expected "%PMD-0.1" on line 1.',
      line: 1,
    });
  }

  const magicMatch = MAGIC_HEADER_RE.exec(firstLine.text);
  if (!magicMatch) {
    return Result.Err({
      code: 'MISSING_MAGIC_HEADER',
      message: 'Line 1 must be "%PMD-0.1".',
      line: 1,
    });
  }
  const version = `${magicMatch[1]}.${magicMatch[2]}`;
  if (version !== '0.1') {
    return Result.Err({
      code: 'UNSUPPORTED_VERSION',
      message: `Unsupported PMD format version "${version}"; only 0.1 is supported.`,
      line: 1,
    });
  }

  const markerIndices: number[] = [];
  let endLineIdx = -1;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || !line.text.startsWith('%PMD:')) {
      continue;
    }
    if (line.text === '%PMD:end') {
      endLineIdx = i;
      break;
    }
    markerIndices.push(i);
  }

  if (endLineIdx === -1) {
    return Result.Err({
      code: 'MISSING_END_MARKER',
      message: 'Missing required "%PMD:end" closing marker.',
    });
  }

  const endLineObj = lines[endLineIdx]!;
  if (endLineIdx < lines.length - 1) {
    return Result.Err({
      code: 'CONTENT_AFTER_END',
      message: 'No content may appear after "%PMD:end".',
      line: endLineObj.lineNumber + 1,
    });
  }

  if (markerIndices.length === 0 || markerIndices[0] !== 1) {
    return Result.Err({
      code: 'MALFORMED_SECTION_HEADER',
      message: 'Expected "%PMD:meta" immediately after "%PMD-0.1".',
      line: 2,
    });
  }

  const sections: PmdSection[] = [];
  const seenKinds = new Set<PmdSectionKind>();
  const seenAssetIds = new Set<string>();
  let lastOrder = -1;

  for (let idx = 0; idx < markerIndices.length; idx += 1) {
    const startIdx = markerIndices[idx]!;
    const nextIdx = idx + 1 < markerIndices.length ? markerIndices[idx + 1]! : endLineIdx;
    const headerLineObj = lines[startIdx]!;
    const nextLineObj = lines[nextIdx]!;

    const parsedHeader = parseSectionHeader(headerLineObj.text, headerLineObj.lineNumber);
    if (!parsedHeader.ok) {
      return parsedHeader;
    }

    const { kind, qualifier, assetHeader } = parsedHeader.value;
    const order = PMD_SECTION_ORDER[kind];
    if (order < lastOrder) {
      return Result.Err({
        code: 'INVALID_SECTION_ORDER',
        message: `Section "%PMD:${kind}" is out of canonical PMD 0.1 order.`,
        line: headerLineObj.lineNumber,
      });
    }
    if (kind !== 'asset' && seenKinds.has(kind)) {
      return Result.Err({
        code: 'DUPLICATE_SECTION',
        message: `Section "%PMD:${kind}" may appear at most once.`,
        line: headerLineObj.lineNumber,
      });
    }
    seenKinds.add(kind);
    lastOrder = order;

    const rawSlice = text.slice(headerLineObj.startOffset, nextLineObj.startOffset);
    const payloadStart = headerLineObj.endOffsetWithNewline;
    const payloadText = text.slice(payloadStart, nextLineObj.startOffset);

    let parsedData: PmdSection['parsedData'] = null;
    let metaEntries: readonly PmdMetaEntry[] | undefined;
    // Per REQ-CORE-05: an unhandled/malformed section MUST NOT crash the
    // whole document. A %PMD:form section is now genuinely parsed (see
    // parseFormLines below), but a real document written before that was
    // true (samples/pmd-protocol-tour.pmd's own placeholder JSON content,
    // confirmed live) doesn't conform to the real "name: value" format --
    // that's a malformed *section*, not an invalid *document*: fall back
    // to opaque/preserved for just this section rather than failing the
    // entire parse, exactly like layout/comments/signature already do.
    let formFellBackToOpaque = false;

    if (kind === 'meta') {
      const metaRes = parseMetaLines(payloadText, headerLineObj.lineNumber + 1);
      if (!metaRes.ok) {
        return metaRes;
      }
      metaEntries = metaRes.value.entries;
      parsedData = metaRes.value.record;
    } else if (kind === 'body' || kind === 'style') {
      parsedData = payloadText;
    } else if (kind === 'form') {
      const formRes = parseFormLines(payloadText, headerLineObj.lineNumber + 1);
      if (formRes.ok) {
        parsedData = formRes.value;
      } else {
        formFellBackToOpaque = true;
      }
    } else if (kind === 'asset' && assetHeader) {
      if (seenAssetIds.has(assetHeader.id)) {
        return Result.Err({
          code: 'DUPLICATE_ASSET_ID',
          message: `Duplicate asset id "${assetHeader.id}".`,
          line: headerLineObj.lineNumber,
        });
      }
      seenAssetIds.add(assetHeader.id);
      if (assetHeader.encoding === 'base64') {
        const trimmed = payloadText.endsWith('\n') ? payloadText.slice(0, -1) : payloadText;
        const b64Res = decodeBase64Strict(trimmed);
        if (!b64Res.ok) {
          return Result.Err({
            ...b64Res.error,
            line: headerLineObj.lineNumber + 1,
          });
        }
      }
    }

    sections.push({
      kind,
      qualifier,
      rawSlice,
      parsedData,
      metaEntries,
      assetHeader,
      isDirty: false,
      isOpaqueAlpha: OPAQUE_ALPHA_KINDS.has(kind) || formFellBackToOpaque,
    });
  }

  if (!seenKinds.has('meta')) {
    return Result.Err({
      code: 'MISSING_REQUIRED_SECTION',
      message: 'Missing required "%PMD:meta" section.',
    });
  }
  if (!seenKinds.has('body')) {
    return Result.Err({
      code: 'MISSING_REQUIRED_SECTION',
      message: 'Missing required "%PMD:body" section.',
    });
  }

  return Result.Ok({
    formatVersion: version,
    magicLine: firstLine.text,
    sections,
    endLine: endLineObj.text,
    hasTrailingNewline: text.endsWith('\n'),
  });
}
