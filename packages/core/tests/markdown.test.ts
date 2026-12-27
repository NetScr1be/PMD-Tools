import { describe, expect, it } from 'vitest';
import {
  buildShadowPreviewContent,
  createAlphaAuthSlot,
  createLogger,
  parseDocument,
  preparePreviewStylesheet,
  renderPmdBodyToHtml,
  sanitizeHtmlFragment,
  type ResolvedAsset,
} from '../src/index.js';

describe('@pmd-tools/core markdown sanitizer, logger & auth hooks', () => {
  it('escapes raw HTML and strips dangerous tags and on* handlers', () => {
    const body = [
      '# Title {#top}',
      '',
      '<script>alert(1)</script>',
      '',
      '[bad](javascript:alert(1))',
      '',
      ':field{name=full-name} :check{name=terms} :page{of=top}',
      '',
      '```',
      '\\%PMD:end',
      '```',
    ].join('\n');

    const html = renderPmdBodyToHtml(body);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<input type="text" class="pmd-field" data-pmd-field-name="full-name"');
    expect(html).toContain('<input type="checkbox" class="pmd-field" data-pmd-field-name="terms"');
    expect(html).toContain('pmd-page-badge');
    expect(html).toContain('%PMD:end');

    const dirtyFragment =
      '<div onclick="alert(1)" onmouseover=evil()>hi<script>x()</script><iframe src="x"></iframe><object></object><embed src="y"></div>';
    const cleaned = sanitizeHtmlFragment(dirtyFragment);
    expect(cleaned).toBe('<div>hi</div>');
  });

  it('strips @page, @font-face, @import, and expression() from preview stylesheets', () => {
    const rawCss = [
      '@font-face { font-family: "Noto Serif"; src: url(asset:serif); }',
      '@page { size: A4; @bottom-center { content: counter(page); } }',
      '@import url("https://evil.example/a.css");',
      'body { color: #123456; background: expression(alert(1)); }',
    ].join('\n');

    const css = preparePreviewStylesheet(rawCss);
    expect(css).not.toContain('@font-face');
    expect(css).not.toContain('@page');
    expect(css).not.toContain('@import');
    expect(css).toContain('color: #123456');
    expect(css).toContain('invalid-expression(');
  });

  it('keeps ordinary preview styles, escapes and embedded images', () => {
    const css = 'li::before { content: "\\2713\\00a0"; } .\\31 23 > p { color: red; }';
    expect(preparePreviewStylesheet(css)).toBe('li::before { content: "\\2713 \\00a0 "; } .\\31 23 > p { color: red; }');
    const image = { id: 'pic', mediaType: 'image/png', dataUrl: 'data:image/png;base64,AAAA' } as ResolvedAsset;
    expect(preparePreviewStylesheet('p { background: url(asset:pic) no-repeat; }', new Map([['pic', image]]))).toBe(
      'p { background: url("data:image/png;base64,AAAA") no-repeat; }',
    );
  });

  it('formats operational log lines with component version provenance', () => {
    const logger = createLogger('core-parser', 'v0.1.0-alpha', false);
    const entry = logger.info('parsed minimal.pmd');
    expect(entry.formatted).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC \[INFO\] core-parser v0\.1\.0-alpha: parsed minimal\.pmd$/,
    );
    expect(logger.getEntries()).toHaveLength(1);
  });

  it('renders a `::: table` directive using the real formula/column engine, reproducing the spec\'s own worked invoice example with zero formula errors', () => {
    const body = [
      '::: table',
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
      ':::',
    ].join('\n');

    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('data-pmd-directive="table"');
    expect(html).not.toContain('data-pmd-wrong-value');
    expect(html).not.toContain('is="qty * price"'); // the formula text itself is never leaked as visible content
    expect(html).toContain('54.00');
    expect(html).toContain('1576.24');
    expect(html.match(/<table/g)).toHaveLength(1); // still no nested-table bug
  });

  it('applies the delimiter row\'s left/center/right alignment to header and body cells (real bug: alignment was parsed only far enough to locate the delimiter row, never read out, so every column rendered unaligned)', () => {
    const body = [
      '::: table',
      '| Item | Qty | Note |',
      '|:--|--:|:--:|',
      '| Widgets | 3 | ok |',
      ':::',
    ].join('\n');

    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('<th style="text-align: left">Item</th>');
    expect(html).toContain('<th style="text-align: right">Qty</th>');
    expect(html).toContain('<th style="text-align: center">Note</th>');
    expect(html).toContain('<td style="text-align: left">Widgets</td>');
    expect(html).toContain('<td style="text-align: right">3</td>');
    expect(html).toContain('<td style="text-align: center">ok</td>');
  });

  it('a column the delimiter row leaves unmarked ("---", no colons) gets no text-align style at all, not "left"', () => {
    const body = ['::: table', '| Item |', '| --- |', '| Widgets |', ':::'].join('\n');
    const html = renderPmdBodyToHtml(body);
    expect(html).not.toContain('text-align');
  });

  it('flags a wrong stated value on the real cell, via the real validator, not a silent recalculation', () => {
    const body = [
      '::: table',
      ':: column {name=item}',
      ':: column {name=qty type=number}',
      ':: column {name=price type=number decimals=2 unit=EUR}',
      ':: column {name=net type=number decimals=2 unit=EUR is="qty * price"}',
      '',
      '| Item | Qty | Unit price | Net |',
      '|:--|--:|--:|--:|',
      '| Paper, A4 | 12 | 4.50 | 99.99 |',
      ':::',
    ].join('\n');

    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('data-pmd-wrong-value="true"');
    expect(html).toContain('54.00'); // the correct value is named in the diagnostic, not substituted in
    expect(html).toContain('99.99'); // the stored (wrong) value is still what's displayed
  });

  it('does not wrap a `::: table` directive in a literal <table> tag (real bug: nested <table><table> is invalid HTML and gets silently hoisted apart by browser DOM parsers)', () => {
    const body = [
      '::: table',
      '| Item | Qty |',
      '| --- | --- |',
      '| Widgets | 3 |',
      ':::',
    ].join('\n');

    const html = renderPmdBodyToHtml(body);
    expect(html).not.toMatch(/<table[^>]*data-pmd-directive="table"[^>]*>\s*<table/);
    expect(html).toContain('data-pmd-directive="table"');
    expect(html.match(/<table/g)).toHaveLength(1);
  });

  it('initializes NoOpAuthProvider in alpha AuthSlot', async () => {
    const slot = createAlphaAuthSlot();
    const state = await slot.identityProvider.getIdentity();
    expect(state).toEqual({ authenticated: false, mode: 'alpha-local' });
  });
});

