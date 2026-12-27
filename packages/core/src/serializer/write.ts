/**
 * @module @pmd-tools/core/serializer/write
 *
 * Byte-preserving round-trip serializer (`REQ-CORE-02`) and immutable AST
 * state-transition helpers for Portable Markdown (`.pmd` 0.1) documents.
 */

import {
  PMD_SECTION_ORDER,
  Result,
  type PmdDocument,
  type PmdMetaEntry,
  type PmdParseError,
  type PmdSection,
  type PmdTransitionResult,
  type PmdWarningCode,
} from '../ast/types.js';
import type { DocumentSigner } from '../hooks/auth.js';

const META_KEY_RE = /^[a-z][a-z0-9-]*$/;

/**
 * Checks whether any line inside edited section content starts unescaped with `%PMD:`.
 */
function hasUnescapedSectionMarker(content: string): boolean {
  const lines = content.split('\n');
  return lines.some((line) => line.startsWith('%PMD:'));
}

/**
 * Serializes edited `%PMD:form` answers into canonical `name: value` lines
 * (`SPEC.md` §2.3: "one `name: value` entry per line, written as a meta
 * entry is, with at most one entry for a name").
 */
function formatFormSection(answers: Readonly<Record<string, string>>): Result<string, PmdParseError> {
  const lines: string[] = ['%PMD:form'];
  for (const [name, rawValue] of Object.entries(answers)) {
    const value = rawValue.trim();
    if (!META_KEY_RE.test(name)) {
      return Result.Err({ code: 'BAD_FORM', message: `Invalid form entry for name "${name}".` });
    }
    // SPEC.md §2.3: "A field with no entry is empty." Clearing a field
    // removes its entry rather than writing an empty value or erroring.
    if (value.length === 0) {
      continue;
    }
    if (value.includes('\n') || value.includes('\r')) {
      return Result.Err({ code: 'BAD_FORM', message: `Invalid form entry for name "${name}".` });
    }
    lines.push(`${name}: ${value}`);
  }
  return Result.Ok(`${lines.join('\n')}\n`);
}

/**
 * Serializes edited `%PMD:meta` entries into canonical `key: value` lines.
 */
function formatMetaSection(entries: readonly PmdMetaEntry[]): Result<string, PmdParseError> {
  const lines: string[] = ['%PMD:meta'];
  for (const entry of entries) {
    const trimmedValue = entry.value.trim();
    if (!META_KEY_RE.test(entry.key) || trimmedValue.length === 0 || trimmedValue.includes('\n') || trimmedValue.includes('\r')) {
      return Result.Err({
        code: 'BAD_META',
        message: `Invalid meta entry for key "${entry.key}".`,
      });
    }
    lines.push(`${entry.key}: ${trimmedValue}`);
  }
  return Result.Ok(`${lines.join('\n')}\n`);
}

/**
 * Immutably updates `%PMD:body` on a parsed `PmdDocument`.
 *
 * @Purpose Produces a new immutable `PmdDocument` with `body.isDirty = true` while preserving all other sections.
 * @Invariants Original `document` is untouched; emits `STALE_LAYOUT_UNRECOMPUTED` if `%PMD:layout` is present.
 * @Parameters `document` Source immutable `PmdDocument`; `nextBody` New UTF-8 LF body text.
 * @FailureModes Returns `Result.Err` if `nextBody` contains `\r` or an unescaped `%PMD:` line.
 */
