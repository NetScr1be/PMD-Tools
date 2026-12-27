import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBodyProblems, parseDocument, renderPmdBodyToHtml, resolveAssets } from '../src/index.js';

/** Each problem as "line code", with lines counted from 1 as an editor does. */
const problems = (body: string, answers: Record<string, string> = {}): string[] =>
  getBodyProblems(body, new Map(), new Map(Object.entries(answers))).map((p) => `${p.line === null ? '-' : p.line + 1} ${p.code}`);

describe('getBodyProblems: the line each problem is on (#22 follow-up)', () => {
  it.each<[string, string[], string[]]>([
    ['raw HTML in the third line of a paragraph', ['One', 'two', 'a <b>x</b>'], ['3 raw-html', '3 raw-html']],
    ['a block of HTML', ['Text.', '', '<div>', 'x', '</div>'], ['3 raw-html']],
    ['an unclosed code block, on its opening line', ['Text.', '', '```', 'code', 'more'], ['3 unclosed-fence']],
    ['both definition errors', ['See [a].', '', '[a]: https://a.example', '[A]: https://b.example', '[c]: https://c.example'], ['4 duplicate-definition', '5 unused-definition']],
    ['the second use of an id', ['# A {#x}', '', '# B {#x}'], ['3 duplicate-id']],
    ['a bad language tag', ['A', ':span[b]{lang="not a tag"}'], ['2 bad-attribute']],
    ['every link to an id that is not there', ['[a](#no)', 'and', '[b](#no)'], ['1 unknown-id', '3 unknown-id']],
    ['a page reference with content', ['A', ':page[12]{of=x}', '', '# X {#x}'], ['2 bad-directive']],
    ['the second field of a name', ['A :field{name=n}', 'B :field{name=n}'], ['2 bad-field']],
    ['images that are not assets of the file', ['A', '![a](https://x.example/a.png)', '![b](asset:nope)'], ['2 external-image', '3 unknown-asset']],
    ['a link with no scheme', ['A', 'B [c](other.pmd)'], ['2 relative-link']],
    ['a link with no scheme by reference, at its definition', ['A [c].', '', '[c]: other.pmd'], ['3 relative-link']],
    ['a row of a plain table', ['| A | B |', '|--|--|', '| 1 | 2 |', '| 3 |'], ['4 bad-table']],
    ['an error in a cell and in a caption', ['::: table', '| A |', '|--|', '| <b> |', '', 'Two', ':::'], ['4 raw-html']],
  ])('%s', (_name, lines, expected) => {
    expect(problems(lines.join('\n'))).toEqual(expected);
  });

  it('counts lines hidden in code, links and hard breaks before the place', () => {
    expect(problems('`a\nb` [c\nd](https://x.example)  \ne\\\n<i>')).toEqual(['5 raw-html']);
    expect(problems('[a\n<i>](https://x.example)')).toEqual(['2 raw-html']);
  });

  it('counts lines in quotes, list items and containers, and past definitions', () => {
    const body = ['[d]: https://d.example', '', '> q', '> - i [d]', '>', '>   ::: note', '>   <u>', '>   :::', '', '1.', '   <s>'];
    expect(problems(body.join('\n'))).toEqual(['7 raw-html', '11 raw-html']);
    expect(problems(['- a', '', '  ::: table', '  | A | B |', '  |--|--|', '  | 1 |', '  :::'].join('\n'))).toEqual(['6 bad-table']);
  });

  describe('one mistake in a table is reported once, on the line that has it', () => {
    const table = [
      '::: table',
      ':: column {name=item}',
      ':: column {name=qty type=number}',
      ':: column {name=net type=number is="qty * 2"}',
      '',
      '| Item | Qty | Net |',
      '|:--|--:|--:|',
      '| A | 2 | 4 |',
      '| B | 3 | 6 |',
      '| Total | 5 | 10 | {name=total is="sum(above)" for="qty net"}',
      ':::',
    ];
    it.each<[string, number, (line: string) => string, string]>([
      ['a stray # before a column line', 2, (l) => `#${l}`, 'bad-column'],
      ['one colon before a column line', 3, (l) => l.slice(1), 'bad-column'],
      ['no space after the colons', 3, (l) => l.replace(':: ', '::'), 'bad-column'],
      ['a misspelt column line', 3, (l) => l.replace('column', 'colum'), 'bad-column'],
      ['a column line with no closing brace', 3, (l) => l.slice(0, -1), 'bad-column'],
      ['a column line with an open quote', 4, (l) => l.replace('2"', '2'), 'bad-column'],
      ['a second column of the same name', 2, (l) => l.replace('item', 'qty'), 'bad-column'],
      ['a header row with no first pipe', 6, (l) => l.slice(2), 'bad-table'],
      ['a delimiter row with no first pipe', 7, (l) => l.slice(1), 'bad-table'],
      ['a delimiter row with a letter in it', 7, () => '|:--|--:|-x|', 'bad-table'],
      ['a delimiter row with a missing cell', 7, () => '|:--|--:|', 'bad-table'],
      ['a row with no first pipe', 8, (l) => l.slice(2), 'bad-table'],
      ['a stray # before a row', 9, (l) => `#${l}`, 'bad-table'],
      ['a stray # before the last row', 10, (l) => `#${l}`, 'bad-table'],
      ['a row attribute block with no closing brace', 10, (l) => l.slice(0, -1), 'bad-table'],
      ['a row attribute block with no pipe before it', 10, (l) => l.replace('| {', '{'), 'bad-table'],
      ['a stray # before the closing line', 11, (l) => `#${l}`, 'bad-table'],
    ])('%s', (_name, at, change, code) => {
      const body = table.map((l, idx) => (idx === at - 1 ? change(l) : l)).join('\n');
      // The second of two equal names is the wrong one, a line further down.
      const line = body.includes('{name=qty}') ? at + 1 : at;
      expect(problems(body)).toEqual([`${line} ${code}`]);
    });

    it('leaves captions that only look a little like one of these alone', () => {
      for (const caption of [':color[Red]{.k} rows are late.', 'By column: net | gross', 'Note: column totals.', '# 3 | x']) {
        expect(problems([...table.slice(0, -1), caption, ':::'].join('\n'))).toEqual([]);
        expect(problems([...table.slice(0, -1), '', caption, ':::'].join('\n'))).toEqual([]);
      }
    });
  });

  it('puts a wrong form answer on its field, and one with no field on no line', () => {
    expect(problems('A\n:check{name=ok}', { ok: 'maybe', gone: 'x' })).toEqual(['2 bad-form', '- bad-form']);
  });

  it('says in the preview what is wrong and where, once for each problem', () => {
    const html = renderPmdBodyToHtml('<b>\n\nText <i>\n');
    expect(html).toContain('raw-html: A document holds no HTML.');
    expect(html).toContain('(lines 1, 3)');
    expect(html.match(/raw-html: /g)).toHaveLength(1);
  });

  it.each(fs.readdirSync('docs/pmd-spec/samples').filter((f) => f.endsWith('.pmd')))('finds nothing in the valid sample %s', (file) => {
    const doc = parseDocument(fs.readFileSync(path.join('docs/pmd-spec/samples', file)));
    if (!doc.ok) throw new Error(doc.error.code);
    const section = (kind: string): unknown => doc.value.sections.find((s) => s.kind === kind)?.parsedData;
    const assets = resolveAssets(doc.value);
    if (!assets.ok) throw new Error(assets.error.code);
    const answers = new Map(Object.entries((section('form') as Record<string, string> | undefined) ?? {}));
    expect(getBodyProblems(section('body') as string, assets.value, answers)).toEqual([]);
  });
});