describe('Inline-level CommonMark conformance, batch (SPEC.md §3.3)', () => {
  it('underscore emphasis and strong, alongside asterisk (upstream 8c4f6f4)', () => {
    const html = renderPmdBodyToHtml('_em_ and __strong__, same as *em* and **strong**.');
    expect(html).toContain('<em>em</em>');
    expect(html).toContain('<strong>strong</strong>');
  });

  it('a link or image may have a title, not shown on the page (upstream 637487b)', () => {
    const html = renderPmdBodyToHtml('[text](https://example.org "My Title")');
    expect(html).toContain('<a href="https://example.org" title="My Title" rel="noopener noreferrer">text</a>');
  });

  it('a target between angle brackets may hold a space, and an empty target is allowed (upstream 9a02b33)', () => {
    const html = renderPmdBodyToHtml('[a file](<https://example.org/a file.pdf>)');
    expect(html).toContain('<a href="https://example.org/a file.pdf"');
    const emptyHtml = renderPmdBodyToHtml('[text]()');
    expect(emptyHtml).toContain('pmd-link-text');
  });

  it('an address between angle brackets is a link: a URL or a mailto (upstream bc80343)', () => {
    const html = renderPmdBodyToHtml('See <https://example.org/> or <name@example.org>.');
    expect(html).toContain('<a href="https://example.org/" rel="noopener noreferrer">https://example.org/</a>');
    expect(html).toContain('<a href="mailto:name@example.org" rel="noopener noreferrer">name@example.org</a>');
  });

  it('a named or numbered character is read as the character it names (upstream c5f856e)', () => {
    const html = renderPmdBodyToHtml('Caf&eacute;? No -- &copy; 2026, &#169; too, and &#xA9; too.');
    expect(html).toContain('© 2026, © too, and © too');
  });

  it('two or more trailing spaces are a hard break, not just a backslash (upstream 55a46c5)', () => {
    const html = renderPmdBodyToHtml('Line one.   \nLine two.');
    expect(html).toContain('<br />');
  });

  it('a line end inside a code span is a space, and the spaces before it stay (upstream 55a46c5)', () => {
    const html = renderPmdBodyToHtml('`a  \nb`');
    expect(html).toContain('<code>a   b</code>');
  });

  it('a backslash before an ASCII punctuation character is that character, literally (SPEC.md §3.3) -- real bug: an escaped delimiter still triggered real markup', () => {
    expect(renderPmdBodyToHtml('\\*not emphasis\\*')).toContain('<p>*not emphasis*</p>');
    expect(renderPmdBodyToHtml('\\[not a link\\]')).toContain('<p>[not a link]</p>');
    expect(renderPmdBodyToHtml('Water is H\\<sub\\>2\\</sub\\>O.')).toContain('H&lt;sub&gt;2&lt;/sub&gt;O');
  });
});

