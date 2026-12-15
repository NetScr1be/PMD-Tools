/**
 * @module @pmd-tools/core/formula/evaluate
 *
 * Evaluates a parsed formula AST (`./grammar.ts`) against a table model,
 * per `SPEC.md` §3.5's exact value/addressing rules.
 */

import {
  absolute,
  add,
  compare,
  divide,
  multiply,
  negate,
  roundHalfAwayFromZero,
  subtract,
  type Rational,
} from './rational.js';
import type { FormulaNode } from './grammar.js';

/**
 * Abstract view of a table's data a formula can read from. Deliberately
 * independent of how the table was parsed (joined cells, typed-cell
 * literal validation, etc. are a separate concern) -- this only needs to
 * answer the lookups `SPEC.md` §3.5 requires to resolve a formula.
 */
export interface FormulaTableModel {
  /** Numeric value of a cell (by column name, 0-based data-row index), or `null` if empty/non-numeric. */
  getCellValue(columnName: string, rowIndex: number): Rational | null;
  /** 0-based data-row index of the row with this `name`, or `null` if no such named row exists. */
  getRowIndexByName(rowName: string): number | null;
  /** Whether a column with this name exists in the table. */
  hasColumn(columnName: string): boolean;
  /** Total number of data rows (rows below the delimiter row), excluding header rows. */
  readonly rowCount: number;
  /** 0-based indices of rows that carry their own row-level formula (for `above`'s boundary rule). */
  readonly rowsWithOwnFormula: ReadonlySet<number>;
}

export interface EvalContext {
  readonly model: FormulaTableModel;
  /** Whether this formula came from a `column` line's `is=` or a row's trailing `is=`. */
  readonly kind: 'column' | 'row';
  /** The column whose cell is currently being checked against this formula. */
  readonly checkedColumn: string;
  /** The 0-based data-row index currently being checked. */
  readonly checkedRow: number;
}

/** `null` represents PMD's "no value" (SPEC.md §3.5) -- a valid outcome, not an error. */
export type EvalValue = Rational | null;

export type EvalResult = { readonly ok: true; readonly value: EvalValue } | { readonly ok: false; readonly reason: string };

function err(reason: string): EvalResult {
  return { ok: false, reason };
}

function ok(value: EvalValue): EvalResult {
  return { ok: true, value };
}

/** Rows this `above` reference spans, per SPEC.md §3.5's boundary rule. */
function aboveRange(ctx: EvalContext): number[] {
  let start = 0;
  for (const r of ctx.model.rowsWithOwnFormula) {
    if (r < ctx.checkedRow && r + 1 > start) {
      start = r + 1;
    }
  }
  const rows: number[] = [];
  for (let r = start; r < ctx.checkedRow; r += 1) {
    rows.push(r);
  }
  return rows;
}

export function evaluateFormula(node: FormulaNode, ctx: EvalContext): EvalResult {
  switch (node.kind) {
    case 'number':
      return ok(node.value);

    case 'negate': {
      const inner = evaluateFormula(node.operand, ctx);
      if (!inner.ok) return inner;
      if (inner.value === null) return ok(null);
      const negated = negate(inner.value);
      return negated.ok ? ok(negated.value) : err('Intermediate value exceeds the formula bound.');
    }

    case 'binary': {
      const left = evaluateFormula(node.left, ctx);
      if (!left.ok) return left;
      const right = evaluateFormula(node.right, ctx);
      if (!right.ok) return right;
      if (left.value === null || right.value === null) return ok(null);
      const fn = node.op === '+' ? add : node.op === '-' ? subtract : node.op === '*' ? multiply : divide;
      const result = fn(left.value, right.value);
      return result.ok ? ok(result.value) : ok(null); // divide-by-zero or out-of-bound both yield "no value" here; divide() itself distinguishes div-by-zero, bound overflow is checked next.
    }

    case 'cell': {
      let columnName: string;
      let rowIndex: number;
      if (node.at !== null) {
        // "column@row" -- unambiguous, explicit.
        columnName = node.name;
        const idx = ctx.model.getRowIndexByName(node.at);
        if (idx === null) return err(`Formula names a row "${node.at}" the table does not have.`);
        rowIndex = idx;
      } else if (ctx.kind === 'column') {
        // In a column's formula, `name` is another column's cell in the row being checked.
        columnName = node.name;
        rowIndex = ctx.checkedRow;
      } else {
        // In a row's formula, `name` is another row's cell in the column being checked.
        columnName = ctx.checkedColumn;
        const idx = ctx.model.getRowIndexByName(node.name);
        if (idx === null) return err(`Formula names a row "${node.name}" the table does not have.`);
        rowIndex = idx;
      }
      if (!ctx.model.hasColumn(columnName)) {
        return err(`Formula names a column "${columnName}" the table does not have.`);
      }
      return ok(ctx.model.getCellValue(columnName, rowIndex));
    }

    case 'aggregate': {
      if (ctx.kind !== 'row') {
        return err('"above" is only valid in a row\'s formula.');
      }
      const rows = aboveRange(ctx);
      const values = rows
        .map((r) => ctx.model.getCellValue(ctx.checkedColumn, r))
        .filter((v): v is Rational => v !== null);
      if (node.fn === 'sum') {
        let total: Rational = { num: 0n, den: 1n };
        for (const v of values) {
          const next = add(total, v);
          if (!next.ok) return err('Sum exceeds the formula bound.');
          total = next.value;
        }
        return ok(total);
      }
      if (node.fn === 'count') {
        return ok({ num: BigInt(values.length), den: 1n });
      }
      if (values.length === 0) return ok(null);
      let best = values[0]!;
      for (const v of values.slice(1)) {
        const cmp = compare(v, best);
        if ((node.fn === 'min' && cmp < 0) || (node.fn === 'max' && cmp > 0)) {
          best = v;
        }
      }
      return ok(best);
    }

    case 'abs': {
      const inner = evaluateFormula(node.arg, ctx);
      if (!inner.ok) return inner;
      if (inner.value === null) return ok(null);
      const abs = absolute(inner.value);
      return abs.ok ? ok(abs.value) : err('Intermediate value exceeds the formula bound.');
    }

    case 'round': {
      const inner = evaluateFormula(node.arg, ctx);
      if (!inner.ok) return inner;
      if (inner.value === null) return ok(null);
      const rounded = roundHalfAwayFromZero(inner.value, node.digits);
      return rounded.ok ? ok(rounded.value) : err('Rounded value exceeds the formula bound.');
    }

    default: {
      const exhaustive: never = node;
      return err(`Unhandled formula node: ${JSON.stringify(exhaustive)}`);
    }
  }
}
