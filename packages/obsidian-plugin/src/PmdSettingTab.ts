/**
 * @module @pmd-tools/obsidian-plugin/PmdSettingTab
 *
 * Settings tab: gives someone already using the plugin an in-app path to
 * report an issue/ask a question, or support the project financially,
 * without having to go back to the public Obsidian community listing to
 * find either link. Both URLs mirror manifest.json's `authorUrl`/
 * `fundingUrl` fields -- duplicated here because Obsidian's own
 * `PluginManifest` type (node_modules/obsidian/obsidian.d.ts) doesn't
 * expose `fundingUrl` at runtime, so there's no typed way to read it off
 * `this.manifest` instead.
 */

import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from 'obsidian';
import type PortableMarkdownPlugin from './main.js';

const ISSUES_URL = 'https://github.com/NetScr1be/PMD-Tools/issues';
const FUNDING_URL = 'https://www.paypal.com/ncp/payment/ZLUYUDXZ967FU';

export class PmdSettingTab extends PluginSettingTab {
  private readonly plugin: PortableMarkdownPlugin;

  public constructor(app: App, plugin: PortableMarkdownPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /**
   * Obsidian's declarative settings-search API (1.13.0+, PMD-Tools#25):
   * without this, the two actions below don't appear in Obsidian's
   * settings search for users on 1.13.0 or later. `display()` below
   * stays as the imperative fallback -- manifest.json's minAppVersion
   * is 1.5.0, well under 1.13.0, so it's a real requirement here, not
   * just defensive: Obsidian only calls display() when this returns an
   * empty array, i.e. on the pre-1.13.0 versions this plugin still
   * supports.
   */
  public override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: 'Report an issue or ask a question',
        desc: 'Opens this plugin’s GitHub issue tracker in your browser.',
        action: () => window.open(ISSUES_URL, '_blank', 'noopener'),
      },
      {
        name: 'Support this project',
        desc: 'Opens this plugin’s funding page in your browser.',
        action: () => window.open(FUNDING_URL, '_blank', 'noopener'),
      },
    ];
  }

  public override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('p', {
      text: `Portable Markdown v${this.plugin.manifest.version}`,
    });

    new Setting(containerEl)
      .setName('Report an issue or ask a question')
      .setDesc('Opens this plugin’s GitHub issue tracker in your browser.')
      .addButton((button) =>
        button.setButtonText('Open GitHub Issues').onClick(() => {
          window.open(ISSUES_URL, '_blank', 'noopener');
        }),
      );

    new Setting(containerEl)
      .setName('Support this project')
      .setDesc('Opens this plugin’s funding page in your browser.')
      .addButton((button) =>
        button.setButtonText('Support via PayPal').onClick(() => {
          window.open(FUNDING_URL, '_blank', 'noopener');
        }),
      );
  }
}
