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
import { parseAttributes, splitTableRow } from '../render/markdown.js';
import { checkTableFormulas, parseTableDirective, type TableError } from './parse.js';

interface TableBlock {
  /** 0-based index into `bodyText`'s own lines of the block's `::: table {...}` opening line. */
  readonly startLine: number;
  /** 0-based index of the block's closing `:::` line. */
  readonly endLine: number;
  readonly innerLines: readonly string[];
}

const TABLE_OPEN_RE = /^(:{3,})\s+table(?:\s+\{([^}]*)\})?\s*$/;

/** Finds every `::: table` block in `bodyText`, by line range -- see module doc for why this doesn't reuse the general directive scanner. */
function findTableBlocks(lines: readonly string[]): TableBlock[] {
  const blocks: TableBlock[] = [];
  let i = 0;
  while (i < lines.length) {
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

/** Which inner-line index, in order, each parsed data row (by `rowIdx`) actually came from -- `parseTableDirective` only keeps parsed cells, not source line numbers, so this re-derives it the same way `parseTableDirective` itself finds body rows: every non-header, non-column, non-delimiter, non-caption line that looks like a pipe-table row. */
function deriveBodyRowLineIndices(innerLines: readonly string[]): number[] {
  const bodyRowLineIdx: number[] = [];
  let sawDelimiter = false;
  innerLines.forEach((innerLine, idx) => {
    const trimmed = innerLine.trim();
    if (trimmed.startsWith('::')) return; // column spec line
    if (!trimmed.includes('|')) return; // caption or blank line
    if (!sawDelimiter) {
      // The delimiter row itself (---|---) is never a data row.
      if (/^[|:\-\s]+$/.test(trimmed) && trimmed.includes('-')) {
        sawDelimiter = true;
        return;
      }
      return; // header row, before the delimiter
    }
    bodyRowLineIdx.push(idx);
  });
  return bodyRowLineIdx;
}

/** Rewrites exactly the flagged cells of `innerLines`, leaving every other line (columns, header, delimiter, caption, other rows) untouched. */
function applyMismatches(
  innerLines: readonly string[],
  colNames: readonly (string | null)[],
  mismatches: readonly TableError[],
): string[] {
  const nextInner = [...innerLines];
  const bodyRowLineIdx = deriveBodyRowLineIndices(innerLines);
  for (const rowIdx of new Set(mismatches.map((m) => m.rowIdx!))) {
    const innerLineIdx = bodyRowLineIdx[rowIdx];
    if (innerLineIdx === undefined) continue;
    const sourceLine = nextInner[innerLineIdx] ?? '';
    const { cells, rowAttrs } = splitTableRow(sourceLine);
    const rowMismatches = mismatches.filter((m) => m.rowIdx === rowIdx);
    for (const m of rowMismatches) {
      const colIdx = colNames.indexOf(m.colName!);
      if (colIdx === -1) continue;
      cells[colIdx] = m.expected ?? cells[colIdx] ?? '';
    }
    const attrSuffix = rowAttrs.id || rowAttrs.classes.length > 0 || Object.keys(rowAttrs.attrs).length > 0
      ? ` {${[
          rowAttrs.id ? `#${rowAttrs.id}` : '',
          ...rowAttrs.classes.map((c) => `.${c}`),
          ...Object.entries(rowAttrs.attrs).map(([k, v]) => `${k}=${/\s/.test(v) ? `"${v}"` : v}`),
        ]
          .filter(Boolean)
          .join(' ')}}`
      : '';
    nextInner[innerLineIdx] = `| ${cells.join(' | ')} |${attrSuffix}`;
  }
  return nextInner;
}

export interface BodyFormulaMismatch {
  readonly blockIndex: number;
  readonly error: TableError;
}

/**
 * Every real formula mismatch (`wrong-value`) across every `::: table`
 * block in `bodyText`, flattened with enough to know which block each
 * one belongs to. `bad-table`/`bad-column`/`bad-cell`/`bad-formula`
 * errors are not included -- those mean the table itself doesn't parse
 * cleanly, which Recalculate can't fix by rewriting a cell's text.
 *
 * This is a single pass against whatever is currently stored (the same
 * snapshot `checkTableFormulas` itself checks against) -- a formula that
 * depends on another formula's cell only shows up here once that other
 * cell is itself already correct. It's meant to answer "is anything
 * stale right now", not to predict every cell a recalculation pass
 * would eventually touch; `recalculateBodyText` is the one that chases
 * a dependency chain all the way through.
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
        mismatches.push({ blockIndex, error });
      }
    }
  });
  return mismatches;
}

export interface RecalculateError {
  readonly code: 'circular-formula';
  readonly message: string;
}

/**
 * A dependency chain's maximum possible real depth is bounded by how many
 * formula-bearing columns a table has -- each pass fixes at least the
 * next link in the chain. This cap is several times more generous than
 * any real PMD table needs; its only real job is to stop a genuine
 * circular reference (`is="b + 1"` / `is="a + 1"` on each other), which
 * has no fixed point and would otherwise iterate forever.
 */
const MAX_RECALCULATION_PASSES = 64;

/**
 * Rewrites every real formula mismatch in `bodyText` to the value its own
 * formula gives, touching only the specific flagged cells -- every other
 * line (other cells, captions, columns, other table blocks, all
 * surrounding body text) stays byte-identical. Returns the same
 * `bodyText` unchanged (as `Result.Ok`) if there's nothing to fix.
 *
 * Re-checks after every rewrite so a formula that depends on another
 * formula's own cell (a line total feeding a subtotal feeding a tax
 * line) settles all the way through in one call -- fixing the first
 * link in the chain can turn the next one from "already matches its
 * (stale) input" into a fresh mismatch, so one `checkTableFormulas` pass
 * alone would only ever catch the first link.
 *
 * If two or more cells' formulas depend on each other in a genuine
 * circle, there is no value that satisfies all of them at once, so this
 * never converges -- rather than loop forever or guess, it stops after
 * `MAX_RECALCULATION_PASSES` passes and returns `Result.Err` with
 * `bodyText` completely unchanged (not even the blocks that would
 * otherwise have converged cleanly).
 *
 * Doesn't try to preserve the original row's exact whitespace/alignment
 * -- a rewritten row is reformatted as `| cell | cell | ... |` with
 * single-space padding, any trailing `{row attrs}` preserved as-is.
 * SPEC.md doesn't require preserving a row's exact padding (unlike a
 * form/body edit, which must touch nothing else); a row whose stated
 * value was wrong changing its own width slightly is a reasonable, even
 * expected, side effect of actually fixing it.
 */
export function recalculateBodyText(bodyText: string): Result<string, RecalculateError> {
  const lines = bodyText.split('\n');
  const blocks = findTableBlocks(lines);
  if (blocks.length === 0) return Result.Ok(bodyText);

  const resolvedInner: (readonly string[])[] = [];
  for (const block of blocks) {
    const openMatch = TABLE_OPEN_RE.exec(lines[block.startLine] ?? '');
    const directiveAttrs = openMatch?.[2] ? parseAttributes(openMatch[2]).attrs : {};

    let currentInner: readonly string[] = block.innerLines;
    let converged = false;
    for (let pass = 0; pass < MAX_RECALCULATION_PASSES; pass += 1) {
      const parsed = parseTableDirective(currentInner, directiveAttrs);
      if (!parsed.ok) {
        // The table itself doesn't parse cleanly -- not this function's
        // job to fix (see `getBodyFormulaMismatches`'s own doc comment);
        // leave the block exactly as it already was.
        converged = true;
        break;
      }
      const mismatches = checkTableFormulas(parsed.value).filter((e) => e.code === 'wrong-value');
      if (mismatches.length === 0) {
        converged = true;
        break;
      }
      const colNames = parsed.value.columns.map((c) => c.name);
      currentInner = applyMismatches(currentInner, colNames, mismatches);
    }

    if (!converged) {
      return Result.Err({
        code: 'circular-formula',
        message: 'Table formulas never settle on a consistent value (a circular reference?) -- recalculation stopped, nothing was changed.',
      });
    }
    resolvedInner.push(currentInner);
  }

  const nextLines = [...lines];
  blocks.forEach((block, i) => {
    resolvedInner[i]!.forEach((lineText, k) => {
      nextLines[block.startLine + 1 + k] = lineText;
    });
  });
  return Result.Ok(nextLines.join('\n'));
}
