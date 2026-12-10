import {
	App,
	PluginSettingTab,
	Setting,
	SettingDefinitionRender,
	SettingDefinitionItem,
	debounce,
} from 'obsidian';
import type MathCorePlugin from './main';
import { MacroEntry } from './macros';
import type { MathOptions } from './note';

export interface MathCoreSettings extends MathOptions {
	/** Commands which can be used in the math of every note. */
	macros: MacroEntry[];
	/** Use the bundled New Computer Modern Math font, instead of the math font of the system. */
	bundledFont: boolean;
	/** The size of math, relative to the text around it. */
	fontScale: number;
}

export const DEFAULT_SETTINGS: MathCoreSettings = {
	tags: 'ams',
	allowUnreliableRendering: true,
	globalGroup: false,
	unicodeSubstitution: 'never',
	maxExpansions: 1000,
	macros: [],
	bundledFont: true,
	fontScale: 1.15,
};

type SettingKey = keyof MathCoreSettings;

/**
 * The settings tab, described with the declarative settings API, so that Obsidian's settings
 * search finds the settings. Obsidian reads the values from `plugin.settings` and saves them.
 */
export class MathCoreSettingTab extends PluginSettingTab {
	/** Edits of macros are applied once the user stops typing, not after every key. */
	private readonly applyMacrosLater = debounce(() => this.applyMacros(), 500, true);
	/** Where the rows of the macros show their errors, by the index of the macro. */
	private readonly macroErrorEls = new Map<number, HTMLElement>();
	/** The macro whose name field gets the focus when it is rendered, after it was added. */
	private focusMacro: number | null = null;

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
			{
				type: 'group',
				heading: 'Advanced',
				items: [
					{
						name: 'Allow commands which browsers may render badly',
						desc: 'Commands such as \\widetilde, \\widecheck and \\utilde, whose output not every browser renders well. Turn this off to show them as errors instead.',
						aliases: ['unreliable rendering', 'widetilde'],
						control: {
							type: 'toggle',
							key: 'allowUnreliableRendering',
							defaultValue: DEFAULT_SETTINGS.allowUnreliableRendering,
						},
					},
					{
						name: 'Keep definitions for the rest of the note',
						desc: 'A command defined with \\newcommand outside of braces and environments stays defined in the math after it in the note, like one defined with \\gdef. Turn this off to define it only in its own formula, as in LaTeX.',
						aliases: ['global group', 'newcommand'],
						control: {
							type: 'toggle',
							key: 'globalGroup',
							defaultValue: DEFAULT_SETTINGS.globalGroup,
						},
					},
					{
						name: 'Combined symbols',
						desc: 'Whether commands such as \\coloneqq and \\cdots are shown as the single characters ≔ and ⋯, as with the LaTeX package unicode-math, or are built from several symbols.',
						aliases: ['unicode substitution', 'unicode-math'],
						control: {
							type: 'dropdown',
							key: 'unicodeSubstitution',
							defaultValue: DEFAULT_SETTINGS.unicodeSubstitution,
							options: {
								never: 'Built from several symbols',
								conventional: 'Single characters, as with unicode-math',
							},
						},
					},
					{
						name: 'Maximum macro expansions',
						desc: `How many macros may be expanded in one formula before the conversion stops with an error, so that a macro which refers to itself does not run forever. Default: ${DEFAULT_SETTINGS.maxExpansions}.`,
						aliases: ['max expansions'],
						control: {
							type: 'number',
							key: 'maxExpansions',
							defaultValue: DEFAULT_SETTINGS.maxExpansions,
							min: 1,
							max: MAX_EXPANSIONS_LIMIT,
							step: 1,
							validate: (value) =>
								validMaxExpansions(value) === value ? undefined : 'Enter a whole number of at least 1.',
						},
					},
				],
			},
			{
				type: 'list',
				heading: 'Macros (name without leading backslash, and definition)',
				emptyState:
					'No macros yet. Add one with its name, such as abs, and its definition, such as \\left|#1\\right|, in which #1, #2, … stand for the arguments.',
				addItem: { name: 'Add macro', action: () => this.addMacro() },
				onDelete: (index) => this.changeMacros(() => this.macros.splice(index, 1)),
				onReorder: (from, to) =>
					this.changeMacros(() => this.macros.splice(to, 0, ...this.macros.splice(from, 1))),
				items: this.macros.map((entry, index) => this.macroDefinition(entry, index)),
			},
		];
	}

	private get macros(): MacroEntry[] {
		return this.plugin.settings.macros;
	}

	private macroDefinition([name, definition]: MacroEntry, index: number): SettingDefinitionRender {
		return {
			id: `macro-${index}`,
			name: name.trim() === '' ? 'New macro' : name.trim(),
			desc: definition,
			aliases: ['macros', 'commands', 'definitions', 'newcommand'],
			render: (setting) => this.renderMacro(setting, index),
		};
	}

	private renderMacro(setting: Setting, index: number): () => void {
		const entry = this.macros[index]!;
		setting.setName('').setDesc('');
		setting.settingEl.addClass('math-core-macro');
		setting.addText((text) => {
			text.inputEl.addClass('math-core-macro-name');
			text.setPlaceholder('Name')
				.setValue(entry[0])
				.onChange((value) => this.editMacro(index, 0, value));
			if (this.focusMacro === index) {
				this.focusMacro = null;
				window.setTimeout(() => text.inputEl.focus());
			}
		});
		setting.addText((text) => {
			text.inputEl.addClass('math-core-macro-definition');
			text.setPlaceholder('Definition')
				.setValue(entry[1])
				.onChange((value) => this.editMacro(index, 1, value));
		});
		const errorEl = setting.descEl.createDiv({ cls: 'math-core-macro-error' });
		this.macroErrorEls.set(index, errorEl);
		this.showMacroError(index);
		return () => {
			if (this.macroErrorEls.get(index) === errorEl) {
				this.macroErrorEls.delete(index);
			}
		};
	}

	private addMacro() {
		this.focusMacro = this.macros.length;
		this.changeMacros(() => this.macros.push(['', '']));
	}

	private editMacro(index: number, field: 0 | 1, value: string) {
		const entry = this.macros[index];
		if (entry) {
			entry[field] = value;
			void this.plugin.saveData(this.plugin.settings);
			this.applyMacrosLater();
		}
	}

	/** Change the list of macros, and show it again. */
	private changeMacros(change: () => void) {
		change();
		void this.plugin.saveData(this.plugin.settings);
		this.applyMacros();
		this.update();
	}

	private applyMacros() {
		this.plugin.applyConverterSettings();
		for (const index of this.macroErrorEls.keys()) {
			this.showMacroError(index);
		}
	}

	private showMacroError(index: number) {
		const error = this.plugin.macroErrors.get(index);
		const el = this.macroErrorEls.get(index);
		el?.setText(error ?? '');
		el?.toggle(error !== undefined);
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		await super.setControlValue(key, value);
		switch (key as SettingKey) {
			case 'tags':
			case 'allowUnreliableRendering':
			case 'globalGroup':
			case 'unicodeSubstitution':
			case 'maxExpansions':
				this.plugin.applyConverterSettings();
				break;
			case 'bundledFont':
			case 'fontScale':
				this.plugin.applyStyleSettings();
				break;
		}
	}
}

/** The largest limit of macro expansions math-core takes (a 32-bit unsigned integer). */
const MAX_EXPANSIONS_LIMIT = 0xffffffff;

/** The limit of macro expansions, or the default for a value math-core cannot take. */
export function validMaxExpansions(value: unknown): number {
	return typeof value === 'number' &&
		Number.isInteger(value) &&
		value >= 1 &&
		value <= MAX_EXPANSIONS_LIMIT
		? value
		: DEFAULT_SETTINGS.maxExpansions;
}

function formatPercent(value: number): string {
	return `${Math.round(value * 100)}%`;
}
