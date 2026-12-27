import { describe, expect, it } from 'vitest';
import { parseFormula } from '../src/formula/grammar.js';
import { evaluateFormula, type FormulaTableModel } from '../src/formula/evaluate.js';
import { formatFixed, parseNumberLiteral } from '../src/formula/rational.js';

/**
 * Reproduces the exact worked example from SPEC.md §3.5 verbatim:
 *
 *   | Item      | Qty | Unit price | Net     |
 *   | Paper, A4 | 12  | 4.50       | 54.00   |
 *   | Toner     | 20  | 61.90      | 1238.00 |
 *   | Subtotal  |     |            | 1292.00 | {name=subtotal is="sum(above)"}
 *   | VAT 22%   |     |            | 284.24  | {name=vat is="round(subtotal * 0.22, 2)"}
 *   | Total     |     |            | 1576.24 | {is="subtotal + vat"}
 *
 * net's column formula: is="qty * price"
 * net column: decimals=2
 */
function buildInvoiceModel(): FormulaTableModel {
  const qty = [12n, 20n, null, null, null];
  const price = ['4.50', '61.90', null, null, null];
  const rowNames: Record<string, number> = { subtotal: 2, vat: 3 };

  const num = (n: bigint): { num: bigint; den: bigint } => ({ num: n, den: 1n });
  const price0 = parseNumberLiteral(price[0]!);
  const price1 = parseNumberLiteral(price[1]!);
  if (!price0.ok || !price1.ok) throw new Error('fixture setup failed');

  return {
    hasColumn: (name) => ['item', 'qty', 'price', 'net'].includes(name),
    getRowIndexByName: (name) => rowNames[name] ?? null,
    rowCount: 5,
    rowsWithOwnFormula: new Set([2, 3, 4]),
    getCellValue(columnName, rowIndex) {
      if (columnName === 'qty') {
        const v = qty[rowIndex];
        return v === null ? null : num(v);
      }
      if (columnName === 'price') {
        if (rowIndex === 0) return price0.value;
        if (rowIndex === 1) return price1.value;
        return null;
      }
      return null; // 'net' and 'item' are never read as formula inputs in this example.
    },
  };
}

