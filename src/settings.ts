import { App, PluginSettingTab, SettingDefinitionItem, debounce } from 'obsidian';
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

type SettingKey = keyof MathCoreSettings;

/**
 * The settings tab, described with the declarative settings API, so that Obsidian's settings
 * search finds the settings. Obsidian reads the values from `plugin.settings` and saves them.
 */
export class MathCoreSettingTab extends PluginSettingTab {
	/** The preamble is applied once the user stops typing, not after every key. */
	private readonly applyPreamble = debounce(
		() => this.plugin.applyConverterSettings(),
		500,
		true,
	);

	constructor(
		app: App,
		private readonly plugin: MathCorePlugin,
	) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		return [
			{
				name: 'Equation numbers',
				desc: 'Which display math is numbered automatically. A number set with \\tag is always shown.',
				aliases: ['tags', 'numbering'],
				control: {
					type: 'dropdown',
					key: 'tags',
					defaultValue: DEFAULT_SETTINGS.tags,
					options: {
						ams: 'Environments such as equation and align',
						all: 'All display math',
						none: 'None',
					},
				},
			},
			{
				name: 'Preamble',
				desc: 'LaTeX that comes before the math of every note, for example definitions such as \\gdef\\R{\\mathbb{R}}.',
				aliases: ['macros', 'definitions', 'gdef'],
				control: {
					type: 'textarea',
					key: 'preamble',
					defaultValue: DEFAULT_SETTINGS.preamble,
					placeholder: '\\gdef\\R{\\mathbb{R}}',
					rows: 6,
				},
			},
			{
				name: 'Fall back to MathJax',
				desc: 'Render math which math-core cannot convert with MathJax instead of showing the error.',
				control: {
					type: 'toggle',
					key: 'fallbackToMathJax',
					defaultValue: DEFAULT_SETTINGS.fallbackToMathJax,
				},
			},
			{
				name: 'Use the bundled math font',
				desc: 'Show math in New Computer Modern Math, which comes with the plugin. Turn this off to use the math font of the system.',
				aliases: ['font'],
				control: {
					type: 'toggle',
					key: 'bundledFont',
					defaultValue: DEFAULT_SETTINGS.bundledFont,
				},
			},
			{
				name: 'Font size',
				desc: `The size of math, relative to the text around it. Default: ${formatPercent(DEFAULT_SETTINGS.fontScale)}.`,
				aliases: ['scale'],
				control: {
					type: 'slider',
					key: 'fontScale',
					defaultValue: DEFAULT_SETTINGS.fontScale,
					min: 0.8,
					max: 1.6,
					step: 0.05,
					displayFormat: formatPercent,
				},
			},
		];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		await super.setControlValue(key, value);
		switch (key as SettingKey) {
			case 'preamble':
				this.applyPreamble();
				break;
			case 'tags':
			case 'fallbackToMathJax':
				this.plugin.applyConverterSettings();
				break;
			case 'bundledFont':
			case 'fontScale':
				this.plugin.applyStyleSettings();
				break;
		}
	}
}

function formatPercent(value: number): string {
	return `${Math.round(value * 100)}%`;
}