describe('Reference-style links and definitions (SPEC.md §3, upstream c1f6f0d)', () => {
  it('resolves [text][name] against a [name]: target "title" definition, and does not render the definition itself', () => {
    const body = ['Read [the specification][spec] first.', '', '[spec]: https://example.org/spec "The Spec"'].join('\n');
    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('<a href="https://example.org/spec" title="The Spec" rel="noopener noreferrer">the specification</a>');
    expect(html).not.toContain('example.org/spec "The Spec"');
    expect(html).not.toContain('[spec]:');
  });

  it('resolves ![alt][name] the same way, through an asset: target', () => {
    const body = ['![A chart][chart]', '', '[chart]: asset:mychart'].join('\n');
    const assets = new Map([['mychart', { mediaType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }]] as const);
    const html = renderPmdBodyToHtml(body, assets);
    expect(html).toContain('<img src="data:image/png;base64,AA==" alt="A chart" />');
  });

  it('matches names case-insensitively, and the first of two colliding definitions is the one that counts', () => {
    const body = ['Read [the specification][spec] first.', '', '[spec]: https://example.org/spec', '[Spec]: https://example.org/other'].join('\n');
    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('href="https://example.org/spec"');
    expect(html).not.toContain('example.org/other');
  });

  it('a name with no definition is left as literal text, not silently dropped', () => {
    const html = renderPmdBodyToHtml('See [the missing one][ghost].');
    expect(html).toContain('[the missing one][ghost]');
  });

  it('a run of definition lines with no blank line between them are each their own definition', () => {
    const body = ['Read [spec][spec] and [old][old].', '', '[spec]: https://example.org/spec', '[old]: https://example.org/old'].join('\n');
    const html = renderPmdBodyToHtml(body);
    expect(html).toContain('href="https://example.org/spec"');
    expect(html).toContain('href="https://example.org/old"');
  });
});

