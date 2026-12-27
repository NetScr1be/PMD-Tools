/**
 * @module @pmd-tools/obsidian-plugin/render/Preview
 *
 * Sandboxed Shadow DOM renderer (`attachShadow({ mode: 'open' })`) for
 * Portable Markdown Basic Layout Preview inside Obsidian Desktop & Mobile.
 */

// Relative import -- see main.ts for why (Obsidian's reviewer lints raw
// source without `npm install`, so the '@pmd-tools/core' workspace symlink
// never exists there; this path resolves without it).
import {
  buildShadowPreviewContent,
  extractFontFaceDescriptors,
  type PmdDocument,
  type PmdWarningCode,
} from '../../../core/src/index.js';

/**
 * Options controlling Alpha Basic Layout Preview rendering.
 *
 * @Purpose Passes parsed document state and active warnings to the Shadow DOM preview renderer.
 * @Invariants Never mutates the input `PmdDocument`.
 */
export interface PreviewRenderOptions {
  readonly document: PmdDocument;
  readonly warnings: readonly PmdWarningCode[];
  /**
   * Fired whenever a rendered `:field`/`:check`/`:choice` input changes.
   * `value` is already in `%PMD:form`'s storage shape (SPEC.md section 2.3):
   * the typed text for a field, `"yes"`/`"no"` for a check, the chosen
   * option's `value` for a choice group.
   */
  readonly onFieldChange?: (name: string, value: string) => void;
}

/**
 * Renders a `PmdDocument` into an isolated Shadow DOM root on `hostElement`.
 *
 * @Purpose Enforces Gate G-04 style isolation, resolves `asset:<id>` media/fonts, and shows Alpha status badges.
 * @Invariants Creates or reuses an `open` ShadowRoot; delegates markup sanitization to `@pmd-tools/core`.
 * @Parameters `hostElement` Container DOM element; `options` Parsed document and active warnings.
 * @FailureModes Reports asset decode errors inline inside the Shadow DOM without throwing.
 */
export function renderPmdShadowPreview(
  hostElement: HTMLElement,
  options: PreviewRenderOptions,
): ShadowRoot {
  const shadow = hostElement.shadowRoot ?? hostElement.attachShadow({ mode: 'open' });
  const { html, styleCss, assets } = buildShadowPreviewContent(options.document, options.warnings);

  if (styleCss && typeof FontFace !== 'undefined' && typeof activeDocument !== 'undefined') {
    for (const descriptor of extractFontFaceDescriptors(styleCss, assets)) {
      try {
        const face = new FontFace(descriptor.family, descriptor.sourceCssUrl, {
          weight: descriptor.weight,
          style: descriptor.style,
        });
        void face.load().then((loaded) => {
          activeDocument.fonts?.add(loaded);
        });
      } catch {
        // Ignore unsupported font descriptors in Alpha visual styling.
      }
    }
  }

  // Real bug found 2026-12-15: a bare `<style>` tag at the start of an HTML
  // string is hoisted into the parsed document's <head> by the HTML parsing
  // spec, regardless of where it appears in the source string. Reading only
  // parsed.body.childNodes silently dropped every <style> tag -- base reset
  // CSS and the document's own %PMD:style section both -- so the preview
  // rendered with zero styling applied. Masked until now because this gate's
  // own test (shadow-isolation.test.ts) never actually ran: the project's
  // vitest environment had no DOMParser global at all until this same pass.
  const parsed = new DOMParser().parseFromString(html, "text/html");
  shadow.replaceChildren(...Array.from(parsed.head.childNodes), ...Array.from(parsed.body.childNodes));

  // Wire up the real `<input>`/checkbox/radio elements `buildShadowPreviewContent`
  // renders for `:field`/`:check`/`:choice` (real gap this closes: those
  // inputs reflected the current %PMD:form answers and were visually
  // editable, but nothing captured a change back into the document, so
  // anything typed was lost the moment the file was closed and reopened).
  if (options.onFieldChange) {
    const onFieldChange = options.onFieldChange;
    shadow.querySelectorAll<HTMLInputElement>('.pmd-field').forEach((el) => {
      const name = el.dataset.pmdFieldName;
      if (!name) return;
      if (el.type === 'text') {
        el.addEventListener('input', () => onFieldChange(name, el.value));
      } else if (el.type === 'checkbox') {
        el.addEventListener('change', () => onFieldChange(name, el.checked ? 'yes' : 'no'));
      } else if (el.type === 'radio') {
        el.addEventListener('change', () => {
          if (el.checked && el.dataset.pmdFieldValue) {
            onFieldChange(name, el.dataset.pmdFieldValue);
          }
        });
      }
    });
  }

  return shadow;
}