describe('PMD 0.1 table formula grammar & evaluation (SPEC.md §3.5)', () => {
  it('reproduces the exact worked invoice example from the spec', () => {
    const model = buildInvoiceModel();

    // net's column formula: qty * price, for the two order-line rows.
    const netFormula = parseFormula('qty * price');
    expect(netFormula.ok).toBe(true);
    if (!netFormula.ok) return;

    const row0 = evaluateFormula(netFormula.value, { model, kind: 'column', checkedColumn: 'net', checkedRow: 0 });
    const row1 = evaluateFormula(netFormula.value, { model, kind: 'column', checkedColumn: 'net', checkedRow: 1 });
    expect(row0.ok && row0.value && formatFixed(row0.value, 2)).toBe('54.00');
    expect(row1.ok && row1.value && formatFixed(row1.value, 2)).toBe('1238.00');

    // subtotal row formula: sum(above) -- in the net column, for row 2.
    const subtotalFormula = parseFormula('sum(above)');
    expect(subtotalFormula.ok).toBe(true);
    if (!subtotalFormula.ok) return;
    const modelWithNet: FormulaTableModel = {
      ...model,
      getCellValue(columnName, rowIndex) {
        if (columnName === 'net') {
          if (rowIndex === 0) return { num: 5400n, den: 100n };
          if (rowIndex === 1) return { num: 123800n, den: 100n };
        }
        return model.getCellValue(columnName, rowIndex);
      },
    };
    const subtotal = evaluateFormula(subtotalFormula.value, {
      model: modelWithNet,
      kind: 'row',
      checkedColumn: 'net',
      checkedRow: 2,
    });
    expect(subtotal.ok && subtotal.value && formatFixed(subtotal.value, 2)).toBe('1292.00');

    // vat row formula: round(subtotal * 0.22, 2) -- named-row reference, in the net column.
    const vatFormula = parseFormula('round(subtotal * 0.22, 2)');
    expect(vatFormula.ok).toBe(true);
    if (!vatFormula.ok) return;
    const modelWithSubtotal: FormulaTableModel = {
      ...modelWithNet,
      getCellValue(columnName, rowIndex) {
        if (columnName === 'net' && rowIndex === 2) return { num: 129200n, den: 100n };
        return modelWithNet.getCellValue(columnName, rowIndex);
      },
    };
    const vat = evaluateFormula(vatFormula.value, { model: modelWithSubtotal, kind: 'row', checkedColumn: 'net', checkedRow: 3 });
    expect(vat.ok && vat.value && formatFixed(vat.value, 2)).toBe('284.24');

    // total row formula: subtotal + vat
    const totalFormula = parseFormula('subtotal + vat');
    expect(totalFormula.ok).toBe(true);
    if (!totalFormula.ok) return;
    const modelWithVat: FormulaTableModel = {
      ...modelWithSubtotal,
      getCellValue(columnName, rowIndex) {
        if (columnName === 'net' && rowIndex === 3) return { num: 28424n, den: 100n };
        return modelWithSubtotal.getCellValue(columnName, rowIndex);
      },
    };
    const total = evaluateFormula(totalFormula.value, { model: modelWithVat, kind: 'row', checkedColumn: 'net', checkedRow: 4 });
    expect(total.ok && total.value && formatFixed(total.value, 2)).toBe('1576.24');
  });

  it('rounds half away from zero per SPEC.md §3.5 ("0.125 is 0.13 ... -0.125 is -0.13")', () => {
    const quarter = parseNumberLiteral('0.125');
    expect(quarter.ok).toBe(true);
    if (!quarter.ok) return;
    expect(formatFixed(quarter.value, 2)).toBe('0.13');
    const negQuarter = { num: -quarter.value.num, den: quarter.value.den };
    expect(formatFixed(negQuarter, 2)).toBe('-0.13');
  });

  it('computes 1/3*3 exactly as 1, per SPEC.md §3.5', () => {
    const f = parseFormula('1 / 3 * 3');
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    const model: FormulaTableModel = {
      hasColumn: () => true,
      getRowIndexByName: () => null,
      rowCount: 1,
      rowsWithOwnFormula: new Set(),
      getCellValue: () => null,
    };
    const result = evaluateFormula(f.value, { model, kind: 'column', checkedColumn: 'x', checkedRow: 0 });
    expect(result.ok && result.value).toEqual({ num: 1n, den: 1n });
  });

  it('division by zero is "no value", not an error, per SPEC.md §3.5', () => {
    const f = parseFormula('1 / 0');
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    const model: FormulaTableModel = {
      hasColumn: () => true,
      getRowIndexByName: () => null,
      rowCount: 1,
      rowsWithOwnFormula: new Set(),
      getCellValue: () => null,
    };
    const result = evaluateFormula(f.value, { model, kind: 'column', checkedColumn: 'x', checkedRow: 0 });
    expect(result.ok).toBe(true);
    expect(result.ok && result.value).toBeNull();
  });

  it('a division whose result exceeds the formula bound is bad-formula, not "no value" (real bug: divide()\'s {ok:false} meant both div-by-zero and bound overflow, and the two were conflated into "no value")', () => {
    const f = parseFormula('999999999999999999 / 0.5');
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    const model: FormulaTableModel = {
      hasColumn: () => true,
      getRowIndexByName: () => null,
      rowCount: 1,
      rowsWithOwnFormula: new Set(),
      getCellValue: () => null,
    };
    const result = evaluateFormula(f.value, { model, kind: 'column', checkedColumn: 'x', checkedRow: 0 });
    expect(result.ok).toBe(false);
  });

  it('rejects a formula naming a cell the table does not have (bad-formula)', () => {
    const f = parseFormula('nonexistent_column');
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    const model: FormulaTableModel = {
      hasColumn: () => false,
      getRowIndexByName: () => null,
      rowCount: 1,
      rowsWithOwnFormula: new Set(),
      getCellValue: () => null,
    };
    const result = evaluateFormula(f.value, { model, kind: 'column', checkedColumn: 'x', checkedRow: 0 });
    expect(result.ok).toBe(false);
  });

  it('rejects malformed formula syntax', () => {
    expect(parseFormula('1 +').ok).toBe(false);
    expect(parseFormula('').ok).toBe(false);
    expect(parseFormula('sum(nope)').ok).toBe(false);
    expect(parseFormula('1 ** 2').ok).toBe(false);
  });
});