export function updateBodySection(
  document: PmdDocument,
  nextBody: string,
): Result<PmdTransitionResult, PmdParseError> {
  if (nextBody.includes('\r')) {
    return Result.Err({
      code: 'CARRIAGE_RETURN_DETECTED',
      message: 'Body text must use LF line endings only (no CR characters).',
    });
  }
  if (hasUnescapedSectionMarker(nextBody)) {
    return Result.Err({
      code: 'UNESCAPED_MARKER_IN_CONTENT',
      message: 'Content lines starting with "%PMD:" must be escaped as "\\%PMD:".',
    });
  }

  const normalizedBody = nextBody.length === 0 || nextBody.endsWith('\n') ? nextBody : `${nextBody}\n`;
  const nextRawSlice = `%PMD:body\n${normalizedBody}`;
  const hasLayout = document.sections.some((sec) => sec.kind === 'layout');
  const warnings: PmdWarningCode[] = hasLayout ? ['STALE_LAYOUT_UNRECOMPUTED'] : [];

  const nextSections: readonly PmdSection[] = document.sections.map((section) => {
    if (section.kind !== 'body') {
      return section;
    }
    return {
      ...section,
      rawSlice: nextRawSlice,
      parsedData: normalizedBody,
      isDirty: true,
    };
  });

  return Result.Ok({
    document: {
      ...document,
      sections: nextSections,
    },
    warnings,
  });
}

/**
 * Immutably updates `%PMD:meta` on a parsed `PmdDocument`.
 *
 * @Purpose Produces a new immutable `PmdDocument` with `meta.isDirty = true` while keeping untouched sections verbatim.
 * @Invariants Original `document` is untouched; emits `STALE_LAYOUT_UNRECOMPUTED` if `%PMD:layout` is present.
 * @Parameters `document` Source immutable `PmdDocument`; `entries` Ordered list of metadata entries.
 * @FailureModes Returns `Result.Err` if any key/value fails PMD 0.1 meta entry formatting rules.
 */
export function updateMetaSection(
  document: PmdDocument,
  entries: readonly PmdMetaEntry[],
): Result<PmdTransitionResult, PmdParseError> {
  const formatted = formatMetaSection(entries);
  if (!formatted.ok) {
    return formatted;
  }

  const record: Record<string, string> = {};
  for (const entry of entries) {
    record[entry.key] = entry.value.trim();
  }

  const hasLayout = document.sections.some((sec) => sec.kind === 'layout');
  const warnings: PmdWarningCode[] = hasLayout ? ['STALE_LAYOUT_UNRECOMPUTED'] : [];

  const nextSections: readonly PmdSection[] = document.sections.map((section) => {
    if (section.kind !== 'meta') {
      return section;
    }
    return {
      ...section,
      rawSlice: formatted.value,
      parsedData: record,
      metaEntries: [...entries],
      isDirty: true,
    };
  });

  return Result.Ok({
    document: {
      ...document,
      sections: nextSections,
    },
    warnings,
  });
}

/**
 * Immutably updates `%PMD:form` on a parsed `PmdDocument`.
 *
 * @Purpose Writes through form-field edits (`field`/`check`/`choice`) without touching any other section.
 * @Invariants Original `document` is untouched; per `SPEC.md` §2.3, "Filling in a form changes the form
 * section and nothing else" -- the body, style, and assets sections are never marked dirty by this.
 * @Parameters `document` Source immutable `PmdDocument`; `answers` Map of field name to its current value.
 * @FailureModes Returns `Result.Err` if any name/value fails PMD 0.1 form entry formatting rules.
 */