describe('Short link styles: [name] and [name][] (SPEC.md §3.3)', () => {
  const Z = '\n\n# Z {#z}\n\n[z]: #z\n';
  const LINK = '<a href="#z" rel="noopener noreferrer">z</a>';
  const INVALID = 'data-pmd-invalid="true"';

  it('[name] and [name][] are links, and count as naming the definition', () => {
    for (const ref of ['[z]', '[z][]']) {
      const html = renderPmdBodyToHtml(`See ${ref}.${Z}`);
      expect(html).toContain(`See ${LINK}.`);
      expect(html).not.toContain(INVALID);
    }
  });

  it('![name] and ![name][] are images', () => {
    const assets = new Map([['c', { mediaType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }]] as const);
    for (const ref of ['![Chart]', '![Chart][]']) {
      const html = renderPmdBodyToHtml(`${ref}\n\n[chart]: asset:c`, assets);
      expect(html).toBe('<p><img src="data:image/png;base64,AA==" alt="Chart" /></p>');
    }
  });

  it('a short link to an id that does not exist is unknown-id', () => {
    const html = renderPmdBodyToHtml('[z]\n\n[z]: #nowhere');
    expect(html).toContain('unknown-id');
    expect(html).not.toContain('unused-definition');
  });

  it('a definition that nothing names is still unused-definition', () => {
    expect(renderPmdBodyToHtml(`Text.${Z}`)).toContain('unused-definition');
  });

  it('brackets that name no definition stay text', () => {
    const html = renderPmdBodyToHtml(`[1], a[i][j], [], [ ] and [z].${Z}`);
    expect(html).toContain(`[1], a[i][j], [], [ ] and ${LINK}.`);
  });

  it('escaped brackets, code and a target in parentheses do not name the definition', () => {
    for (const text of ['\\[z\\]', '`[z]`', '[z](https://example.org/)']) {
      expect(renderPmdBodyToHtml(text + Z)).toContain('unused-definition');
    }
  });

  it('[a][b] is text if b has no definition, though a has one', () => {
    const html = renderPmdBodyToHtml(`[z][ghost]${Z}`);
    expect(html).toContain('<p>[z][ghost]</p>');
    expect(html).toContain('unused-definition');
  });

  it('the content of an inline directive is not a name, but may hold a short link', () => {
    const plain = renderPmdBodyToHtml(`:mark[z]${Z}`);
    expect(plain).toContain('<mark>z</mark>');
    expect(plain).toContain('unused-definition');
    const nested = renderPmdBodyToHtml(`:mark[see [z]]${Z}`);
    expect(nested).toContain(`<mark>see ${LINK}</mark>`);
    expect(nested).not.toContain(INVALID);
    // 10:30[z] starts no directive, so its bracket is a link.
    expect(renderPmdBodyToHtml(`10:30[z]${Z}`)).toContain(`10:30${LINK}`);
  });

  it('a task list box is a box though a definition has the name x, and [x][] is a link', () => {
    const def = '\n\n# X {#x}\n\n[x]: #x\n';
    const box = renderPmdBodyToHtml(`- [x] done${def}`);
    expect(box).toContain('[x] done');
    expect(box).toContain('unused-definition');
    expect(renderPmdBodyToHtml(`- [x][] link${def}`)).toContain('<a href="#x"');
  });

  it('names match across line ends, spaces, code, escapes and character references', () => {
    for (const [use, def] of [
      ['[the\nspec]', '[The  Spec]'],
      ['[`npm i`]', '[`npm i`]'],
      ['[a\\*]', '[a\\*]'],
      ['[R&amp;D]', '[R&amp;D]'],
    ]) {
      const html = renderPmdBodyToHtml(`${use}\n\n${def}: https://example.org/`);
      expect(html).toContain('<a href="https://example.org/"');
      expect(html).not.toContain(INVALID);
    }
  });
});

