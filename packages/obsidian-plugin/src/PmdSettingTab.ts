/**
 * @module @pmd-tools/obsidian-plugin/PmdSettingTab
 *
 * Settings tab: the option to embed fonts in new notes, and links. The links give
 * someone already using the plugin an in-app path to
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

const EMBED_FONTS_KEY = 'embedFontsInNewNotes';
const EMBED_FONTS_NAME = 'Embed fonts in new notes';
const EMBED_FONTS_DESC =
  'New PMD notes include their own fonts, so they look the same on every device. Adds about 135 KB to each new note. Existing notes are not changed.';

export class PmdSettingTab extends PluginSettingTab {
  private readonly plugin: PortableMarkdownPlugin;

  public constructor(app: App, plugin: PortableMarkdownPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /**
   * Obsidian's declarative settings-search API (1.13.0+, PMD-Tools#25):
   * without this, the settings below don't appear in Obsidian's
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
        name: EMBED_FONTS_NAME,
        desc: EMBED_FONTS_DESC,
        control: { type: 'toggle', key: EMBED_FONTS_KEY },
      },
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

  public override getControlValue(key: string): unknown {
    return key === EMBED_FONTS_KEY ? this.plugin.settings.embedFontsInNewNotes : undefined;
  }

  public override async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === EMBED_FONTS_KEY) {
      this.plugin.settings.embedFontsInNewNotes = value === true;
      await this.plugin.saveSettings();
    }
  }

  public override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('p', {
      text: `Portable Markdown v${this.plugin.manifest.version}`,
    });

    new Setting(containerEl)
      .setName(EMBED_FONTS_NAME)
      .setDesc(EMBED_FONTS_DESC)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.embedFontsInNewNotes).onChange(async (value) => {
          await this.setControlValue(EMBED_FONTS_KEY, value);
        }),
      );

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
