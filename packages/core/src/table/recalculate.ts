/**
 * @module @pmd-tools/core/table/recalculate
 *
 * PMD-Tools#22: detecting and fixing a `::: table` formula mismatch
 * directly in `%PMD:body` text, outside any one already-parsed
 * `ParsedTable` -- a body can hold more than one `::: table` block, and
 * the Obsidian plugin needs to know "does this document have any
 * mismatch at all" and "rewrite exactly the wrong cells, nothing else"
 * at the raw-text level, not just within a single already-open table.
 *
 * Deliberately narrower than `render/markdown.ts`'s own block scanner:
 * that one handles every container-directive kind generically, with
 * real nested-directive depth tracking. A `::: table` block's own
 * grammar (SPEC.md §3.5) never nests another `:::` directive inside it
 * -- only `:: column` lines, an optional pipe-table, and an optional
 * caption -- so a simpler first-`:::`-to-matching-`:::` scan is exact
 * for this one case, and doesn't require touching the general scanner
 * (a function several other directive kinds depend on) to get it.
 */

import { Result } from '../ast/types.js';
import { blockStartView, parseAttributes, ROW_ATTR_BLOCK_RE } from '../render/markdown.js';
import { checkTableFormulas, parseTableDirective, resolveTableFormulas, type ResolvedFormulaCell, type TableErrorCode } from './parse.js';

interface TableBlock {
  /** 0-based index into `bodyText`'s own lines of the block's `::: table {...}` opening line. */
  readonly startLine: number;
  /** 0-based index of the block's closing `:::` line. */
  readonly endLine: number;
  readonly innerLines: readonly string[];
}

const TABLE_OPEN_RE = /^(:{3,})\s+table(?:\s+\{([^}]*)\})?\s*$/;
const FENCE_OPEN_RE = /^(`{3,}|~{3,})/;

/**
 * Finds every `::: table` block in `bodyText`, by line range -- see module
 * doc for why this doesn't reuse the general directive scanner. Skips over
 * fenced code blocks first, using the exact same fence rules
 * `render/markdown.ts`'s own renderer uses (`blockStartView`, then a
 * closing line of the same fence character repeated at least as many
 * times, allowing up to 3 leading spaces) -- a `::: table` example shown
 * inside a fenced block is sample text, not a real directive, and must
 * never be mistaken for one (PMD-Tools#22 review: a stale example between
 * ``` lines was triggering the banner and getting rewritten).
 */
function findTableBlocks(lines: readonly string[]): TableBlock[] {
  const blocks: TableBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const view = blockStartView(lines[i] ?? '');
    const fenceOpen = FENCE_OPEN_RE.exec(view);
    if (fenceOpen) {
      const fenceChar = fenceOpen[1]![0]!;
      const closeRe = new RegExp(`^ {0,3}\\${fenceChar}{${fenceOpen[1]!.length},}\\s*$`);
      i += 1;
      while (i < lines.length && !closeRe.test(lines[i] ?? '')) i += 1;
      i += 1; // past the closing fence (or past `lines.length` if it never closed -- nothing after an unclosed fence can be a real block either).
      continue;
    }

    const openMatch = TABLE_OPEN_RE.exec(lines[i] ?? '');
    if (!openMatch) {
      i += 1;
      continue;
    }
    const markerLen = openMatch[1]!.length;
    const closeRe = new RegExp(`^:{${markerLen},}\\s*$`);
    const startLine = i;
    const innerLines: string[] = [];
    i += 1;
    while (i < lines.length && !closeRe.test(lines[i] ?? '')) {
      innerLines.push(lines[i] ?? '');
      i += 1;
    }
    // An unclosed table block is a real document problem (unclosed-fence's
    // own sibling case), but not this function's job to flag -- the real
    // renderer already does, and a recalculation pass over a block that
    // never closed would have no real end to rewrite within anyway.
    if (i >= lines.length) break;
    const endLine = i;
    blocks.push({ startLine, endLine, innerLines });
    i += 1;
  }
  return blocks;
}

interface BlockMismatch extends ResolvedFormulaCell {
  /** 0-based index, within `innerLines`, of this cell's own row's source line (`TableDataRow.sourceLine`). */
  readonly sourceLine: number;
}