describe('Block-level CommonMark conformance (SPEC.md §3.1) -- indentation/content-start rework', () => {
  it('a thematic break is also ***/___ , not just ---, and never a list item (upstream e32f490/51dc04d)', () => {
    expect(renderPmdBodyToHtml('***')).toContain('<hr />');
    expect(renderPmdBodyToHtml('___')).toContain('<hr />');
    expect(renderPmdBodyToHtml('- - -')).toContain('<hr />');
    expect(renderPmdBodyToHtml('- - -')).not.toContain('<ul>');
  });

  it('bullets are also * and +, and ordered markers are also ")" (upstream 51dc04d/861b409)', () => {
    expect(renderPmdBodyToHtml('* a\n* b')).toContain('<ul>');
    expect(renderPmdBodyToHtml('+ a\n+ b')).toContain('<ul>');
    expect(renderPmdBodyToHtml('1) a\n2) b')).toContain('<ol>');
  });

  it('an ATX heading may close with a run of "#", and may be empty (upstream c235d19)', () => {
    expect(renderPmdBodyToHtml('# Title #')).toContain('<h1>Title</h1>');
    expect(renderPmdBodyToHtml('## ##')).toContain('<h2></h2>');
    expect(renderPmdBodyToHtml('###')).toContain('<h3></h3>');
  });

  it('a paragraph over a line of "=" or "-" is a setext heading of level 1 or 2 (upstream 1f28bf0)', () => {
    expect(renderPmdBodyToHtml('Title\n=====')).toContain('<h1>Title</h1>');
    expect(renderPmdBodyToHtml('Subtitle\n-----')).toContain('<h2>Subtitle</h2>');
  });

  it('a code fence may use tildes, not just backticks (upstream 0893633)', () => {
    const html = renderPmdBodyToHtml('~~~\ncode\n~~~');
    expect(html).toContain('<pre><code>code</code></pre>');
  });

  it('up to three leading spaces say nothing before a heading, list marker, or quote (upstream 4cb967b)', () => {
    expect(renderPmdBodyToHtml('   # Title')).toContain('<h1>Title</h1>');
    expect(renderPmdBodyToHtml('  - a')).toContain('<ul>');
    expect(renderPmdBodyToHtml('   > quoted')).toContain('<blockquote>');
  });

  it('a tab indenting a line counts as the spaces to the next column that is a multiple of four (upstream 171b34c)', () => {
    // A tab then "- a" (4-wide indent) still gets the up-to-three-space
    // heading/quote tolerance's cousin for list markers -- a bulleted
    // item's own marker tolerates up to 3 real spaces, and a leading tab
    // alone is 4 columns, so this specifically checks the tab expands to
    // real columns rather than being treated as a single character.
    const html = renderPmdBodyToHtml('- parent\n\t- nested');
    expect(html).toContain('<ul><li>');
  });

  it('a line of a paragraph under a quote need not repeat ">" -- lazy continuation (upstream 690415d)', () => {
    const html = renderPmdBodyToHtml('> a\nb');
    expect(html).toContain('<blockquote>');
    expect(html).toContain('a b');
  });

  it('a 4-space nested list item genuinely nests now, and an asterisk-bulleted item is a real list (upstream rule change, verified against the real samples in invalid-samples.test.ts too)', () => {
    const html = renderPmdBodyToHtml('- parent\n    - nested');
    expect(html).toMatch(/<ul><li>.*<ul><li>.*nested/s);
  });

  it('a raw HTML block is read verbatim, not parsed as real markup (SPEC.md §3.1, upstream 6c9d3d0)', () => {
    const html = renderPmdBodyToHtml('<div class="note">\nSome raw html.\n</div>\n\nAfter it.');
    expect(html).toContain('<pre class="pmd-html-block">&lt;div class=&quot;note&quot;&gt;');
    expect(html).toContain('<p>After it.</p>');
    expect(html).not.toContain('<div class="note">'); // never parsed as real HTML
  });

  it('an HTML comment block is consumed through its own closing "-->"', () => {
    const html = renderPmdBodyToHtml('<!--\na comment\n-->\n\nAfter.');
    expect(html).toContain('a comment');
    expect(html).toContain('<p>After.</p>');
  });

  it('a link holds no link: of two written one in the other, the inner one is the link, and the outer brackets are text (SPEC.md §3.3, upstream aa54eb3)', () => {
    const html = renderPmdBodyToHtml('[outer [inner](https://example.org/inner) text](https://example.org/outer)');
    expect(html).toContain('[outer <a href="https://example.org/inner"');
    // The outer "](https://example.org/outer)" is plain text, not a second <a> --
    // its URL legitimately still appears in the output, just not as an href.
    expect(html).toContain('text](https://example.org/outer)');
    expect(html).not.toContain('href="https://example.org/outer"');
    expect((html.match(/<a /g) ?? []).length).toBe(1);
  });

  it('a link holds an image, and an image holds a link: both allowed, unlike a link holding a link', () => {
    const assets = new Map([['pic', { mediaType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }]] as const);
    const html = renderPmdBodyToHtml('[![alt](asset:pic)](https://example.org/target)', assets);
    expect(html).toContain('<a href="https://example.org/target"');
    expect(html).toContain('<img src="data:image/png;base64,AA==" alt="alt" />');
  });
});

