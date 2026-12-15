/**
 * @module @pmd-tools/core/ast/types
 *
 * Immutable AST, section node definitions, error models, and warning codes
 * for Portable Markdown (PMD 0.1) containers.
 */

/**
 * Supported top-level PMD 0.1 section kinds in canonical container order.
 *
 * @Purpose Defines the closed set of container section markers from `docs/pmd-spec/SPEC.md`.
 * @Invariants Order matches the mandatory PMD 0.1 container sequence prior to `%PMD:end`.
 */
export type PmdSectionKind =
  | 'meta'
  | 'body'
  | 'style'
  | 'asset'
  | 'layout'
  | 'form'
  | 'comments'
  | 'signature';

/**
 * Canonical section order indices enforced during parsing.
 *
 * @Purpose Provides deterministic ordering comparison for PMD 0.1 container validation.
 * @Invariants Strictly monotonically non-decreasing across a valid `.pmd` file (`asset` may repeat).
 */
export const PMD_SECTION_ORDER: Readonly<Record<PmdSectionKind, number>> = {
  meta: 0,
  body: 1,
  style: 2,
  asset: 3,
  layout: 4,
  form: 5,
  comments: 6,
  signature: 7,
};

/**
 * Alpha-supported warning codes emitted on container state transitions.
 *
 * @Purpose Signals non-fatal state warnings such as stale precomputed layout.
 * @Invariants `STALE_LAYOUT_UNRECOMPUTED` is emitted whenever `meta` or `body` is mutated while `%PMD:layout` exists.
 */
export type PmdWarningCode = 'STALE_LAYOUT_UNRECOMPUTED';

/**
 * Diagnostic error codes produced when parsing or validating a `.pmd` container.
 *
 * @Purpose Categorizes structural, encoding, metadata, and asset failures per `REQ-CORE-03`.
 * @Invariants Returned inside `Result.Err(PmdParseError)`; never thrown as uncaught exceptions.
 */
export type PmdErrorCode =
  | 'INVALID_ENCODING'
  | 'BOM_DETECTED'
  | 'CARRIAGE_RETURN_DETECTED'
  | 'MISSING_MAGIC_HEADER'
  | 'UNSUPPORTED_VERSION'
  | 'MISSING_END_MARKER'
  | 'CONTENT_AFTER_END'
  | 'MALFORMED_SECTION_HEADER'
  | 'INVALID_SECTION_ORDER'
  | 'MISSING_REQUIRED_SECTION'
  | 'DUPLICATE_SECTION'
  | 'BAD_META'
  | 'BAD_FORM'
  | 'BAD_ASSET_HEADER'
  | 'DUPLICATE_ASSET_ID'
  | 'BAD_BASE64'
  | 'UNESCAPED_MARKER_IN_CONTENT';

/**
 * Structured parse/validation error returned by `@pmd-tools/core`.
 *
 * @Purpose Enables UI adapters to lock into Read-Only Diagnostic Mode with exact line context.
 * @Invariants `line` is 1-based when anchored to a specific line in the `.pmd` input.
 */
export interface PmdParseError {
  readonly code: PmdErrorCode;
  readonly message: string;
  readonly line?: number;
}

/**
 * Discriminated result union for fail-safe container operations.
 *
 * @Purpose Avoids uncaught exceptions across core parsing, serialization, and asset decoding.
 * @Invariants Either `ok: true` with `value`, or `ok: false` with `error`.
 */
export type Result<T, E = PmdParseError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

/**
 * Helper constructors for `Result<T, E>`.
 *
 * @Purpose Provides ergonomic `Result.Ok` and `Result.Err` factories matching `REQ-CORE-03`.
 * @Invariants Returned objects are frozen/readonly.
 * @Parameters `value` or `error` payload.
 * @FailureModes None.
 */
export const Result = {
  Ok<T>(value: T): Result<T, never> {
    return { ok: true, value };
  },
  Err<E>(error: E): Result<never, E> {
    return { ok: false, error };
  },
} as const;

/**
 * Single ordered key/value entry inside `%PMD:meta`.
 *
 * @Purpose Preserves repeating metadata keys (e.g. `author`, `keyword`) in original order.
 * @Invariants `key` matches `[a-z][a-z0-9-]*`; `value` is trimmed and non-empty.
 */
export interface PmdMetaEntry {
  readonly key: string;
  readonly value: string;
}

/**
 * Parsed header descriptor for `%PMD:asset <id> <media-type> <encoding>`.
 *
 * @Purpose Captures asset identity, MIME type, and transport encoding without mutating payload bytes.
 * @Invariants `encoding` is strictly `'utf8'` or `'base64'`.
 */
export interface PmdAssetHeader {
  readonly id: string;
  readonly mediaType: string;
  readonly encoding: 'utf8' | 'base64';
}

/**
 * Immutable representation of a discrete top-level PMD container block.
 *
 * @Purpose Models both handled (`meta`, `body`, `style`, `asset`) and opaque preserved sections.
 * @Invariants Unmodified sections (`isDirty === false`) retain `rawSlice` verbatim for lossless round-trip.
 */
export interface PmdSection {
  readonly kind: PmdSectionKind;
  readonly qualifier?: string;
  readonly rawSlice: string;
  readonly parsedData:
    | Readonly<Record<string, string>>
    | readonly PmdMetaEntry[]
    | string
    | null;
  readonly metaEntries?: readonly PmdMetaEntry[];
  readonly assetHeader?: PmdAssetHeader;
  readonly isDirty: boolean;
  readonly isOpaqueAlpha: boolean;
}

/**
 * Immutable parsed `.pmd` 0.1 document container.
 *
 * @Purpose Root AST returned by `parseDocument()` and consumed by UI adapters and `serializeDocument()`.
 * @Invariants `formatVersion` is `'0.1'`; `sections` is ordered per PMD 0.1 rules; `trailingNewline` records `%PMD:end` LF termination.
 */
export interface PmdDocument {
  readonly formatVersion: string;
  readonly magicLine: string;
  readonly sections: readonly PmdSection[];
  readonly endLine: string;
  readonly hasTrailingNewline: boolean;
}

/**
 * Result returned by immutable document state-transition helpers.
 *
 * @Purpose Bundles the updated immutable `PmdDocument` alongside any non-fatal warnings.
 * @Invariants Original input `PmdDocument` is never mutated.
 */
export interface PmdTransitionResult {
  readonly document: PmdDocument;
  readonly warnings: readonly PmdWarningCode[];
}
