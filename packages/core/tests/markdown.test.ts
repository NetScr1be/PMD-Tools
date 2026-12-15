import { describe, expect, it } from 'vitest';
import {
  createAlphaAuthSlot,
  createLogger,
  preparePreviewStylesheet,
  renderPmdBodyToHtml,
  sanitizeHtmlFragment,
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
    expect(html).toContain('pmd-form-badge');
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

  it('formats operational log lines with component version provenance', () => {
    const logger = createLogger('core-parser', 'v0.1.0-alpha', false);
    const entry = logger.info('parsed minimal.pmd');
    expect(entry.formatted).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC \[INFO\] core-parser v0\.1\.0-alpha: parsed minimal\.pmd$/,
    );
    expect(logger.getEntries()).toHaveLength(1);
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