/** Every real formula mismatch, resolved in dependency order, for one already-parsed table block. */
function resolveBlockMismatches(openLine: string, innerLines: readonly string[]): readonly BlockMismatch[] | 'circular' | null {
  const openMatch = TABLE_OPEN_RE.exec(openLine);
  const directiveAttrs = openMatch?.[2] ? parseAttributes(openMatch[2]).attrs : {};
  const parsed = parseTableDirective(innerLines, directiveAttrs);
  if (!parsed.ok) return null; // the table itself doesn't parse cleanly -- not this module's job to fix.
  const resolved = resolveTableFormulas(parsed.value);
  if (!resolved.ok) return 'circular';
  return resolved.cells
    .filter((c) => c.expected !== (parsed.value.rows[c.rowIdx]?.cells[c.colIdx] ?? ''))
    .map((c) => ({ ...c, sourceLine: parsed.value.rows[c.rowIdx]!.sourceLine }));
}

export interface BodyTableError {
  /** 0-based index of a line of the body text. An error about a table as a whole is on the line that opens it. */
  readonly line: number;
  readonly code: TableErrorCode;
  readonly message: string;
}

/** Every error of every `::: table` block in `bodyText`, with the line it is on, so an editor can mark it. */
export function getBodyTableErrors(bodyText: string): BodyTableError[] {
  const lines = bodyText.split('\n');
  return findTableBlocks(lines).flatMap((block) => {
    const openMatch = TABLE_OPEN_RE.exec(lines[block.startLine] ?? '');
    const directiveAttrs = openMatch?.[2] ? parseAttributes(openMatch[2]).attrs : {};
    const parsed = parseTableDirective(block.innerLines, directiveAttrs);
    const errors = parsed.ok ? checkTableFormulas(parsed.value) : parsed.errors;
    return errors.map(({ code, message, sourceLine }) => ({
      line: sourceLine === undefined ? block.startLine : block.startLine + 1 + sourceLine,
      code,
      message,
    }));
  });
}

export interface BodyFormulaMismatch {
  readonly blockIndex: number;
  readonly rowIdx: number;
  /** Null for an unnamed column's own formula -- it can still be mismatched (SPEC.md §3.5: column attributes, `name` included, are all optional). */
  readonly colName: string | null;
}

/**
 * Every real formula mismatch (`wrong-value`) across every `::: table`
 * block in `bodyText`. This is a single pass against whatever is
 * currently stored (the same snapshot `checkTableFormulas` itself checks
 * against) -- a formula that depends on another formula's cell only shows
 * up here once that other cell is itself already correct. It's meant to
 * answer "is anything stale right now", not to predict every cell a
 * recalculation pass would eventually touch; `recalculateBodyText` is the
 * one that resolves a dependency chain all the way through
 * (`resolveTableFormulas`). `bad-table`/`bad-column`/`bad-cell`/
 * `bad-formula` errors are not included -- those mean the table itself
 * doesn't parse cleanly, which Recalculate can't fix by rewriting a cell.
 */
export function getBodyFormulaMismatches(bodyText: string): BodyFormulaMismatch[] {
  const lines = bodyText.split('\n');
  const blocks = findTableBlocks(lines);
  const mismatches: BodyFormulaMismatch[] = [];
  blocks.forEach((block, blockIndex) => {
    const openMatch = TABLE_OPEN_RE.exec(lines[block.startLine] ?? '');
    const directiveAttrs = openMatch?.[2] ? parseAttributes(openMatch[2]).attrs : {};
    const parsed = parseTableDirective(block.innerLines, directiveAttrs);
    if (!parsed.ok) return;
    for (const error of checkTableFormulas(parsed.value)) {
      if (error.code === 'wrong-value') {
        mismatches.push({ blockIndex, rowIdx: error.rowIdx!, colName: error.colName ?? null });
      }
    }
  });
  return mismatches;
}

/** Start/end character offsets (within `line`) of each pipe-delimited cell, using the exact same escaping/trimming rules `splitTableRow` itself uses -- but as spans into the original bytes, not extracted-and-trimmed text, so a cell that isn't being touched can be copied back out verbatim (escapes, padding, and all). */
function findCellSpans(line: string): { readonly innerStart: number; readonly innerEnd: number; readonly spans: ReadonlyArray<{ readonly start: number; readonly end: number }> } {
  const trimmedStart = line.length - line.trimStart().length;
  const trimmedEnd = line.trimEnd().length;
  const core = line.slice(trimmedStart, trimmedEnd);

  // Mirrors `splitTableRow`'s own trailing `{row attrs}` detection exactly,
  // so the attribute block (whatever it holds, escapes and all) is simply
  // never touched -- it's outside `[innerStart, innerEnd)` entirely.
  let pipesEnd = trimmedEnd;
  const attrBlock = ROW_ATTR_BLOCK_RE.exec(core);
  if (attrBlock) pipesEnd = trimmedStart + attrBlock.index + 1;

  let innerStart = trimmedStart;
  if (line[innerStart] === '|') innerStart += 1;
  let innerEnd = pipesEnd;
  if (innerEnd > innerStart && line[innerEnd - 1] === '|') innerEnd -= 1;

  const spans: Array<{ start: number; end: number }> = [];
  let segStart = innerStart;
  let i = innerStart;
  while (i < innerEnd) {
    if (line[i] === '\\' && line[i + 1] === '|') {
      i += 2;
      continue;
    }
    if (line[i] === '|') {
      spans.push({ start: segStart, end: i });
      segStart = i + 1;
      i += 1;
      continue;
    }
    i += 1;
  }
  spans.push({ start: segStart, end: innerEnd });

  return { innerStart, innerEnd, spans };
}

