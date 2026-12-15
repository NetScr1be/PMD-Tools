/**
 * @module @pmd-tools/obsidian-plugin/render/Preview
 *
 * Sandboxed Shadow DOM renderer (`attachShadow({ mode: 'open' })`) for
 * Portable Markdown Basic Layout Preview inside Obsidian Desktop & Mobile.
 */

import {
  buildShadowPreviewContent,
  extractFontFaceDescriptors,
  type PmdDocument,
  type PmdWarningCode,
} from '@pmd-tools/core';

/**
 * Options controlling Alpha Basic Layout Preview rendering.
 *
 * @Purpose Passes parsed document state and active warnings to the Shadow DOM preview renderer.
 * @Invariants Never mutates the input `PmdDocument`.
 */
export interface PreviewRenderOptions {
  readonly document: PmdDocument;
  readonly warnings: readonly PmdWarningCode[];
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

  if (styleCss && typeof FontFace !== 'undefined' && typeof globalThis.document !== 'undefined') {
    for (const descriptor of extractFontFaceDescriptors(styleCss, assets)) {
      try {
        const face = new FontFace(descriptor.family, descriptor.sourceCssUrl, {
          weight: descriptor.weight,
          style: descriptor.style,
        });
        void face.load().then((loaded) => {
          globalThis.document.fonts?.add(loaded);
        });
      } catch {
        // Ignore unsupported font descriptors in Alpha visual styling.
      }
    }
  }

  const parsed = new DOMParser().parseFromString(html, "text/html");
  shadow.replaceChildren(...Array.from(parsed.body.childNodes));
  return shadow;
}
