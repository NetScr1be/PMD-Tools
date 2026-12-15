/**
 * @module @pmd-tools/core/table/parse
 *
 * Real `table`/`column` directive parsing and validity checking per
 * `SPEC.md` §3.5/§4 -- no joined cells (`<`/`^`) or `header-columns` yet
 * (tracked separately; the common case of an ordinary typed/formula
 * table, as in the spec's own worked example, doesn't need them).
 */

import { formatFixed, type Rational } from '../formula/rational.js';
import { evaluateFormula, type FormulaTableModel } from '../formula/evaluate.js';
import { parseFormula } from '../formula/grammar.js';
import { isValidDateCell, isValidNumberCell, parseNumberCellExact } from './cells.js';
import { isTableDelimiterLine, parseAttributes, splitTableRow } from '../render/markdown.js';

const COLUMN_NAME_RE = /^[a-z][a-z0-9_]*$/;
const ROW_NAME_RE = /^[a-z][a-z0-9_]*$/;

export type TableErrorCode = 'bad-table' | 'bad-column' | 'bad-cell' | 'bad-formula' | 'wrong-value';

export interface TableError {
  readonly code: TableErrorCode;
  readonly message: string;
}

export interface ColumnSpec {
  readonly name: string;
  readonly type: 'text' | 'number' | 'date';
  readonly decimals: number;
  readonly unit: string | null;
  readonly formula: string | null;
}

export interface TableDataRow {
  readonly cells: readonly string[];
  readonly name: string | null;
  readonly formula: string | null;
}

export interface ParsedTable {
  readonly columns: ColumnSpec[];
  readonly headerRow: readonly string[] | null;
  readonly rows: TableDataRow[];
  readonly caption: string | null;
}

/**
 * Splits a `table` directive's inner lines into `column` lines, the one
 * pipe-table, and an optional caption paragraph (before or after it).
 * Returns `null` ("does not hold what this section says", `bad-table`)
 * if there isn't exactly one table, matching SPEC.md §3.5's ordering
 * rule: columns, then table, then caption.
 */