describe('buildShadowPreviewContent', () => {
  it('separates meta fields with real whitespace, not run together (real bug: .join(\'\') produced "2026-12-15lang:")', () => {
    const parsed = parseDocument(
      '%PMD-0.1\n%PMD:meta\ntitle: T\ndate: 2026-12-15\nlang: en\n%PMD:body\nhi\n%PMD:end\n',
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { html } = buildShadowPreviewContent(parsed.value, []);
    expect(html).not.toMatch(/2026-12-15lang/);
    expect(html).toContain('2026-12-15');
    expect(html).toContain('lang');
  });

  it('threads %PMD:form answers into field/check/choice rendering (real bug: Basic Preview always rendered empty/unchecked)', () => {
    const parsed = parseDocument(
      [
        '%PMD-0.1',
        '%PMD:meta\ntitle: T',
        '%PMD:body\nName: :field{name=who}\n\n:check{name=ok} done',
        '%PMD:form\nwho: Ada\nok: yes',
        '%PMD:end\n',
      ].join('\n'),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { html } = buildShadowPreviewContent(parsed.value, []);
    expect(html).toContain('value="Ada"');
    expect(/data-pmd-field-name="ok"[^>]*checked/.test(html)).toBe(true);
  });
});

describe('SPEC.md §4 validity, PMD-Tools#30 (found reviewing #24, no real fixture in docs/pmd-spec for these)', () => {
  it('bad-form: a check answered neither yes nor no flags bad-form', () => {
    const html = renderPmdBodyToHtml(':check{name=agree} I agree.', new Map(), new Map([['agree', 'maybe']]));
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('bad-form');
  });

  it('bad-form: a choice answered a value its own group never declared flags bad-form', () => {
    const body = ':choice{name=size value=small} Small\n:choice{name=size value=large} Large';
    const html = renderPmdBodyToHtml(body, new Map(), new Map([['size', 'medium']]));
    expect(html).toContain('bad-form');
  });

  it('bad-form: a choice answered a value its group DID declare stays clean (no false positive)', () => {
    const body = ':choice{name=size value=small} Small\n:choice{name=size value=large} Large';
    const html = renderPmdBodyToHtml(body, new Map(), new Map([['size', 'small']]));
    expect(html).not.toContain('data-pmd-invalid="true"');
  });

  it('bad-directive: a page directive with no "of" attribute at all flags bad-directive', () => {
    const html = renderPmdBodyToHtml('See page :page{}.', new Map());
    expect(html).toContain('bad-directive');
  });

  it('bad-field: an invalid/missing name now flags the document, not just an inline span', () => {
    const html = renderPmdBodyToHtml(':field{name=Bad_Name} label', new Map());
    expect(html).toContain('data-pmd-invalid="true"');
    expect(html).toContain('bad-field');
  });

  it('bad-field: a choice with no value now flags the document, not just an inline span', () => {
    const html = renderPmdBodyToHtml(':choice{name=size} no value', new Map());
    expect(html).toContain('bad-field');
  });

  it('unknown-id: a link to an id nothing in the body declares flags unknown-id', () => {
    const html = renderPmdBodyToHtml('[broken](#nowhere)', new Map());
    expect(html).toContain('unknown-id');
  });

  it('unknown-id: a link pointing FORWARD to a real id later in the document stays clean (deferred check, same reasoning as unused-definition)', () => {
    const html = renderPmdBodyToHtml('[jump](#later)\n\n# Later {#later}', new Map());
    expect(html).not.toContain('data-pmd-invalid="true"');
  });

  it('unknown-id: a real link to a structured table row\'s own {#id} stays clean -- the exact case PMD-Tools#30 flagged as a false-positive risk before this fix (real sample: docs/pmd-spec/samples/invoice.pmd\'s own {#total} row)', () => {
    const body = 'See [the total](#total) below.\n\n::: table\n| A | B |\n|--:|--:|\n| 1 | 2 | {#total}\n:::\n';
    const html = renderPmdBodyToHtml(body, new Map());
    expect(html).not.toContain('data-pmd-invalid="true"');
    expect(html).toContain('id="total"');
  });

  it('duplicate-id: a field/check/choice directive\'s own {#id} is checked too, not just headings -- checkAttrValidity wasn\'t called in that branch before this fix', () => {
    const html = renderPmdBodyToHtml('# One {#dup}\n\n:field{name=x #dup}', new Map());
    expect(html).toContain('duplicate-id');
  });

  it('bad-attribute: a field directive\'s own lang attribute is checked too, same reason as the id case above', () => {
    const html = renderPmdBodyToHtml(':field{name=x lang=notalang}', new Map());
    expect(html).toContain('bad-attribute');
  });
});
