import { describe, expect, it } from 'vitest';
import { checkTableFormulas, parseTableDirective } from '../src/table/parse.js';

/** The exact worked example from SPEC.md §3.5, as the directive's inner lines (after `::: table` and before closing `:::`). */
const INVOICE_LINES = [
  ':: column {name=item}',
  ':: column {name=qty type=number}',
  ':: column {name=price type=number decimals=2 unit=EUR}',
  ':: column {name=net type=number decimals=2 unit=EUR is="qty * price"}',
  '',
  '| Item | Qty | Unit price | Net |',
  '|:--|--:|--:|--:|',
  '| Paper, A4 | 12 | 4.50 | 54.00 |',
  '| Toner | 20 | 61.90 | 1238.00 |',
  '| Subtotal | | | 1292.00 | {name=subtotal is="sum(above)"}',
  '| VAT 22% | | | 284.24 | {name=vat is="round(subtotal * 0.22, 2)"}',
  '| Total | | | 1576.24 | {is="subtotal + vat"}',
  '',
  'Order lines, net of VAT.',
];

describe('PMD 0.1 table/column directive parsing & formula checking (SPEC.md §3.5)', () => {
  it('parses and reports zero errors for the spec\'s own exact worked example', () => {
    const parsed = parseTableDirective(INVOICE_LINES);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      console.log(parsed.errors);
      return;
    }
    expect(parsed.value.columns.map((c) => c.name)).toEqual(['item', 'qty', 'price', 'net']);
    expect(parsed.value.rows).toHaveLength(5);
    expect(parsed.value.caption).toBe('Order lines, net of VAT.');

    const errors = checkTableFormulas(parsed.value);
    expect(errors).toEqual([]);
  });

  it('reports wrong-value when a stated total does not match its formula', () => {
    const broken = INVOICE_LINES.map((l) => (l.includes('Total') ? l.replace('1576.24', '1600.00') : l));
    const parsed = parseTableDirective(broken);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const errors = checkTableFormulas(parsed.value);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.code).toBe('wrong-value');
    expect(errors[0]!.message).toContain('1576.24');
  });

  it('rejects a malformed number cell (bad-cell)', () => {
    const broken = INVOICE_LINES.map((l) => (l.includes('Paper') ? l.replace('4.50', '4.5') : l));
    const parsed = parseTableDirective(broken);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-cell')).toBe(true);
  });

  it('rejects a duplicate column name (bad-column)', () => {
    const broken = [
      ':: column {name=item}',
      ':: column {name=item type=number}',
      '| Item | Item |',
      '|:--|--:|',
      '| a | 1 |',
    ];
    const parsed = parseTableDirective(broken);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-column')).toBe(true);
  });

  it('rejects a row name colliding with a column name (bad-table)', () => {
    const broken = [
      ':: column {name=qty type=number}',
      '| Qty |',
      '|--:|',
      '| 1 | {name=qty}',
    ];
    const parsed = parseTableDirective(broken);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-table')).toBe(true);
  });
});