export function parseTableDirective(innerLines: readonly string[]): { ok: true; value: ParsedTable } | { ok: false; errors: TableError[] } {
  const errors: TableError[] = [];
  const columns: ColumnSpec[] = [];
  const seenColumnNames = new Set<string>();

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
    if (!colMatch) break;
    const attrs = parseAttributes(colMatch[1] ?? '');
    const name = attrs.attrs['name'];
    if (!name || !COLUMN_NAME_RE.test(name)) {
      errors.push({ code: 'bad-column', message: `Column has no valid "name" (must match [a-z][a-z0-9_]*): "${trimmed}".` });
    } else if (seenColumnNames.has(name)) {
      errors.push({ code: 'bad-column', message: `Duplicate column name "${name}".` });
    } else {
      seenColumnNames.add(name);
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
    columns.push({ name: name ?? `__invalid_${columns.length}`, type, decimals, unit, formula });
    i += 1;
  }

  // 2. Exactly one pipe table: header row, delimiter row, body rows.
  const remainingLines = lines.slice(i);
  const tableLineIdx: number[] = [];
  for (let j = 0; j < remainingLines.length; j += 1) {
    if ((remainingLines[j] ?? '').trim().startsWith('|')) tableLineIdx.push(j);
  }
  if (tableLineIdx.length < 2) {
    return { ok: false, errors: [...errors, { code: 'bad-table', message: 'A table directive must hold exactly one table.' }] };
  }
  const firstTableLine = tableLineIdx[0]!;
  const delimiterIdx = tableLineIdx.find((j) => isTableDelimiterLine(remainingLines[j] ?? ''));
  if (delimiterIdx === undefined || delimiterIdx === firstTableLine) {
    return { ok: false, errors: [...errors, { code: 'bad-table', message: 'Table is missing its header delimiter row.' }] };
  }

  const headerRow = splitTableRow(remainingLines[firstTableLine]!).cells;
  const bodyRowLines = tableLineIdx.filter((j) => j > delimiterIdx);
  const rows: TableDataRow[] = bodyRowLines.map((j) => {
    const { cells, rowAttrs } = splitTableRow(remainingLines[j]!);
    const name = rowAttrs.attrs['name'] ?? null;
    const formula = rowAttrs.attrs['is'] ?? null;
    return { cells, name, formula };
  });

  // Caption: one paragraph, before the table or after it (outside the table-line range).
  const captionLines = remainingLines
    .filter((_l, j) => j < firstTableLine || j > bodyRowLines[bodyRowLines.length - 1]!)
    .map((l) => l.trim())
    .filter((l) => l !== '');
  const caption = captionLines.length > 0 ? captionLines.join(' ') : null;

  // 3. Row-name validity: no two rows share a name; no row has a column's name.
  const seenRowNames = new Set<string>();
  for (const row of rows) {
    if (row.name === null) continue;
    if (!ROW_NAME_RE.test(row.name)) {
      errors.push({ code: 'bad-table', message: `Row name "${row.name}" is invalid (must match [a-z][a-z0-9_]*).` });
    } else if (seenColumnNames.has(row.name)) {
      errors.push({ code: 'bad-table', message: `Row name "${row.name}" collides with a column name.` });
    } else if (seenRowNames.has(row.name)) {
      errors.push({ code: 'bad-table', message: `Duplicate row name "${row.name}".` });
    } else {
      seenRowNames.add(row.name);
    }
  }
  for (const row of rows) {
    if (row.formula !== null && columns.length === 0) {
      errors.push({ code: 'bad-formula', message: 'A row has a formula only in a table directive with column lines.' });
    }
  }

  // 4. Typed-cell literal validation.
  if (columns.length > 0) {
    rows.forEach((row, rowIdx) => {
      columns.forEach((col, colIdx) => {
        const cell = row.cells[colIdx] ?? '';
        const valid =
          col.type === 'number' ? isValidNumberCell(cell, col.decimals) : col.type === 'date' ? isValidDateCell(cell) : true;
        if (!valid) {
          errors.push({ code: 'bad-cell', message: `Row ${rowIdx + 1}, column "${col.name}": "${cell}" is not a valid ${col.type} cell.` });
        }
      });
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: { columns, headerRow, rows, caption } };
}

/** Builds a FormulaTableModel backed by a ParsedTable's exact cell values. */
function buildModel(table: ParsedTable): FormulaTableModel {
  const colIndexByName = new Map(table.columns.map((c, idx) => [c.name, idx] as const));
  const rowIndexByName = new Map<string, number>();
  table.rows.forEach((r, idx) => {
    if (r.name) rowIndexByName.set(r.name, idx);
  });
  const rowsWithOwnFormula = new Set<number>();
  table.rows.forEach((r, idx) => {
    if (r.formula !== null) rowsWithOwnFormula.add(idx);
  });

  return {
    hasColumn: (name) => colIndexByName.has(name),
    getRowIndexByName: (name) => rowIndexByName.get(name) ?? null,
    rowCount: table.rows.length,
    rowsWithOwnFormula,
    getCellValue(columnName, rowIndex) {
      const colIdx = colIndexByName.get(columnName);
      const col = colIdx === undefined ? undefined : table.columns[colIdx];
      if (!col || col.type !== 'number') return null;
      const text = table.rows[rowIndex]?.cells[colIdx!] ?? '';
      const exact = parseNumberCellExact(text, col.decimals);
      return exact as Rational | null;
    },
  };
}

/**
 * Checks every formula-bearing number cell against its stored value, per
 * SPEC.md §3.5/§4: a formula is a *claim* about the stored number, which a
 * checker confirms -- not something the cell's displayed value is computed
 * from.
 */
export function checkTableFormulas(table: ParsedTable): TableError[] {
  const errors: TableError[] = [];
  const model = buildModel(table);

  table.rows.forEach((row, rowIdx) => {
    table.columns.forEach((col, colIdx) => {
      if (col.type !== 'number') return;
      const cellText = row.cells[colIdx] ?? '';
      const rowHasOwnFormula = row.formula !== null;
      const formulaSource = rowHasOwnFormula ? row.formula : col.formula;
      if (formulaSource === null) return;
      if (rowHasOwnFormula && cellText === '') return; // row formula only checks non-empty cells.

      const parsed = parseFormula(formulaSource);
      if (!parsed.ok) {
        errors.push({ code: 'bad-formula', message: `Row ${rowIdx + 1}, column "${col.name}": formula "${formulaSource}" ${parsed.reason}` });
        return;
      }
      const evalResult = evaluateFormula(parsed.value, {
        model,
        kind: rowHasOwnFormula ? 'row' : 'column',
        checkedColumn: col.name,
        checkedRow: rowIdx,
      });
      if (!evalResult.ok) {
        errors.push({ code: 'bad-formula', message: `Row ${rowIdx + 1}, column "${col.name}": ${evalResult.reason}` });
        return;
      }
      if (evalResult.value === null) {
        if (cellText !== '') {
          errors.push({ code: 'wrong-value', message: `Row ${rowIdx + 1}, column "${col.name}": formula has no value, so the cell must be empty.` });
        }
        return;
      }
      const expected = formatFixed(evalResult.value, col.decimals);
      if (expected === null) {
        errors.push({ code: 'bad-formula', message: `Row ${rowIdx + 1}, column "${col.name}": formula's value exceeds the formula bound.` });
        return;
      }
      if (expected !== cellText) {
        errors.push({
          code: 'wrong-value',
          message: `Row ${rowIdx + 1}, column "${col.name}": cell holds "${cellText}" but its formula gives "${expected}".`,
        });
      }
    });
  });

  return errors;
}
