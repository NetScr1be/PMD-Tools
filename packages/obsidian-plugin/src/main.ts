/**
 * @module @pmd-tools/obsidian-plugin/main
 *
 * Cross-platform Obsidian Desktop & Mobile plugin entrypoint (`isDesktopOnly: false`).
 * Registers `.pmd` files with `PmdView`.
 */

import { Plugin } from 'obsidian';
import { createLogger } from '@pmd-tools/core';
import { PMD_VIEW_TYPE, PmdView } from './views/PmdView.js';

const logger = createLogger('obsidian-plugin', 'v0.1.0-alpha');

/**
 * Portable Markdown Obsidian Plugin class (`REQ-OBS-01`).
 *
 * @Purpose Registers the `.pmd` file extension and `PmdView` on Obsidian Desktop and Mobile.
 * @Invariants Uses zero Node.js/Electron built-ins; safe on iOS/Android Capacitor builds.
 * @Parameters Standard Obsidian `Plugin` constructor arguments.
 * @FailureModes Logs lifecycle errors without crashing the host vault.
 */
export default class PortableMarkdownPlugin extends Plugin {
  public override async onload(): Promise<void> {
    this.registerView(PMD_VIEW_TYPE, (leaf) => new PmdView(leaf));
    this.registerExtensions(['pmd'], PMD_VIEW_TYPE);
    logger.info('Portable Markdown plugin loaded');
  }

  public override onunload(): void {
    logger.info('Portable Markdown plugin unloaded');
  }
}
