/**
 * @module @pmd-tools/obsidian-plugin/views/PmdView
 *
 * Three-mode Obsidian `TextFileView` for `.pmd` documents:
 * Author Mode (default), Basic Layout Preview Mode, and Raw Container Mode.
 */

import { TextFileView, type WorkspaceLeaf } from 'obsidian';
// Relative import -- see main.ts for why (Obsidian's reviewer lints raw
// source without `npm install`, so the '@pmd-tools/core' workspace symlink
// never exists there; this path resolves without it).
import {
  createLogger,
  parseDocument,
  serializeDocument,
  updateBodySection,
  updateMetaSection,
  type PmdDocument,
  type PmdMetaEntry,
  type PmdParseError,
  type PmdWarningCode,
} from '../../../core/src/index.js';
import { renderPmdShadowPreview } from '../render/Preview.js';

/**
 * Unique Obsidian view type identifier for Portable Markdown files.
 *
 * @Purpose Registers `.pmd` files with `PmdView` inside Obsidian's workspace.
 * @Invariants Must remain stable across plugin sessions.
 */
export const PMD_VIEW_TYPE = 'pmd-view';

type ViewMode = 'author' | 'preview' | 'raw';

const logger = createLogger('obsidian-pmd-view', 'v0.1.0-alpha');

/**
 * Custom Obsidian `TextFileView` handling `.pmd` containers on Desktop & Mobile.
 *
 * @Purpose Implements Author, Basic Layout Preview, Raw Container, and Read-Only Diagnostic modes (`REQ-OBS-01`).
 * @Invariants Unedited sections retain exact bytes; parse failures lock editing and disable mutation on save (`REQ-CORE-03`).
 * @Parameters `leaf` Obsidian `WorkspaceLeaf` hosting the view.
 * @FailureModes Displays non-destructive diagnostic banner on malformed `.pmd` input.
 */
export class PmdView extends TextFileView {
  private mode: ViewMode = 'author';
  private parsedDoc: PmdDocument | null = null;
  private parseError: PmdParseError | null = null;
  private warnings: readonly PmdWarningCode[] = [];
  private rawTextSnapshot = '';

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  public getViewType(): string {
    return PMD_VIEW_TYPE;
  }

  public override getDisplayText(): string {
    return this.file?.basename ?? 'Portable Markdown';
  }

  public getViewData(): string {
    return this.data;
  }

  public setViewData(data: string, clear: boolean): void {
    this.data = data;
    this.rawTextSnapshot = data;

    const parsed = parseDocument(data);
    if (parsed.ok) {
      this.parsedDoc = parsed.value;
      this.parseError = null;
      this.warnings = [];
      if (clear) {
        this.mode = 'author';
      }
    } else {
      this.parsedDoc = null;
      this.parseError = parsed.error;
      this.warnings = [];
      this.mode = 'raw';
      logger.warn(`Read-Only Diagnostic Mode triggered: ${parsed.error.code}`);
    }

    this.renderView();
  }

  public clear(): void {
    this.data = '';
    this.rawTextSnapshot = '';
    this.parsedDoc = null;
    this.parseError = null;
    this.warnings = [];
    this.contentEl.empty();
  }

  private async commitDocumentTransition(nextDoc: PmdDocument, nextWarnings: readonly PmdWarningCode[]): Promise<void> {
    if (this.parseError) {
      return;
    }
    const serialized = await serializeDocument(nextDoc);
    if (!serialized.ok) {
      logger.error(`Serialization rejected: ${serialized.error.code}`);
      return;
    }
    this.parsedDoc = nextDoc;
    this.warnings = nextWarnings;
    this.data = serialized.value;
    this.rawTextSnapshot = serialized.value;
    this.requestSave();
    this.renderStatusPills();
  }

  private renderStatusPills(): void {
    const pillsEl = this.contentEl.querySelector<HTMLElement>('.pmd-status-pills');
    if (!pillsEl || !this.parsedDoc) {
      return;
    }
    pillsEl.replaceChildren();

    if (this.parsedDoc.sections.some((s) => s.isOpaqueAlpha)) {
      pillsEl.appendChild(
        createSpan({ cls: 'pmd-pill', text: 'Preserved (Read-Only in Alpha)' }),
      );
    }
    if (this.warnings.includes('STALE_LAYOUT_UNRECOMPUTED')) {
      pillsEl.appendChild(createSpan({ cls: 'pmd-pill pmd-pill-warn', text: 'Stale Layout' }));
    }
  }

