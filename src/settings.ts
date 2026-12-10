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

export interface MathCoreSettings {
	/** Which display math gets an equation number automatically. */
	tags: 'ams' | 'all' | 'none';
	/** Commands which can be used in the math of every note. */
	macros: MacroEntry[];
	/** Use the bundled New Computer Modern Math font, instead of the math font of the system. */
	bundledFont: boolean;
	/** The size of math, relative to the text around it. */
	fontScale: number;
}

export const DEFAULT_SETTINGS: MathCoreSettings = {
	tags: 'ams',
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
