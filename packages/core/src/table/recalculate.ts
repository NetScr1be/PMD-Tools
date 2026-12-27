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

/**
 * Rewrites every real formula mismatch in `bodyText` to the value its
 * own formula gives, touching only the specific flagged cells -- every
 * other line (other cells, captions, columns, other table blocks, all
 * surrounding body text) stays byte-identical. Returns the same
 * `bodyText` unchanged if there's nothing to fix.
 *
 * Doesn't try to preserve the original row's exact whitespace/alignment
 * -- a rewritten row is reformatted as `| cell | cell | ... |` with
 * single-space padding, any trailing `{row attrs}` preserved as-is.
 * SPEC.md doesn't require preserving a row's exact padding (unlike a
 * form/body edit, which must touch nothing else); a row whose stated
 * value was wrong changing its own width slightly is a reasonable, even
 * expected, side effect of actually fixing it.
 */
export function recalculateBodyText(bodyText: string): string {
  const lines = bodyText.split('\n');
  const blocks = findTableBlocks(lines);
  if (blocks.length === 0) return bodyText;

  const nextLines = [...lines];
  blocks.forEach((block) => {
    const openMatch = TABLE_OPEN_RE.exec(lines[block.startLine] ?? '');
    const directiveAttrs = openMatch?.[2] ? parseAttributes(openMatch[2]).attrs : {};
    const parsed = parseTableDirective(block.innerLines, directiveAttrs);
    if (!parsed.ok) return;
    const mismatches = checkTableFormulas(parsed.value).filter((e) => e.code === 'wrong-value');
    if (mismatches.length === 0) return;

    const colNames = parsed.value.columns.map((c) => c.name);
    // Which physical line, within innerLines, each data row (by rowIdx)
    // actually came from -- parseTableDirective only keeps the parsed
    // cells, not the source line number, so this re-derives it the same
    // way parseTableDirective itself finds body rows: every non-header,
    // non-column, non-delimiter, non-caption line that looks like a
    // pipe-table row, in order.
    const bodyRowLineIdx: number[] = [];
    let sawDelimiter = false;
    block.innerLines.forEach((innerLine, idx) => {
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

    for (const rowIdx of new Set(mismatches.map((m) => m.rowIdx!))) {
      const innerLineIdx = bodyRowLineIdx[rowIdx];
      if (innerLineIdx === undefined) continue;
      const sourceLineIdx = block.startLine + 1 + innerLineIdx;
      const sourceLine = nextLines[sourceLineIdx] ?? '';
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
      nextLines[sourceLineIdx] = `| ${cells.join(' | ')} |${attrSuffix}`;
    }
  });

  return nextLines.join('\n');
}
