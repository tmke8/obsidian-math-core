import { App, PluginSettingTab, Setting, debounce } from 'obsidian';
import type MathCorePlugin from './main';

export interface MathCoreSettings {
	/** Which display math gets an equation number automatically. */
	tags: 'ams' | 'all' | 'none';
	/** LaTeX which is converted in front of the math of every note. */
	preamble: string;
	/** Render a snippet with MathJax when math-core cannot convert it. */
	fallbackToMathJax: boolean;
	/** Use the bundled New Computer Modern Math font, instead of the math font of the system. */
	bundledFont: boolean;
	/** The size of math, relative to the text around it. */
	fontScale: number;
}

export const DEFAULT_SETTINGS: MathCoreSettings = {
	tags: 'ams',
	preamble: '',
	fallbackToMathJax: false,
	bundledFont: true,
	fontScale: 1.15,
};

export class MathCoreSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: MathCorePlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const { settings } = this.plugin;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Equation numbers')
			.setDesc(
				'Which display math is numbered automatically. A number set with \\tag is always shown.',
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption('ams', 'Environments such as equation and align')
					.addOption('all', 'All display math')
					.addOption('none', 'None')
					.setValue(settings.tags)
					.onChange(async (value) => {
						settings.tags = value as MathCoreSettings['tags'];
						await this.plugin.saveSettings();
						this.plugin.applyConverterSettings();
					}),
			);

		const applyPreamble = debounce(() => this.plugin.applyConverterSettings(), 500, true);
		new Setting(containerEl)
			.setName('Preamble')
			.setDesc(
				'LaTeX that comes before the math of every note, for example definitions such as \\gdef\\R{\\mathbb{R}}.',
			)
			.addTextArea((text) => {
				text.inputEl.rows = 6;
				text.inputEl.addClass('math-core-preamble');
				text.setPlaceholder('\\gdef\\R{\\mathbb{R}}')
					.setValue(settings.preamble)
					.onChange(async (value) => {
						settings.preamble = value;
						await this.plugin.saveSettings();
						applyPreamble();
					});
			});

		new Setting(containerEl)
			.setName('Fall back to MathJax')
			.setDesc(
				'Render math which math-core cannot convert with MathJax instead of showing the error.',
			)
			.addToggle((toggle) =>
				toggle.setValue(settings.fallbackToMathJax).onChange(async (value) => {
					settings.fallbackToMathJax = value;
					await this.plugin.saveSettings();
					this.plugin.applyConverterSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Use the bundled math font')
			.setDesc(
				'Show math in New Computer Modern Math, which comes with the plugin. Turn this off to use the math font of the system.',
			)
			.addToggle((toggle) =>
				toggle.setValue(settings.bundledFont).onChange(async (value) => {
					settings.bundledFont = value;
					await this.plugin.saveSettings();
					this.plugin.applyStyleSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Font size')
			.setDesc('The size of math, relative to the text around it.')
			.addSlider((slider) =>
				slider
					.setLimits(0.8, 1.6, 0.05)
					.setValue(settings.fontScale)
					.onChange(async (value) => {
						settings.fontScale = value;
						await this.plugin.saveSettings();
						this.plugin.applyStyleSettings();
					}),
			)
			.addExtraButton((button) =>
				button
					.setIcon('reset')
					.setTooltip('Restore default')
					.onClick(async () => {
						settings.fontScale = DEFAULT_SETTINGS.fontScale;
						await this.plugin.saveSettings();
						this.plugin.applyStyleSettings();
						this.display();
					}),
			);
	}
}
