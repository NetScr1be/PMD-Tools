// @vitest-environment jsdom
// Only this file needs a real DOM: renderPmdShadowPreview uses the real
// DOMParser global internally, which the project's default 'node' test
// environment (vitest.config.ts) doesn't provide. The Fake* classes below
// are independent of jsdom -- this directive adds just the one missing
// global, not a wholesale environment switch for every test file.
import { describe, expect, it } from 'vitest';
import { parseDocument, updateBodySection } from '@pmd-tools/core';
import { renderPmdShadowPreview } from '../src/render/Preview.js';

class FakeShadowRoot {
  public innerHTML = '';
  public replaceChildren(...nodes: Node[]): void {
    const container = document.createElement('div');
    for (const node of nodes) {
      container.appendChild(node);
    }
    this.innerHTML = container.innerHTML;
  }
}

class FakeElement {
  public shadowRoot: FakeShadowRoot | null = null;
  public attachShadow(): FakeShadowRoot {
    this.shadowRoot = new FakeShadowRoot();
    return this.shadowRoot;
  }
}

describe('Gate G-04: Shadow DOM Isolation', () => {
  it('isolates preview inside attachShadow(open) with :host { all: initial } reset and Alpha pills', () => {
    const raw = [
      '%PMD-0.1',
      '%PMD:meta',
      'title: Hostile CSS Test',
      '%PMD:body',
      '# Heading',
      '',
      'Safe paragraph with <script>alert(1)</script>.',
      '%PMD:layout',
      'version 1',
      '%PMD:end',
      '',
    ].join('\n');

    const parsed = parseDocument(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const updated = updateBodySection(parsed.value, '# Heading\n\nEdited text.\n');
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;

    const host = new FakeElement();
    const shadow = renderPmdShadowPreview(host as unknown as HTMLElement, {
      document: updated.value.document,
      warnings: updated.value.warnings,
    });

    expect(shadow.innerHTML).toContain('all: initial;');
    expect(shadow.innerHTML).toContain('color: #1a1a1a;');
    expect(shadow.innerHTML).toContain('Preserved (Read-Only in Alpha)');
    expect(shadow.innerHTML).toContain('Stale Layout');
    expect(shadow.innerHTML).not.toContain('<script>');
  });
});