/**
 * Rewrites exactly the cells named in `replacements` (by 0-based cell
 * index) within `line`, leaving every other byte -- other cells' escapes
 * and padding, the delimiting pipes, and any trailing `{row attrs}` block
 * -- exactly as it was. A replaced cell keeps its own original leading and
 * trailing whitespace (so column alignment survives); a cell that held no
 * real content before (just padding, or nothing) gets ordinary single-
 * space padding instead, since there's no existing style to preserve.
 */
function replaceCellsInLine(line: string, replacements: ReadonlyMap<number, string>): string {
  const { innerStart, innerEnd, spans } = findCellSpans(line);
  let result = line.slice(0, innerStart);
  spans.forEach((span, idx) => {
    const original = line.slice(span.start, span.end);
    if (replacements.has(idx)) {
      const newValue = replacements.get(idx)!;
      const lead = /^\s*/.exec(original)![0];
      const core = original.slice(lead.length);
      const trail = /\s*$/.exec(core)![0];
      result += core.length === trail.length ? ` ${newValue} ` : `${lead}${newValue}${trail}`;
    } else {
      result += original;
    }
    if (idx < spans.length - 1) result += line[span.end]; // the separating "|" itself.
  });
  result += line.slice(innerEnd);
  return result;
}

export interface RecalculateError {
  readonly code: 'circular-formula';
  readonly message: string;
}

/**
 * Rewrites every real formula mismatch in `bodyText` to the value its own
 * formula gives -- resolved in dependency order (`resolveTableFormulas`),
 * so a formula that depends on another formula's own cell (a line total
 * feeding a subtotal feeding a tax line) settles all the way through in
 * one call. Touches only the specific flagged cells' own text, byte for
 * byte otherwise: other cells (escapes, padding), header/delimiter/column
 * lines, captions, other table blocks, fenced code blocks, and all
 * surrounding body text are untouched. Returns the same `bodyText`
 * unchanged (as `Result.Ok`) if there's nothing to fix.
 *
 * If two or more cells' formulas depend on each other in a genuine circle
 * that is actually inconsistent with what's currently stored, there is no
 * value that satisfies all of them at once -- rather than guess, this
 * returns `Result.Err` with `bodyText` completely unchanged (not even the
 * blocks that would otherwise have resolved cleanly). A cycle that already
 * matches its own stored values is not an error (nothing needs fixing
 * there); see `resolveTableFormulas`'s own doc comment for the full rule.
 */
export function recalculateBodyText(bodyText: string): Result<string, RecalculateError> {
  const lines = bodyText.split('\n');
  const blocks = findTableBlocks(lines);
  if (blocks.length === 0) return Result.Ok(bodyText);

  const rewritesByLine = new Map<number, Map<number, string>>();
  for (const block of blocks) {
    const resolved = resolveBlockMismatches(lines[block.startLine] ?? '', block.innerLines);
    if (resolved === null) continue;
    if (resolved === 'circular') {
      return Result.Err({
        code: 'circular-formula',
        message: 'Table formulas never settle on a consistent value (a circular reference?) -- recalculation stopped, nothing was changed.',
      });
    }
    for (const cell of resolved) {
      const absoluteLine = block.startLine + 1 + cell.sourceLine;
      const perLine = rewritesByLine.get(absoluteLine) ?? new Map<number, string>();
      perLine.set(cell.colIdx, cell.expected);
      rewritesByLine.set(absoluteLine, perLine);
    }
  }

  if (rewritesByLine.size === 0) return Result.Ok(bodyText);

  const nextLines = [...lines];
  for (const [lineIdx, replacements] of rewritesByLine) {
    nextLines[lineIdx] = replaceCellsInLine(nextLines[lineIdx] ?? '', replacements);
  }
  return Result.Ok(nextLines.join('\n'));
}