  private renderView(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass('pmd-view-container');

    const toolbar = root.createDiv({ cls: 'pmd-toolbar' });
    const tabs = toolbar.createDiv({ cls: 'pmd-mode-tabs' });
    toolbar.createDiv({ cls: 'pmd-status-pills' });

    const modes: Array<{ id: ViewMode; label: string }> = [
      { id: 'author', label: 'Author' },
      { id: 'preview', label: 'Basic Preview' },
      { id: 'raw', label: 'Raw Container' },
    ];

    for (const item of modes) {
      const btn = tabs.createEl('button', {
        text: item.label,
        cls: `pmd-mode-btn${this.mode === item.id ? ' is-active' : ''}`,
      });
      if (this.parseError && item.id !== 'raw') {
        btn.disabled = true;
      }
      btn.addEventListener('click', () => {
        this.mode = item.id;
        this.renderView();
      });
    }

    if (this.parseError) {
      const banner = root.createDiv({ cls: 'pmd-diagnostic-banner' });
      const lineLabel = this.parseError.line ? ` (line ${this.parseError.line})` : '';
      banner.createEl('strong', { text: `Read-Only Diagnostic Mode — ${this.parseError.code}${lineLabel}` });
      banner.createEl('p', { text: this.parseError.message });
    }

    this.renderStatusPills();

    if (!this.parsedDoc || this.mode === 'raw') {
      const pre = root.createEl('pre', { cls: 'pmd-raw-pre' });
      pre.textContent = this.rawTextSnapshot;
      return;
    }

    if (this.mode === 'preview') {
      const host = root.createDiv({ cls: 'pmd-preview-host' });
      renderPmdShadowPreview(host, {
        document: this.parsedDoc,
        warnings: this.warnings,
      });
      return;
    }

    this.renderAuthorMode(root, this.parsedDoc);
  }

  private renderAuthorMode(root: HTMLElement, doc: PmdDocument): void {
    const pane = root.createDiv({ cls: 'pmd-author-pane' });
    const metaSection = doc.sections.find((s) => s.kind === 'meta');
    const bodySection = doc.sections.find((s) => s.kind === 'body');

    const metaGrid = pane.createDiv({ cls: 'pmd-meta-editor' });
    const entries: PmdMetaEntry[] = [...(metaSection?.metaEntries ?? [{ key: 'title', value: '' }])];

    const editableKeys = ['title', 'date', 'lang', 'subject'];
    for (const key of editableKeys) {
      const existing = entries.find((e) => e.key === key);
      const fieldWrap = metaGrid.createDiv({ cls: 'pmd-meta-field' });
      fieldWrap.createEl('label', { text: key });
      const input = fieldWrap.createEl('input', {
        type: 'text',
        value: existing?.value ?? '',
      });
      input.addEventListener('change', () => {
        if (!this.parsedDoc) return;
        const currentMeta = this.parsedDoc.sections.find((s) => s.kind === 'meta')?.metaEntries ?? [];
        const trimmed = input.value.trim();
        const filtered = currentMeta.filter((e) => e.key !== key);
        const nextEntries = trimmed.length > 0 ? [...filtered, { key, value: trimmed }] : filtered;
        const res = updateMetaSection(this.parsedDoc, nextEntries);
        if (res.ok) {
          void this.commitDocumentTransition(res.value.document, res.value.warnings);
        }
      });
    }

    const bodyText = typeof bodySection?.parsedData === 'string' ? bodySection.parsedData : '';
    const textarea = pane.createEl('textarea', { cls: 'pmd-body-textarea' });
    textarea.value = bodyText;
    textarea.addEventListener('input', () => {
      if (!this.parsedDoc) return;
      const normalized = textarea.value.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
      const res = updateBodySection(this.parsedDoc, normalized);
      if (res.ok) {
        void this.commitDocumentTransition(res.value.document, res.value.warnings);
      }
    });
  }
}
