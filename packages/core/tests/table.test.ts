import { describe, expect, it } from 'vitest';
import { checkTableFormulas, headersOfCell, parseTableDirective } from '../src/table/parse.js';

/** SPEC.md §3.5's own "Joined cells" worked example. */
const JOINED_CELLS_LINES = [
  '| Region | 2025 | <   | 2026 | <   |',
  '| ^      | Net  | VAT | Net  | VAT |',
  '|:--|--:|--:|--:|--:|',
  '| North  | 120  | 26  | 140  | 31  |',
  '| South  | 80   | 18  | no figures | < |',
];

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
  '| Subtotal | | | 1292.00 | {name=subtotal for=net is="sum(above)"}',
  '| VAT 22% | | | 284.24 | {name=vat for=net is="round(subtotal * 0.22, 2)"}',
  '| Total | | | 1576.24 | {for=net is="subtotal + vat"}',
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

  it('a column with no "name" is valid -- SPEC.md §3.5 says all column attributes are optional', () => {
    const lines = [':: column', ':: column {type=number}', '| A | B |', '|--|--:|', '| x | 1 |'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.columns.map((c) => c.name)).toEqual([null, null]);
    expect(checkTableFormulas(parsed.value)).toEqual([]);
  });

  it('checks a column formula even when the column has no name (real bug: checkTableFormulas skipped unnamed columns entirely)', () => {
    const lines = [
      ':: column {name=qty type=number}',
      ':: column {type=number decimals=2 is="qty * 2"}',
      '| Qty | Double |',
      '|--:|--:|',
      '| 3 | 6.00 |',
    ];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.columns.map((c) => c.name)).toEqual(['qty', null]);
    expect(checkTableFormulas(parsed.value)).toEqual([]);

    const broken = lines.map((l) => (l === '| 3 | 6.00 |' ? '| 3 | 7.00 |' : l));
    const brokenParsed = parseTableDirective(broken);
    expect(brokenParsed.ok).toBe(true);
    if (!brokenParsed.ok) return;
    const errors = checkTableFormulas(brokenParsed.value);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.code).toBe('wrong-value');
    expect(errors[0]!.message).toContain('6.00');
  });
});

describe('Column alignment (delimiter row colons)', () => {
  it('reads left/center/right/unmarked per column from the delimiter row', () => {
    const lines = [':: column {name=item}', '| Item | Qty | Price | Note |', '|:--|--:|:--:|---|', '| a | 1 | 2 | x |'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.columnAlign).toEqual(['left', 'right', 'center', null]);
  });
});

