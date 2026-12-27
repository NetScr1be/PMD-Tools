/**
 * @module @pmd-tools/core
 *
 * Public barrel export for `@pmd-tools/core` (`v0.1.0-alpha`).
 * Pure ECMAScript + Web-API Portable Markdown container engine (`REQ-CORE-01`).
 */

export {
  PMD_SECTION_ORDER,
  Result,
  type PmdAssetHeader,
  type PmdDocument,
  type PmdErrorCode,
  type PmdMetaEntry,
  type PmdParseError,
  type PmdSection,
  type PmdSectionKind,
  type PmdTransitionResult,
  type PmdWarningCode,
} from './ast/types.js';

export { parseDocument } from './parser/parse.js';

export {
  serializeDocument,
  updateBodySection,
  updateFormSection,
  updateMetaSection,
} from './serializer/write.js';

export {
  decodeBase64Strict,
  encodeBase64,
  extractFontFaceDescriptors,
  resolveAssets,
  type PmdFontFaceDescriptor,
  type ResolvedAsset,
} from './assets/resolver.js';

export {
  createAlphaAuthSlot,
  NoOpAuthProvider,
  type AuthSlot,
  type DocumentSigner,
  type IdentityProvider,
  type IdentityState,
} from './hooks/auth.js';

export {
  createLogger,
  formatOperationalTimestamp,
  type LogEntry,
  type LogLevel,
  type PmdLogger,
} from './logging/logger.js';

export {
  buildShadowPreviewContent,
  escapeHtml,
  preparePreviewStylesheet,
  renderPmdBodyToHtml,
  sanitizeHtmlFragment,
} from './render/markdown.js';

export {
  add,
  divide,
  formatFixed,
  fromInteger,
  makeRational,
  multiply,
  parseNumberLiteral,
  roundHalfAwayFromZero,
  subtract,
  type Rational,
  type RationalResult,
} from './formula/rational.js';

export {
  parseFormula,
  type FormulaNode,
  type FormulaParseResult,
} from './formula/grammar.js';

export {
  collectFormulaDependencies,
  evaluateFormula,
  type CellDependency,
  type EvalContext,
  type EvalResult,
  type EvalValue,
  type FormulaTableModel,
} from './formula/evaluate.js';

export {
  isValidDateCell,
  isValidNumberCell,
  parseNumberCellExact,
} from './table/cells.js';

export {
  checkTableFormulas,
  parseTableDirective,
  resolveTableFormulas,
  type ColumnAlign,
  type ColumnSpec,
  type ParsedTable,
  type ResolvedFormulaCell,
  type ResolveTableFormulasResult,
  type TableDataRow,
  type TableError,
  type TableErrorCode,
} from './table/parse.js';

export {
  getBodyFormulaMismatches,
  getBodyTableErrors,
  recalculateBodyText,
  type BodyFormulaMismatch,
  type BodyTableError,
  type RecalculateError,
} from './table/recalculate.js';
