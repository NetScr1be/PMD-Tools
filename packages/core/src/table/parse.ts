/**
 * @module @pmd-tools/core/table/parse
 *
 * Real `table`/`column` directive parsing and validity checking per
 * `SPEC.md` §3.5/§4, including joined cells (`<`/`^`) and `header-columns`.
 */

import { formatFixed } from '../formula/rational.js';
import { collectFormulaDependencies, evaluateFormula, type EvalContext, type EvalValue, type FormulaTableModel } from '../formula/evaluate.js';
import { parseFormula, type FormulaNode } from '../formula/grammar.js';
import { isValidDateCell, isValidNumberCell, parseNumberCellExact } from './cells.js';
import { isTableDelimiterLine, parseAttributes, splitTableRow } from '../render/markdown.js';

const COLUMN_NAME_RE = /^[a-z][a-z0-9_]*$/;
/** SPEC.md §3.5: a column line "has no id and no other attribute" than these. */
const COLUMN_ATTRS: readonly string[] = ['name', 'type', 'decimals', 'unit', 'is'];
const ROW_NAME_RE = /^[a-z][a-z0-9_]*$/;

export type TableErrorCode = 'bad-table' | 'bad-column' | 'bad-cell' | 'bad-formula' | 'wrong-value';

export interface TableError {
  readonly code: TableErrorCode;
  readonly message: string;
  /** 0-based index, within the lines `parseTableDirective` was given, of the line the error is on. Absent when it is about the table as a whole. */
  readonly sourceLine?: number;
  /** Present only for `wrong-value`: the 0-based row index and column name the mismatch is about. */
  readonly rowIdx?: number;
  /** Present only for `wrong-value`: the 0-based column index. Unlike `colName`, an unnamed column has one too. */
  readonly colIdx?: number;
  readonly colName?: string;
  /** Present only for `wrong-value`: the real value the formula gives, formatted exactly as it should appear in the cell (empty string means the cell should hold nothing). Added for PMD-Tools#22 (Recalculate) -- without this, a caller could only get the correct value back by re-parsing it out of `message`, which `render/markdown.ts` was already doing before this field existed. */
  readonly expected?: string;
}

export interface ColumnSpec {
  readonly name: string | null;
  readonly type: 'text' | 'number' | 'date';
  readonly decimals: number;
  readonly unit: string | null;
  readonly formula: string | null;
}