describe('Joined cells (SPEC.md §3.5)', () => {
  it('parses the spec\'s own worked example with zero errors', () => {
    const parsed = parseTableDirective(JOINED_CELLS_LINES, { 'header-columns': '1' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      console.log(parsed.errors);
      return;
    }
    expect(parsed.value.headerRows).toEqual([
      ['Region', '2025', '<', '2026', '<'],
      ['^', 'Net', 'VAT', 'Net', 'VAT'],
    ]);
    expect(parsed.value.headerColumns).toBe(1);
    // "Region" (0,0) is 1 col wide, 2 rows tall; "2025"/"2026" (0,1)/(0,3)
    // are each 2 cols wide, 1 row tall.
    expect(parsed.value.headerJoins.get('1:0')).toEqual({ ownerRow: 0, ownerCol: 0 });
    expect(parsed.value.headerJoins.get('0:2')).toEqual({ ownerRow: 0, ownerCol: 1 });
    expect(parsed.value.headerJoins.get('0:4')).toEqual({ ownerRow: 0, ownerCol: 3 });
    // "no figures" (row 1, col 3) is 2 cols wide.
    expect(parsed.value.bodyJoins.get('1:4')).toEqual({ ownerRow: 1, ownerCol: 3 });
  });

  it('rejects "<" as the first cell of a row (bad-table)', () => {
    const lines = ['| < | b |', '|--|--|', '| x | y |'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-table' && e.message.includes('first cell'))).toBe(true);
  });

  it('rejects "^" in the first row of its block (bad-table)', () => {
    const lines = ['| ^ | b |', '|--|--|', '| x | y |'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-table' && e.message.includes('first row'))).toBe(true);
  });

  it('rejects places that do not make a solid rectangle (bad-table)', () => {
    // (0,0)+(0,1) claims a 2-wide cell, but (1,1) also points at (0,0)
    // without (1,0) -- an L-shape, not a rectangle.
    const lines = ['| a | < |', '| x | ^ |', '|--|--|', '| 1 | 2 |'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-table' && e.message.includes('rectangle'))).toBe(true);
  });

  it('a joined place is excluded from typed-cell validation, and a formula reading it has no value', () => {
    const lines = [
      ':: column {name=label}',
      ':: column {name=qty type=number}',
      ':: column {name=net type=number is="qty"}',
      '| Label | Qty | Net |',
      '|--|--:|--:|',
      '| a | 5 | 5 |',
      '| b | < |   |',
    ];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // Row 2's Qty place ("<", joining "b") is never checked as a number
    // cell -- it would be "not a valid number cell" if it were. The Net
    // column's formula ("qty") reads it as empty (SPEC.md §3.5: "a place
    // that joins a cell holds no text, no number and no date. A formula
    // reads it as an empty cell"), so Net's own cell must also be empty,
    // which it is.
    expect(checkTableFormulas(parsed.value)).toEqual([]);
  });
});

describe('headersOfCell: portable-markdown/spec#11\'s proposed WCAG 1.3.1 rule, verified against a real implementation', () => {
  const table = (() => {
    const parsed = parseTableDirective(JOINED_CELLS_LINES, { 'header-columns': '1' });
    if (!parsed.ok) throw new Error('fixture itself is invalid');
    return parsed.value;
  })();

  it('"31" (North, 2026, VAT): the issue\'s own proposed Order rule puts column headers before the row header', () => {
    // The issue's introductory example says a screen reader "should say
    // North, 2026, VAT" -- row header first. But its own formal "Order"
    // rule ("column headers from the first header row down, then row
    // headers from the first column on") puts column headers FIRST.
    // Verified by actually building the rule, not just reading it: this
    // is a real inconsistency between the issue's example and its own
    // proposal, not something that would show up from source-reading
    // alone (the issue author's own words: "I did not run it").
    expect(headersOfCell(table, 0, 4)).toEqual(['2026', 'VAT', 'North']);
  });

  it('"no figures" spans two columns -- both Net and VAT are its headers, answering the issue\'s own open question', () => {
    expect(headersOfCell(table, 1, 3)).toEqual(['2026', 'Net', 'VAT', 'South']);
  });

  it('"North" (the row header itself) has only its column header, "Region"', () => {
    expect(headersOfCell(table, 0, 0)).toEqual(['Region']);
  });

  it('an ordinary cell has its column header and its row header', () => {
    expect(headersOfCell(table, 0, 1)).toEqual(['2025', 'Net', 'North']);
  });
});

describe('Row formulas need "for" (SPEC.md §3.5: "Name the columns that a row\'s formula is about")', () => {
  const baseLines = [
    ':: column {name=item}',
    ':: column {name=qty type=number}',
    ':: column {name=net type=number is="qty"}',
    ':: column {name=gross type=number}',
  ];

  it('rejects "is" with no "for" (bad-formula)', () => {
    const lines = [...baseLines, '| Item | Qty | Net | Gross |', '|--|--:|--:|--:|', '| a | 5 | 5 | 1 |', '| Total | | 5 | |  {is="sum(above)"}'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-formula' && e.message.includes('together'))).toBe(true);
  });

  it('rejects "for" with no "is" (bad-formula)', () => {
    const lines = [...baseLines, '| Item | Qty | Net | Gross |', '|--|--:|--:|--:|', '| a | 5 | 5 | 1 |', '| Total | | 5 | |  {for=net}'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-formula' && e.message.includes('together'))).toBe(true);
  });

  it('rejects "for" naming a column twice (bad-formula)', () => {
    const lines = [...baseLines, '| Item | Qty | Net | Gross |', '|--|--:|--:|--:|', '| a | 5 | 5 | 1 |', '| Total | | 5 | |  {for="net net" is="sum(above)"}'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-formula' && e.message.includes('more than once'))).toBe(true);
  });

  it('rejects "for" naming a column that is not a number column (bad-formula)', () => {
    const lines = [...baseLines, '| Item | Qty | Net | Gross |', '|--|--:|--:|--:|', '| a | 5 | 5 | 1 |', '| Total | | 5 | |  {for=item is="sum(above)"}'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.some((e) => e.code === 'bad-formula' && e.message.includes('not a number column'))).toBe(true);
  });

  it('a row formula named by "for" applies only to that column, not every number column of the row', () => {
    // "gross" has no formula of its own, and the Total row's formula is
    // "for=net" only -- "gross"'s own Total cell is simply unchecked, not
    // silently validated against the row's "sum(above)" formula.
    const lines = [...baseLines, '| Item | Qty | Net | Gross |', '|--|--:|--:|--:|', '| a | 5 | 5 | 1 |', '| Total | | 5 | 999 |  {for=net is="sum(above)"}'];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(checkTableFormulas(parsed.value)).toEqual([]);
  });

  it('"for" naming more than one column applies the row formula to each (space-separated)', () => {
    const lines = [
      ':: column {name=item}',
      ':: column {name=net type=number}',
      ':: column {name=gross type=number}',
      '| Item | Net | Gross |',
      '|--|--:|--:|',
      '| a | 5 | 6 |',
      '| b | 7 | 8 |',
      '| Total | 12 | 14 |  {for="net gross" is="sum(above)"}',
    ];
    const parsed = parseTableDirective(lines);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(checkTableFormulas(parsed.value)).toEqual([]);
  });
});