export function updateFormSection(
  document: PmdDocument,
  answers: Readonly<Record<string, string>>,
): Result<PmdTransitionResult, PmdParseError> {
  const formatted = formatFormSection(answers);
  if (!formatted.ok) {
    return formatted;
  }

  const trimmedAnswers: Record<string, string> = {};
  for (const [name, value] of Object.entries(answers)) {
    const trimmed = value.trim();
    // A cleared field has no entry at all (SPEC.md §2.3), so it is dropped
    // from parsedData the same way it is dropped from the serialized lines.
    if (trimmed.length === 0) {
      continue;
    }
    trimmedAnswers[name] = trimmed;
  }

  const hasFormSection = document.sections.some((section) => section.kind === 'form');
  const hasLayout = document.sections.some((sec) => sec.kind === 'layout');
  const warnings: PmdWarningCode[] = hasLayout ? ['STALE_LAYOUT_UNRECOMPUTED'] : [];

  // A document with `:field`/`:check`/`:choice` directives in its body but
  // no `%PMD:form` section yet (real bug this fixes: `.map()` alone can only
  // ever update an EXISTING section -- with none present it silently
  // returned `Result.Ok` having written nothing at all, so every field edit
  // on such a document was lost on reopen with no error ever shown).
  if (!hasFormSection) {
    const newSection: PmdSection = {
      kind: 'form',
      rawSlice: formatted.value,
      parsedData: trimmedAnswers,
      isDirty: true,
      isOpaqueAlpha: false,
    };
    const formOrder = PMD_SECTION_ORDER.form;
    const insertAt = document.sections.findIndex(
      (section) => PMD_SECTION_ORDER[section.kind] > formOrder,
    );
    const nextSections: readonly PmdSection[] =
      insertAt === -1
        ? [...document.sections, newSection]
        : [
            ...document.sections.slice(0, insertAt),
            newSection,
            ...document.sections.slice(insertAt),
          ];

    return Result.Ok({
      document: {
        ...document,
        sections: nextSections,
      },
      warnings,
    });
  }

  const nextSections: readonly PmdSection[] = document.sections.map((section) => {
    if (section.kind !== 'form') {
      return section;
    }
    return {
      ...section,
      rawSlice: formatted.value,
      parsedData: trimmedAnswers,
      isDirty: true,
    };
  });

  return Result.Ok({
    document: {
      ...document,
      sections: nextSections,
    },
    warnings,
  });
}

/**
 * Serializes a `PmdDocument` back to a UTF-8 `.pmd` string, preserving all unmodified sections byte-for-byte.
 *
 * @Purpose Guarantees `REQ-CORE-02` lossless round-trip across edit-save cycles and optionally invokes `DocumentSigner`.
 * @Invariants Sections with `isDirty === false` emit their exact original `rawSlice` bytes verbatim.
 * @Parameters `document` Immutable `PmdDocument`; `signer` Optional `DocumentSigner` hook invoked prior to `%PMD:end`.
 * @FailureModes Rejects dirty sections containing CR characters or unescaped `%PMD:` lines.
 */
export async function serializeDocument(
  document: PmdDocument,
  signer?: DocumentSigner,
): Promise<Result<string, PmdParseError>> {
  const chunks: string[] = [`${document.magicLine}\n`];

  for (const section of document.sections) {
    if (!section.isDirty) {
      chunks.push(section.rawSlice);
      continue;
    }

    if (section.kind === 'meta' && section.metaEntries) {
      const formatted = formatMetaSection(section.metaEntries);
      if (!formatted.ok) {
        return formatted;
      }
      chunks.push(formatted.value);
    } else if (section.kind === 'body' && typeof section.parsedData === 'string') {
      if (section.parsedData.includes('\r')) {
        return Result.Err({
          code: 'CARRIAGE_RETURN_DETECTED',
          message: 'Dirty body contains forbidden CR characters.',
        });
      }
      if (hasUnescapedSectionMarker(section.parsedData)) {
        return Result.Err({
          code: 'UNESCAPED_MARKER_IN_CONTENT',
          message: 'Dirty body contains unescaped "%PMD:" line.',
        });
      }
      const normalized =
        section.parsedData.length === 0 || section.parsedData.endsWith('\n')
          ? section.parsedData
          : `${section.parsedData}\n`;
      chunks.push(`%PMD:body\n${normalized}`);
    } else {
      chunks.push(section.rawSlice);
    }
  }

  if (signer) {
    const preEndPayload = chunks.join('');
    const signatureBlock = await signer.sign(document, preEndPayload);
    if (signatureBlock !== null && signatureBlock.length > 0) {
      const normalizedSig = signatureBlock.endsWith('\n') ? signatureBlock : `${signatureBlock}\n`;
      chunks.push(normalizedSig);
    }
  }

  chunks.push(document.hasTrailingNewline ? `${document.endLine}\n` : document.endLine);
  return Result.Ok(chunks.join(''));
}