export interface TableDataRow {
  readonly cells: readonly string[];
  readonly name: string | null;
  readonly formula: string | null;
  /** The column names a row's own formula is about (SPEC.md §3.5: "The row's `for` attribute names the columns the formula is about"). Null if the row has no `for` attribute. */
  readonly for: readonly string[] | null;
  /** SPEC.md §4 "Ids": a table row is one of the construct kinds an {#id} can attach to. Null if the row's own attribute block has none. */
  readonly id: string | null;
  /** 0-based index, within the `innerLines` `parseTableDirective` was given, of this row's own source line. PMD-Tools#22's Recalculate needs the row's real source line to rewrite a stale cell in place -- re-deriving it by re-guessing which raw lines are header/delimiter/body rows (as `table/recalculate.ts` used to) is a second, separately-maintained copy of this function's own row-classification rules, and the two had already drifted apart on a delimiter row made only of dashes. */
  readonly sourceLine: number;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Whether a double quote in an attribute block's text is never closed. */
function hasOpenQuote(attrText: string): boolean {
  return (attrText.replace(/\\./g, '').split('"').length - 1) % 2 === 1;
}

const COLUMN_LINE_RE = /^::\s+column(?:\s+\{[^}]*\})?\s*$/;
/** A line that was surely meant as a column line: "column" or a near miss after some colons, or two colons and an attribute block. */
const COLUMN_ATTEMPT_RE = /^[^\w|{[]*(?:::+\s*col[a-z]*\b|:\s*column(?:\s|$))|^[^\w|{[]*::+\s*\w*\s*\{|^column\s*\{/i;

const UNREADABLE_COLUMN_MESSAGE = "This column line can't be read. It is written like this: :: column {name=price type=number}";

/**
 * The lines, of those after the leading column lines, that stop the table
 * from being read as it was meant. Only those: a right line that a wrong one
 * has pushed out of its place is not reported.
 */
function findMisplacedLines(lines: readonly string[], tableLineIdx: readonly number[]): TableError[] {
  const errorAt = (sourceLine: number, message: string, code: TableErrorCode = 'bad-table'): TableError => ({ code, message, sourceLine });
  const columnAttempts = lines.flatMap((l, j) => (COLUMN_ATTEMPT_RE.test(l.trim()) ? [j] : []));
  const unreadable = columnAttempts.filter((j) => !COLUMN_LINE_RE.test(lines[j]!.trim()));
  const errors: TableError[] = unreadable.map((j) => errorAt(j, UNREADABLE_COLUMN_MESSAGE, 'bad-column'));
  if (unreadable.length === 0 && columnAttempts.length > 0) {
    errors.push(errorAt(columnAttempts[0]!, 'Column lines come first in a table directive, before its table and its caption.'));
  }

  const isTableLine = new Set(tableLineIdx);
  const first = tableLineIdx[0];
  const last = tableLineIdx[tableLineIdx.length - 1];
  lines.forEach((l, j) => {
    const text = l.trim();
    if (text === '' || first === undefined || last === undefined || columnAttempts.includes(j)) return;
    if (isTableLine.has(j)) {
      if (j > first && !isTableLine.has(j - 1) && lines[j - 1]!.trim() === '') {
        errors.push(errorAt(j, 'This row is cut off from the table by a blank line above it.'));
      }
      return;
    }
    const isBetween = j > first && j < last;
    const touchesTable = isTableLine.has(j - 1) || isTableLine.has(j + 1);
    if (/^[^\w|]*:{3,}\s*$/.test(text)) {
      errors.push(errorAt(j, 'This line doesn\'t close the table. A closing line holds only colons, at least as many as the opening line.'));
    } else if (isBetween ? text.replace(/\\\|/g, '').includes('|') : touchesTable && /[^\\]\|\s*(?:\{.*\})?$/.test(text)) {
      errors.push(errorAt(j, 'A table row starts with a pipe.'));
    } else if (isBetween) {
      errors.push(errorAt(j, 'This line is in the middle of the table, but it is not a row. A caption goes before the table or after it.'));
    }
  });
  return errors;
}

/** Whether a row that isn't a delimiter row was meant as one: only delimiter characters, or at least half of its cells right. */
function looksLikeDelimiter(line: string): boolean {
  if (!line.includes('-')) return false;
  const { cells } = splitTableRow(line);
  return /^[|:\-\s]+$/.test(line) || cells.filter((c) => /^:?-+:?$/.test(c)).length * 2 >= cells.length;
}

/** What is wrong with the attribute block that a row was meant to end with, or null. Read as part of a cell, it would be reported as one. */
function unreadableRowAttributes(line: string, cells: readonly string[]): string | null {
  const lastCell = cells[cells.length - 1] ?? '';
  if (line.trim().endsWith('|')) return null;
  if (/^\{\s*(?:[#.]|\w+=)/.test(lastCell)) {
    return "This row's attribute block can't be read. Check its quotes, and the brace that closes it.";
  }
  if (/\s\{[^{}]*=[^{}]*\}$/.test(lastCell)) {
    return 'The attribute block of this row needs a pipe before it.';
  }
  return null;
}

/** Where a joined place's real content actually lives, within the same block (header rows, or body rows) as the place itself. */
export interface JoinOwner {
  readonly ownerRow: number;
  readonly ownerCol: number;
}

/** A physical column's alignment, read from its own cell in the delimiter row (`:--`/`--:`/`:-:`/`--`). `null` means no colon was given -- no explicit alignment, not "left" (SPEC.md §3.1/CommonMark both leave this to the renderer's own default). */
export type ColumnAlign = 'left' | 'center' | 'right' | null;

export interface ParsedTable {
  readonly columns: ColumnSpec[];
  /** Every row before the delimiter row, in file order. Empty if the table has none. */
  readonly headerRows: readonly (readonly string[])[];
  /** How many columns, counted from the first, hold the headers of their rows (SPEC.md §3.5, `header-columns`, default 0). */
  readonly headerColumns: number;
  readonly rows: TableDataRow[];
  readonly caption: string | null;
  /** The source line, as `TableDataRow.sourceLine` counts, of each header row, and of the caption's first line. */
  readonly headerLines: readonly number[];
  readonly captionLine: number | null;
  /** Keyed `"row:col"` (0-based, within `headerRows`). A place present here is not itself a cell; `headerRows[row][col]` still holds its raw `<`/`^` text. */
  readonly headerJoins: ReadonlyMap<string, JoinOwner>;
  /** Keyed `"row:col"` (0-based, within `rows`). */
  readonly bodyJoins: ReadonlyMap<string, JoinOwner>;
  /** One entry per physical column, read from the delimiter row, in column order. */
  readonly columnAlign: readonly ColumnAlign[];
}

/**
 * Resolves `<` (joins the cell before it in its row) and `^` (joins the
 * cell above it in its column) continuation markers across one block of
 * rows -- header rows and body rows are always resolved as two separate
 * blocks (SPEC.md §3.5, "Header rows": "no cell is partly in the header
 * rows and partly below them").
 *
 * Two passes: the first resolves every `<`/`^` to its immediate owner,
 * following chains (`^` then `<`, or `^` then `^`) since a block is
 * walked top-to-bottom, left-to-right and an earlier place's owner is
 * already known by the time a later place looks it up. The second checks
 * that every owner's claimed places actually form a solid rectangle --
 * chain-following alone would happily accept an L-shape.
 */
function resolveJoins(grid: readonly (readonly string[])[], rowLines: readonly number[], errors: TableError[]): Map<string, JoinOwner> {
  const joins = new Map<string, JoinOwner>();

  for (let r = 0; r < grid.length; r += 1) {
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length; c += 1) {
      const text = row[c] ?? '';
      if (text !== '<' && text !== '^') continue;

      if (text === '<') {
        if (c === 0) {
          errors.push({ code: 'bad-table', message: `Row ${r + 1}: "<" is never the first cell of a row.`, sourceLine: rowLines[r] });
          continue;
        }
        joins.set(`${r}:${c}`, joins.get(`${r}:${c - 1}`) ?? { ownerRow: r, ownerCol: c - 1 });
      } else {
        if (r === 0) {
          errors.push({ code: 'bad-table', message: `Row ${r + 1}, column ${c + 1}: "^" is not valid in the first row.`, sourceLine: rowLines[r] });
          continue;
        }
        joins.set(`${r}:${c}`, joins.get(`${r - 1}:${c}`) ?? { ownerRow: r - 1, ownerCol: c });
      }
    }
  }

  // Rectangle check: every owner's actual claimed places, found by scanning
  // `joins` for entries pointing at it, must exactly fill a rectangle with
  // the owner in its first row and first column.
  const claimedBy = new Map<string, { minRow: number; maxRow: number; minCol: number; maxCol: number; places: Set<string> }>();
  for (const [key, owner] of joins) {
    const ownerKey = `${owner.ownerRow}:${owner.ownerCol}`;
    const [r, c] = key.split(':').map(Number) as [number, number];
    const existing = claimedBy.get(ownerKey);
    if (existing) {
      existing.minRow = Math.min(existing.minRow, r);
      existing.maxRow = Math.max(existing.maxRow, r);
      existing.minCol = Math.min(existing.minCol, c);
      existing.maxCol = Math.max(existing.maxCol, c);
      existing.places.add(key);
    } else {
      claimedBy.set(ownerKey, { minRow: r, maxRow: r, minCol: c, maxCol: c, places: new Set([key]) });
    }
  }
  for (const [ownerKey, extent] of claimedBy) {
    const [ownerRow, ownerCol] = ownerKey.split(':').map(Number) as [number, number];
    const minRow = Math.min(extent.minRow, ownerRow);
    const minCol = Math.min(extent.minCol, ownerCol);
    if (minRow !== ownerRow || minCol !== ownerCol) {
      errors.push({ code: 'bad-table', message: `Row ${ownerRow + 1}, column ${ownerCol + 1}: its joined places do not make a rectangle with it in the first row and first column.`, sourceLine: rowLines[ownerRow] });
      continue;
    }
    for (let r = ownerRow; r <= extent.maxRow; r += 1) {
      for (let c = ownerCol; c <= extent.maxCol; c += 1) {
        const key = `${r}:${c}`;
        if (key === ownerKey) continue;
        if (!extent.places.has(key)) {
          errors.push({ code: 'bad-table', message: `Row ${ownerRow + 1}, column ${ownerCol + 1}: its joined places do not make a solid rectangle.`, sourceLine: rowLines[ownerRow] });
        }
      }
    }
  }

  return joins;
}

/** 1 + however many further places (to the right, in the same row) resolve via `joins` to this exact owner. */
export function colSpanOf(joins: ReadonlyMap<string, JoinOwner>, row: number, col: number): number {
  let span = 1;
  while (joins.get(`${row}:${col + span}`)?.ownerRow === row && joins.get(`${row}:${col + span}`)?.ownerCol === col) {
    span += 1;
  }
  return span;
}

/** 1 + however many further places (below, in the same column) resolve via `joins` to this exact owner. */
export function rowSpanOf(joins: ReadonlyMap<string, JoinOwner>, row: number, col: number): number {
  let span = 1;
  while (joins.get(`${row + span}:${col}`)?.ownerRow === row && joins.get(`${row + span}:${col}`)?.ownerCol === col) {
    span += 1;
  }
  return span;
}

/**
 * Splits a `table` directive's inner lines into `column` lines, the one
 * pipe-table, and an optional caption paragraph (before or after it).
 * Returns `null` ("does not hold what this section says", `bad-table`)
 * if there isn't exactly one table, matching SPEC.md §3.5's ordering
 * rule: columns, then table, then caption.
 */
export function parseTableDirective(
  innerLines: readonly string[],
  directiveAttrs: Readonly<Record<string, string>> = {},
): { ok: true; value: ParsedTable } | { ok: false; errors: TableError[] } {
  const errors: TableError[] = [];
  const columns: ColumnSpec[] = [];
  const seenColumnNames = new Set<string>();
  /** For each of `columns`, whether its line has no error, so that its cells can be checked against it. */
  const readableColumns: boolean[] = [];
  let hasUnreadableColumn = false;

  let i = 0;
  const lines = innerLines.map((l) => l);

  // 1. Leading `:: column {attrs}` lines.
  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim();
    if (trimmed === '') {
      i += 1;
      continue;
    }
    const colMatch = /^::\s+column(?:\s+\{([^}]*)\})?\s*$/.exec(trimmed);
    if (!colMatch) {
      if (!COLUMN_ATTEMPT_RE.test(trimmed)) break;
      // It keeps its place among the columns, so that the lines after it
      // still stand for the columns the author meant.
      errors.push({ code: 'bad-column', message: UNREADABLE_COLUMN_MESSAGE, sourceLine: i });
      columns.push({ name: null, type: 'text', decimals: 0, unit: null, formula: null });
      readableColumns.push(false);
      hasUnreadableColumn = true;
      i += 1;
      continue;
    }
    const attrs = parseAttributes(colMatch[1] ?? '');
    const errorsBefore = errors.length;
    if (attrs.id) {
      errors.push({ code: 'bad-column', message: `A column line can't have an id: "#${attrs.id}".` });
    }
    if (hasOpenQuote(colMatch[1] ?? '')) {
      errors.push({ code: 'bad-column', message: 'A quote on this column line is never closed.' });
    }
    for (const key of Object.keys(attrs.attrs)) {
      if (!COLUMN_ATTRS.includes(key)) {
        errors.push({ code: 'bad-column', message: `A column line has no "${key}" attribute.` });
      }
    }
    // SPEC.md §3.5: "all optional" -- a column need not have a name at
    // all, it simply can't then be named by a formula.
    const rawName = attrs.attrs['name'];
    let name: string | null = null;
    if (rawName !== undefined) {
      if (!COLUMN_NAME_RE.test(rawName)) {
        errors.push({ code: 'bad-column', message: `Column "name" (must match [a-z][a-z0-9_]*): "${rawName}".` });
      } else if (seenColumnNames.has(rawName)) {
        errors.push({ code: 'bad-column', message: `Duplicate column name "${rawName}".` });
      } else {
        seenColumnNames.add(rawName);
        name = rawName;
      }
    }
    const typeRaw = attrs.attrs['type'] ?? 'text';
    let type: ColumnSpec['type'] = 'text';
    if (typeRaw === 'number' || typeRaw === 'date' || typeRaw === 'text') {
      type = typeRaw;
    } else {
      errors.push({ code: 'bad-column', message: `Column "${name ?? '?'}" has invalid type "${typeRaw}" (must be text, number, or date).` });
    }
    const decimalsRaw = attrs.attrs['decimals'];
    let decimals = 0;
    if (decimalsRaw !== undefined) {
      const n = Number(decimalsRaw);
      if (!Number.isInteger(n) || n < 0 || n > 9) {
        errors.push({ code: 'bad-column', message: `Column "${name ?? '?'}" has invalid "decimals" (must be 0-9): "${decimalsRaw}".` });
      } else {
        decimals = n;
      }
    }
    if (decimalsRaw !== undefined && type !== 'number') {
      errors.push({ code: 'bad-column', message: `Column "${name ?? '?'}" sets "decimals" but is not a number column.` });
    }
    const unit = attrs.attrs['unit'] ?? null;
    const formula = attrs.attrs['is'] ?? null;
    if (formula !== null && type !== 'number') {
      errors.push({ code: 'bad-column', message: `Column "${name ?? '?'}" sets "is" but is not a number column.` });
    }
    columns.push({ name, type, decimals, unit, formula });
    readableColumns.push(errors.length === errorsBefore);
    for (let e = errorsBefore; e < errors.length; e += 1) errors[e] = { ...errors[e]!, sourceLine: i };
    i += 1;
  }

  // 2. Exactly one pipe table: header rows, delimiter row, body rows.
  const remainingLines = lines.slice(i);
  const tableLineIdx: number[] = [];
  for (let j = 0; j < remainingLines.length; j += 1) {
    if ((remainingLines[j] ?? '').trim().startsWith('|')) tableLineIdx.push(j);
  }

  // One mistyped line can make the rest of the table read as something it is
  // not. So the lines that can't be what they look like are looked for first.
  // From here on, a check runs only if what it needs was read: a second
  // mistake is reported with the first, but not what the first one causes,
  // which would send the author to a line that is right.
  const misplaced = findMisplacedLines(remainingLines, tableLineIdx).map((e) => ({ ...e, sourceLine: i + e.sourceLine! }));
  let hasColumnErrors = errors.length > 0 || misplaced.some((e) => e.code === 'bad-column');
  errors.push(...misplaced);

  if (tableLineIdx.length === 0) {
    if (misplaced.length > 0) return { ok: false, errors };
    return { ok: false, errors: [...errors, { code: 'bad-table', message: 'A table directive must hold exactly one table.' }] };
  }
  const firstTableLine = tableLineIdx[0]!;
  const lastTableLine = tableLineIdx[tableLineIdx.length - 1]!;
  const readableDelimiter = tableLineIdx.find((j) => isTableDelimiterLine(remainingLines[j] ?? ''));
  const delimiterIdx = readableDelimiter ?? tableLineIdx.find((j) => looksLikeDelimiter(remainingLines[j]!));
  if (delimiterIdx === undefined) {
    if (misplaced.length === 0) {
      errors.push({ code: 'bad-table', message: 'The table is missing the delimiter row under its header row, such as |--|--|.', sourceLine: i + firstTableLine });
    }
    return { ok: false, errors };
  }
  if (readableDelimiter === undefined) {
    errors.push({ code: 'bad-table', message: "This delimiter row can't be read. Between pipes, each cell holds two or more hyphens, with a colon at either end or none, and the row ends with a pipe.", sourceLine: i + delimiterIdx });
  } else if (delimiterIdx === firstTableLine && misplaced.length === 0) {
    errors.push({ code: 'bad-table', message: 'The table needs a header row above this delimiter row.', sourceLine: i + delimiterIdx });
  }

  // SPEC.md §3.1: "Every row has the same number of cells as the delimiter
  // row." Checked before anything reads a cell: one missing cell shifts every
  // cell after it into the wrong column, so any later error about that row
  // would describe the side effect, not the cause (#22 follow-up: a total row
  // with a missing cell only ever said `wrong-value`, and Recalculate had no
  // cell to write to).
  const delimiterCount = splitTableRow(remainingLines[delimiterIdx]!).cells.length;
  const rowCounts = tableLineIdx.filter((j) => j !== delimiterIdx).map((j) => splitTableRow(remainingLines[j]!).cells.length);
  // The delimiter row is the odd one out if every other row agrees on
  // another count, or if more of the rows and the column lines do than agree
  // with it.
  const columnLineCount = columns.length > 0 && !hasUnreadableColumn ? [columns.length] : [];
  const votesFor = (count: number): number => [delimiterCount, ...columnLineCount, ...rowCounts].filter((c) => c === count).length;
  const otherCount = rowCounts.find((c) => c !== delimiterCount && (votesFor(c) > votesFor(delimiterCount) || (rowCounts.length > 1 && rowCounts.every((o) => o === c))));
  const columnCount = otherCount ?? delimiterCount;
  if (otherCount !== undefined && readableDelimiter !== undefined) {
    const subject = rowCounts.every((c) => c === otherCount) ? 'every other row has' : 'most other rows have';
    errors.push({ code: 'bad-table', message: `The delimiter row has ${plural(delimiterCount, 'cell')}, but ${subject} ${otherCount}.`, sourceLine: i + delimiterIdx });
  }
  /** The lines of the rows whose cells can't be told apart. */
  const unreadableRows = new Set<number>();
  if (columns.length > 0 && columns.length !== columnCount && !hasUnreadableColumn && misplaced.length === 0) {
    hasColumnErrors = true;
    errors.push({
      code: 'bad-table',
      message: `There ${columns.length === 1 ? 'is 1 column line' : `are ${columns.length} column lines`}, but the table has ${plural(columnCount, 'column')}. Give every column a line, or none.`,
    });
  }
  for (const j of tableLineIdx) {
    if (j === delimiterIdx) continue;
    const { cells } = splitTableRow(remainingLines[j]!);
    const attrProblem = unreadableRowAttributes(remainingLines[j]!, cells);
    if (attrProblem !== null) {
      errors.push({ code: 'bad-table', message: attrProblem, sourceLine: i + j });
      unreadableRows.add(j);
      continue;
    }
    if (cells.length === columnCount) continue;
    const isHeader = j < delimiterIdx;
    const rowNumber = isHeader ? j - firstTableLine + 1 : j - delimiterIdx;
    const label = cells[0] ? ` ("${cells[0]}")` : '';
    unreadableRows.add(j);
    errors.push({
      code: 'bad-table',
      message: `${isHeader ? 'Header row' : 'Row'} ${rowNumber}${label} has ${plural(cells.length, 'cell')}, but the table has ${plural(columnCount, 'column')}.`,
      sourceLine: i + j,
    });
  }
  /** Whether every row was read, so that what depends on all of them can be checked. */
  const hasAllRows = misplaced.length === 0 && unreadableRows.size === 0;

  const headerLineIdx = tableLineIdx.filter((j) => j < delimiterIdx);
  for (const j of headerLineIdx) {
    const { attrs } = splitTableRow(remainingLines[j]!).rowAttrs;
    for (const key of ['name', 'is', 'for']) {
      if (attrs[key] !== undefined) {
        errors.push({ code: 'bad-table', message: `Header row ${j - firstTableLine + 1} can't have "${key}": only the rows below the delimiter row can.`, sourceLine: i + j });
      }
    }
  }
  const headerRows = headerLineIdx.map((j) => splitTableRow(remainingLines[j]!).cells);
  // Joins look at the rows above and below, so without all the rows nothing is said about them.
  const headerJoins = hasAllRows ? resolveJoins(headerRows, headerLineIdx.map((j) => i + j), errors) : new Map<string, JoinOwner>();

  // Real bug found 2026-12-27: `isTableDelimiterLine` only ever located the
  // delimiter row -- nothing read the alignment colons (`:--`/`--:`/`:-:`)
  // out of it, so every column rendered without a text-align, in effect
  // always left-aligned regardless of what the delimiter row said.
  const columnAlign: ColumnAlign[] = splitTableRow(remainingLines[delimiterIdx]!).cells.map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });

  const bodyRowLines = tableLineIdx.filter((j) => j > delimiterIdx);
  const rows: TableDataRow[] = bodyRowLines.map((j) => {
    const { cells, rowAttrs } = splitTableRow(remainingLines[j]!);
    const name = rowAttrs.attrs['name'] ?? null;
    const formula = rowAttrs.attrs['is'] ?? null;
    const forRaw = rowAttrs.attrs['for'];
    const forNames = forRaw === undefined ? null : forRaw.split(/\s+/).filter((s) => s.length > 0);
    // `remainingLines` is `lines.slice(i)` (the column-spec lines already
    // consumed) -- `i + j` maps back to the row's real index within the
    // `innerLines` `parseTableDirective` itself was given.
    return { cells, name, formula, for: forNames, id: rowAttrs.id ?? null, sourceLine: i + j };
  });
  const bodyJoins = hasAllRows
    ? resolveJoins(
        rows.map((r) => r.cells),
        rows.map((r) => r.sourceLine),
        errors,
      )
    : new Map<string, JoinOwner>();

  // `header-columns`: the directive's own attribute, not a column's. Bounded
  // by the table's actual physical width, not `columns.length` -- a table
  // may have no `:: column` lines at all and still have real columns.
  const headerColumnsRaw = directiveAttrs['header-columns'];
  let headerColumns = 0;
  if (headerColumnsRaw !== undefined) {
    const n = Number(headerColumnsRaw);
    if (!Number.isInteger(n) || n < 0 || n > columnCount) {
      errors.push({ code: 'bad-table', message: `"header-columns" must be a whole number from 0 to the number of columns (${columnCount}): "${headerColumnsRaw}".` });
    } else {
      headerColumns = n;
    }
  }

  // Caption: one paragraph, before the table or after it (outside the table-line range).
  const captionLines: string[] = [];
  let captionParagraphs = 0;
  let captionLine: number | null = null;
  let secondCaption = 0;
  let inParagraph = false;
  remainingLines.forEach((l, j) => {
    const text = j >= firstTableLine && j <= lastTableLine ? '' : l.trim();
    if (text === '') {
      inParagraph = false;
      return;
    }
    if (!inParagraph) captionParagraphs += 1;
    if (!inParagraph && captionParagraphs === 2) secondCaption = i + j;
    inParagraph = true;
    captionLine ??= i + j;
    captionLines.push(text);
  });
  if (captionParagraphs > 1 && misplaced.length === 0) {
    errors.push({ code: 'bad-table', message: 'A table has one caption: one paragraph, before the table or after it. This is a second one.', sourceLine: secondCaption });
  }
  const caption = captionLines.length > 0 ? captionLines.join(' ') : null;

  // 3. Row-name validity: no two rows share a name; no row has a column's name.
  const seenRowNames = new Set<string>();
  for (const row of rows) {
    if (row.name === null) continue;
    if (!ROW_NAME_RE.test(row.name)) {
      errors.push({ code: 'bad-table', message: `Row name "${row.name}" is invalid (must match [a-z][a-z0-9_]*).`, sourceLine: row.sourceLine });
    } else if (seenColumnNames.has(row.name)) {
      errors.push({ code: 'bad-table', message: `Row name "${row.name}" collides with a column name.`, sourceLine: row.sourceLine });
    } else if (seenRowNames.has(row.name)) {
      errors.push({ code: 'bad-table', message: `Duplicate row name "${row.name}".`, sourceLine: row.sourceLine });
    } else {
      seenRowNames.add(row.name);
    }
  }
  rows.forEach((row, rowIdx) => {
    if (row.formula === null && row.for === null) return;
    if (columns.length === 0) {
      errors.push({ code: 'bad-formula', message: 'A row has a formula only in a table directive with column lines.', sourceLine: row.sourceLine });
      return;
    }
    if (row.formula === null || row.for === null) {
      errors.push({ code: 'bad-formula', message: `Row ${row.sourceLine - i - delimiterIdx}: "is" and "for" must be given together.`, sourceLine: row.sourceLine });
      return;
    }
    const seenForNames = new Set<string>();
    for (const forName of row.for) {
      if (seenForNames.has(forName)) {
        errors.push({ code: 'bad-formula', message: `Row ${row.sourceLine - i - delimiterIdx}: "for" names "${forName}" more than once.`, sourceLine: row.sourceLine });
        continue;
      }
      seenForNames.add(forName);
      if (hasColumnErrors) continue; // the name it gives may be the one that couldn't be read.
      const colIdx = columns.findIndex((c) => c.name === forName);
      if (colIdx === -1 || columns[colIdx]!.type !== 'number') {
        errors.push({ code: 'bad-formula', message: `Row ${row.sourceLine - i - delimiterIdx}: "for" names "${forName}", but ${colIdx === -1 ? 'no column has that name' : 'it is not a number column: its column line needs type=number'}.`, sourceLine: row.sourceLine });
        continue;
      }
      if (bodyJoins.has(`${rowIdx}:${colIdx}`)) {
        errors.push({ code: 'bad-formula', message: `Row ${row.sourceLine - i - delimiterIdx}: "for" names "${forName}", whose cell in this row is joined to another.`, sourceLine: row.sourceLine });
      }
    }
  });

  // 4. Typed-cell literal validation -- skipped for a joined place, which
  // holds no text/number/date of its own (SPEC.md §3.5, "Types and formulas").
  if (columns.length === columnCount) {
    rows.forEach((row, rowIdx) => {
      if (unreadableRows.has(row.sourceLine - i)) return;
      columns.forEach((col, colIdx) => {
        if (!readableColumns[colIdx] || bodyJoins.has(`${rowIdx}:${colIdx}`)) return;
        const cell = row.cells[colIdx] ?? '';
        if (!hasAllRows && (cell === '<' || cell === '^')) return;
        const valid =
          col.type === 'number' ? isValidNumberCell(cell, col.decimals) : col.type === 'date' ? isValidDateCell(cell) : true;
        if (!valid) {
          errors.push({ code: 'bad-cell', message: `Row ${row.sourceLine - i - delimiterIdx}, column "${col.name ?? colIdx + 1}": "${cell}" is not a valid ${col.type} cell.`, sourceLine: row.sourceLine });
        }
      });
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: { columns, headerRows, headerColumns, rows, caption, headerLines: headerLineIdx.map((j) => i + j), captionLine, headerJoins, bodyJoins, columnAlign } };
}

/** Builds a FormulaTableModel backed by a ParsedTable's exact cell values. */
function buildModel(table: ParsedTable): FormulaTableModel {
  const colIndexByName = new Map(table.columns.map((c, idx) => [c.name, idx] as const).filter(([name]) => name !== null));
  const rowIndexByName = new Map<string, number>();
  table.rows.forEach((r, idx) => {
    if (r.name) rowIndexByName.set(r.name, idx);
  });
  const rowsWithOwnFormula = new Set<number>();
  table.rows.forEach((r, idx) => {
    if (r.formula !== null) rowsWithOwnFormula.add(idx);
  });

  return {
    // SPEC.md §3.5: a cell a formula names "must be in a number column". A
    // text column counted as one the table has, but with no value, so
    // Recalculate emptied the formula's cell.
    hasColumn: (name) => {
      const idx = colIndexByName.get(name);
      return idx !== undefined && table.columns[idx]!.type === 'number';
    },
    getRowIndexByName: (name) => rowIndexByName.get(name) ?? null,
    rowCount: table.rows.length,
    rowsWithOwnFormula,
    getCellValue(columnName, rowIndex) {
      const colIdx = colIndexByName.get(columnName);
      const col = colIdx === undefined ? undefined : table.columns[colIdx];
      if (!col || col.type !== 'number') return null;
      // A joined place holds no number of its own -- a formula reads it as
      // empty, never through to its owner (SPEC.md §3.5, "Types and
      // formulas"), so this deliberately does NOT resolve table.bodyJoins.
      if (table.bodyJoins.has(`${rowIndex}:${colIdx}`)) return null;
      const text = table.rows[rowIndex]?.cells[colIdx!] ?? '';
      return parseNumberCellExact(text, col.decimals);
    },
  };
}

/** One (row, column) place in a table whose value a formula governs -- a column's own `is=`, or a row's own trailing `is=`/`for=` naming that column (SPEC.md §3.5: "The row's `for` attribute names the columns the formula is about" -- not every number column of the row, as PMD 0.1 read it before `for` existed). Shared by `checkTableFormulas` (checks each one against its stored value) and `resolveTableFormulas` (works them out in dependency order, for PMD-Tools#22's Recalculate). */
interface FormulaCell {
  readonly rowIdx: number;
  readonly colIdx: number;
  /** Null for an unnamed column -- it still checks/resolves a column formula of its own (SPEC.md §3.5: column attributes, `name` included, are all optional), it just can't be the target of another cell's by-name reference, and a row's `for` can never name it. */
  readonly colName: string | null;
  readonly decimals: number;
  readonly kind: 'row' | 'column';
  readonly formulaSource: string;
}

function listFormulaCells(table: ParsedTable): FormulaCell[] {
  const cells: FormulaCell[] = [];
  table.rows.forEach((row, rowIdx) => {
    table.columns.forEach((col, colIdx) => {
      if (col.type !== 'number') return;
      if (table.bodyJoins.has(`${rowIdx}:${colIdx}`)) return; // a joined place is never checked against a formula.
      // An unnamed column can never be named by a row's "for" -- only its
      // own column formula can apply to it.
      const rowHasOwnFormula = col.name !== null && row.formula !== null && (row.for?.includes(col.name) ?? false);
      const formulaSource = rowHasOwnFormula ? row.formula : col.formula;
      if (formulaSource === null) return;
      cells.push({ rowIdx, colIdx, colName: col.name, decimals: col.decimals, kind: rowHasOwnFormula ? 'row' : 'column', formulaSource });
    });
  });
  return cells;
}

/**
 * Checks every formula-bearing number cell against its stored value, per
 * SPEC.md §3.5/§4: a formula is a *claim* about the stored number, which a
 * checker confirms -- not something the cell's displayed value is computed
 * from. Deliberately a single pass against whatever is currently stored --
 * see `resolveTableFormulas` for the dependency-order version PMD-Tools#22's
 * Recalculate actually rewrites cells from.
 */
export function checkTableFormulas(table: ParsedTable): TableError[] {
  const errors: TableError[] = [];
  const model = buildModel(table);

  for (const cell of listFormulaCells(table)) {
    const sourceLine = table.rows[cell.rowIdx]?.sourceLine;
    const cellText = table.rows[cell.rowIdx]?.cells[cell.colIdx] ?? '';
    const label = cell.colName !== null ? `column "${cell.colName}"` : `column ${cell.colIdx + 1}`;
    const parsed = parseFormula(cell.formulaSource);
    if (!parsed.ok) {
      errors.push({ code: 'bad-formula', message: `Row ${cell.rowIdx + 1}, ${label}: formula "${cell.formulaSource}" ${parsed.reason}`, sourceLine });
      continue;
    }
    const evalResult = evaluateFormula(parsed.value, {
      model,
      kind: cell.kind,
      checkedColumn: cell.colName ?? '',
      checkedRow: cell.rowIdx,
    });
    if (!evalResult.ok) {
      errors.push({ code: 'bad-formula', message: `Row ${cell.rowIdx + 1}, ${label}: ${evalResult.reason}`, sourceLine });
      continue;
    }
    if (evalResult.value === null) {
      if (cellText !== '') {
        errors.push({
          code: 'wrong-value',
          message: `Row ${cell.rowIdx + 1}, ${label}: formula has no value, so the cell must be empty.`,
          sourceLine,
          rowIdx: cell.rowIdx,
          colIdx: cell.colIdx,
          colName: cell.colName ?? undefined,
          expected: '',
        });
      }
      continue;
    }
    const expected = formatFixed(evalResult.value, cell.decimals);
    if (expected === null) {
      errors.push({ code: 'bad-formula', message: `Row ${cell.rowIdx + 1}, ${label}: formula's value exceeds the formula bound.`, sourceLine });
      continue;
    }
    if (expected !== cellText) {
      errors.push({
        code: 'wrong-value',
        message: `Row ${cell.rowIdx + 1}, ${label}: cell holds "${cellText}" but its formula gives "${expected}".`,
        sourceLine,
        rowIdx: cell.rowIdx,
        colIdx: cell.colIdx,
        colName: cell.colName ?? undefined,
        expected,
      });
    }
  }

  return errors;
}

/** `base`, except `getCellValue` answers from `overlay` first when it has an entry for that exact (row, column) -- used to resolve a formula cell against already-resolved formula cells' fresh values instead of their possibly-stale stored text. */
function withOverlay(base: FormulaTableModel, overlay: ReadonlyMap<string, EvalValue>): FormulaTableModel {
  return {
    hasColumn: base.hasColumn,
    getRowIndexByName: base.getRowIndexByName,
    rowCount: base.rowCount,
    rowsWithOwnFormula: base.rowsWithOwnFormula,
    getCellValue(columnName, rowIndex) {
      const key = `${rowIndex}:${columnName}`;
      return overlay.has(key) ? overlay.get(key)! : base.getCellValue(columnName, rowIndex);
    },
  };
}

export interface ResolvedFormulaCell {
  readonly rowIdx: number;
  readonly colIdx: number;
  /** Null for an unnamed column's own formula (SPEC.md §3.5: column attributes, `name` included, are all optional). */
  readonly colName: string | null;
  /** Formatted exactly as it should appear in the cell; empty string means the cell should hold nothing ("no value"). */
  readonly expected: string;
}

export type ResolveTableFormulasResult =
  | { readonly ok: true; readonly cells: readonly ResolvedFormulaCell[] }
  /** A real circular reference among formula cells (PMD-Tools#22), where at
   * least one cell in the cycle, or depending on it, does not already match
   * what its own formula gives from the cycle's current stored values --
   * there is no way to say what it should hold instead. */
  | { readonly ok: false };

/**
 * Works out every formula-bearing cell's real value in dependency order --
 * a formula that reads another formula's own cell (SPEC.md §3.5's
 * `name@row`, `above`, or a plain same-row/same-column reference) resolves
 * against that cell's freshly-computed value, not whatever it still has
 * stored. Unlike `checkTableFormulas`, this is for PMD-Tools#22's
 * Recalculate to know what to rewrite a stale cell to -- not a validity
 * check (a formula that fails to parse or to evaluate is simply left out of
 * the result; that's `bad-formula`'s own job to report, not this one's).
 *
 * Cells with no formula-to-formula dependency at all resolve immediately.
 * A cell waiting on another formula cell resolves once that one has. Any
 * cell that can never be resolved this way -- because it, directly or
 * transitively, depends on itself -- is a real cycle. If every cell in
 * that cycle already matches what its own formula gives from the cycle's
 * current stored values (nothing to fix there), it's simply left out of
 * the result, same as a formula that doesn't parse. Only if a cell in the
 * cycle, or one reading from it, is actually wrong does this return
 * `{ ok: false }` -- there is no well-defined value to offer instead, and
 * (by `recalculateBodyText`'s own contract) nothing gets changed.
 */
export function resolveTableFormulas(table: ParsedTable): ResolveTableFormulasResult {
  const baseModel = buildModel(table);
  const formulaCells = listFormulaCells(table);

  // Identity key (unique per formula cell, named or not) vs. the model's
  // own by-name addressing: colIdx is always unique, but colName is null
  // for an unnamed column (and SPEC.md §3.5 allows more than one in the
  // same table), so `${rowIdx}:${colName}` would collide across them if
  // used as the identity key here.
  const identityKey = (cell: FormulaCell) => `${cell.rowIdx}:${cell.colIdx}`;

  const parsedByKey = new Map<string, { readonly cell: FormulaCell; readonly ast: FormulaNode }>();
  const identityByNameKey = new Map<string, string>();
  for (const cell of formulaCells) {
    const parsed = parseFormula(cell.formulaSource);
    if (!parsed.ok) continue;
    const key = identityKey(cell);
    parsedByKey.set(key, { cell, ast: parsed.value });
    if (cell.colName !== null) identityByNameKey.set(`${cell.rowIdx}:${cell.colName}`, key);
  }

  const deps = new Map<string, Set<string>>();
  for (const [key, { cell, ast }] of parsedByKey) {
    const ctx: EvalContext = { model: baseModel, kind: cell.kind, checkedColumn: cell.colName ?? '', checkedRow: cell.rowIdx };
    const refs = collectFormulaDependencies(ast, ctx);
    const edges = new Set<string>();
    if (refs !== null) {
      for (const ref of refs) {
        const depKey = identityByNameKey.get(`${ref.row}:${ref.column}`);
        if (depKey !== undefined) edges.add(depKey);
      }
    }
    deps.set(key, edges);
  }

  // Repeatedly resolve every cell whose formula-cell dependencies have all
  // already resolved, until no more progress can be made. What's left is
  // exactly the cycle(s) plus anything depending on one -- no pass cap:
  // this is bounded by the graph's own real depth, not a fixed count.
  //
  // `overlay` is keyed by name (the shape `FormulaTableModel.getCellValue`
  // itself takes), so only named cells are ever written into it -- an
  // unnamed column can't be referenced by another cell's formula anyway
  // (there's no name to address it by), so it never needs to be read back
  // out of the model. `resultsByIdentity` tracks every resolved cell,
  // named or not, for the final output and the cycle check below.
  const overlay = new Map<string, EvalValue>();
  const resultsByIdentity = new Map<string, EvalValue>();
  const remaining = new Set(parsedByKey.keys());
  let progressed = true;
  while (progressed && remaining.size > 0) {
    progressed = false;
    for (const key of [...remaining]) {
      if ([...deps.get(key)!].some((d) => remaining.has(d))) continue;
      const { cell, ast } = parsedByKey.get(key)!;
      const model = withOverlay(baseModel, overlay);
      const evalResult = evaluateFormula(ast, { model, kind: cell.kind, checkedColumn: cell.colName ?? '', checkedRow: cell.rowIdx });
      if (evalResult.ok) {
        // SPEC.md §3.5: "A formula reads the numbers as the cells hold
        // them" -- round to the column's own decimals before a later
        // formula in the chain reads this cell, not the unrounded result.
        const text = evalResult.value === null ? '' : formatFixed(evalResult.value, cell.decimals);
        if (text !== null) {
          const parsedValue = parseNumberCellExact(text, cell.decimals);
          resultsByIdentity.set(key, parsedValue);
          if (cell.colName !== null) overlay.set(`${cell.rowIdx}:${cell.colName}`, parsedValue);
        }
      }
      remaining.delete(key);
      progressed = true;
    }
  }

  // The stuck set (real cycles and anything feeding from one): checked
  // against the fully-settled overlay plus raw fallback -- the most
  // accurate picture available -- for whether it's actually stale, since a
  // cycle that already matches its own current stored values has nothing
  // to fix and is not an error.
  for (const key of remaining) {
    const { cell, ast } = parsedByKey.get(key)!;
    const model = withOverlay(baseModel, overlay);
    const evalResult = evaluateFormula(ast, { model, kind: cell.kind, checkedColumn: cell.colName ?? '', checkedRow: cell.rowIdx });
    if (!evalResult.ok) continue; // bad-formula is a separate concern, not this cycle's own staleness.
    const cellText = table.rows[cell.rowIdx]?.cells[cell.colIdx] ?? '';
    const expected = evalResult.value === null ? '' : formatFixed(evalResult.value, cell.decimals);
    if (expected !== null && expected !== cellText) {
      return { ok: false };
    }
  }

  const resolved: ResolvedFormulaCell[] = [];
  for (const [key, value] of resultsByIdentity) {
    const { cell } = parsedByKey.get(key)!;
    const expected = value === null ? '' : formatFixed(value, cell.decimals);
    if (expected === null) continue; // formula's value exceeds the formula bound -- bad-formula's own concern.
    resolved.push({ rowIdx: cell.rowIdx, colIdx: cell.colIdx, colName: cell.colName, expected });
  }
  return { ok: true, cells: resolved };
}

/**
 * Which header cells, read in order, are the headers of a given body cell
 * -- the WCAG 1.3.1 "Info and Relationships" rule proposed against this
 * project's upstream spec (`portable-markdown/spec#11`), implemented here
 * to verify it against a real table rather than only reading source.
 *
 * - **Column headers:** a header-row cell is a header of every cell below
 *   it that shares a column with it, including header cells in lower
 *   header rows.
 * - **Row headers:** a header-column cell, below the delimiter row, is a
 *   header of every cell of the rows it takes that is in a later column.
 * - **Order:** column headers from the first header row down, then row
 *   headers from the first header column on.
 * - **The corner:** a cell in both a header row and a header column is a
 *   column header only.
 */
export function headersOfCell(table: ParsedTable, bodyRow: number, bodyCol: number): readonly string[] {
  const owner = table.bodyJoins.get(`${bodyRow}:${bodyCol}`) ?? { ownerRow: bodyRow, ownerCol: bodyCol };
  const headers: string[] = [];

  // Column headers: every column this cell's own span actually occupies
  // (SPEC.md §3.5's "no figures" spans two columns -- both Net and VAT are
  // its headers), walking every header row and resolving each column's own
  // join (a header cell can itself be joined, e.g. "Region" spans two rows).
  const colSpan = colSpanOf(table.bodyJoins, owner.ownerRow, owner.ownerCol);
  for (let col = owner.ownerCol; col < owner.ownerCol + colSpan; col += 1) {
    for (let hr = 0; hr < table.headerRows.length; hr += 1) {
      const headerOwner = table.headerJoins.get(`${hr}:${col}`) ?? { ownerRow: hr, ownerCol: col };
      const text = table.headerRows[headerOwner.ownerRow]?.[headerOwner.ownerCol];
      if (text !== undefined && !headers.includes(text)) headers.push(text);
    }
  }

  // The corner ("Region" in the example: a cell in both a header row and a
  // header column) governs that cell's OWN scope when rendering a header
  // cell -- not relevant here, since `bodyRow`/`bodyCol` always address a
  // data cell below the delimiter row, never a header cell itself.

  // Row headers: every header-column cell in this row that is in an
  // earlier column than this cell.
  for (let hc = 0; hc < table.headerColumns; hc += 1) {
    if (hc >= owner.ownerCol) break;
    const rowOwner = table.bodyJoins.get(`${owner.ownerRow}:${hc}`) ?? { ownerRow: owner.ownerRow, ownerCol: hc };
    const text = table.rows[rowOwner.ownerRow]?.cells[rowOwner.ownerCol];
    if (text !== undefined && text !== '' && !headers.includes(text)) headers.push(text);
  }

  return headers;
}
