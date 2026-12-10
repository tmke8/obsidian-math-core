import { App, MarkdownView, Plugin, TFile, loadMathJax } from 'obsidian';
import init from 'math-core-web-interactive';
import wasm from 'math-core-web-interactive/math_core_bg.wasm';
import { registerReferenceLinks } from './links';
import { checkMacros, readMacros } from './macros';
import { ConverterOptions, MathOptions } from './note';
import { MathRenderer } from './renderer';
import {
	DEFAULT_SETTINGS,
	MathCoreSettings,
	MathCoreSettingTab,
	validMaxExpansions,
} from './settings';
import { SLOT_TAG, defineSlotElement, setSlotHook } from './slot';

interface MathJaxObject {
	tex2chtml: (latex: string, options?: { display?: boolean }) => HTMLElement;
}

type Tex2chtml = MathJaxObject['tex2chtml'];

function getMathJax(): MathJaxObject | undefined {
	return (window as unknown as { MathJax?: MathJaxObject }).MathJax;
}

export default class MathCorePlugin extends Plugin {
	settings!: MathCoreSettings;
	/** Why macros of the settings are left out, by their index. */
	macroErrors = new Map<number, string>();
	private renderer: MathRenderer | null = null;
	private originalTex2chtml: Tex2chtml | null = null;
	private ownTex2chtml: Tex2chtml | null = null;

	async onload() {
		await this.loadSettings();
		await init({ module_or_path: wasm });

		// Obsidian renders math with `MathJax.tex2chtml`, which is taken over by the plugin.
		await loadMathJax();
		const mathJax = getMathJax();
		if (!mathJax) {
			throw new Error('math-core: MathJax could not be loaded.');
		}
		const renderer = new MathRenderer(this.app, this.rendererOptions());
		this.renderer = renderer;
		this.originalTex2chtml = mathJax.tex2chtml;
		this.ownTex2chtml = (latex, options) => renderer.render(latex, !!options?.display);
		mathJax.tex2chtml = this.ownTex2chtml;
		defineSlotElement();
		setSlotHook(renderer);

		this.registerMarkdownPostProcessor((element, context) =>
			renderer.postProcess(element, context),
		);
		this.registerEvent(
			this.app.workspace.on('editor-change', (_editor, info) => {
				if (info.file) {
					renderer.markDirty(info.file);
				}
			}),
		);
		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				if (file instanceof TFile) {
					renderer.markModified(file);
				}
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				if (file instanceof TFile) {
					renderer.forget(file);
				}
			}),
		);
		this.registerInterval(window.setInterval(() => renderer.collectGarbage(), 30_000));
		registerReferenceLinks(this, renderer);

		this.addSettingTab(new MathCoreSettingTab(this.app, this));
		this.applyStyleSettings();
		this.registerEvent(
			this.app.workspace.on('window-open', (win) => this.applyStyleSettings(win.doc)),
		);

		// Render the math which MathJax has rendered before the plugin was loaded again.
		this.app.workspace.onLayoutReady(() => rerenderMath(this.app, 'mjx-container'));
	}

	onunload() {
		const mathJax = getMathJax();
		if (mathJax && this.originalTex2chtml && mathJax.tex2chtml === this.ownTex2chtml) {
			mathJax.tex2chtml = this.originalTex2chtml;
		}
		setSlotHook(undefined);
		this.renderer?.destroy();
		this.renderer = null;
		this.app.workspace.iterateAllLeaves((leaf) => this.clearStyleSettings(leaf.view.containerEl.doc));
		this.clearStyleSettings(document);
		rerenderMath(this.app, SLOT_TAG);
	}

	async loadSettings() {
		const data = (await this.loadData()) as Partial<MathCoreSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...data, macros: readMacros(data?.macros) };
	}

	/** Convert all math again, after the settings for the conversion have changed. */
	applyConverterSettings() {
		this.renderer?.setOptions(this.rendererOptions());
	}

	applyStyleSettings(doc: Document = document) {
		const body = doc.body;
		body.toggleClass('math-core-system-font', !this.settings.bundledFont);
		body.style.setProperty('--math-core-font-scale', String(this.settings.fontScale));
	}

	private clearStyleSettings(doc: Document) {
		doc.body.removeClass('math-core-system-font');
		doc.body.style.removeProperty('--math-core-font-scale');
	}

	private rendererOptions(): ConverterOptions {
		const { tags, allowUnreliableRendering, globalGroup, unicodeSubstitution } = this.settings;
		const options: MathOptions = {
			tags,
			allowUnreliableRendering,
			globalGroup,
			unicodeSubstitution,
			maxExpansions: validMaxExpansions(this.settings.maxExpansions),
		};
		const { macros, errors } = checkMacros(this.settings.macros, options);
		this.macroErrors = errors;
		return { ...options, macros };
	}
}

/**
 * Render the notes again which show math rendered by the given element. A view keeps both its
 * editor and its reading view, also the one which is not shown, so both have to be built again.
 */
function rerenderMath(app: App, selector: string) {
	app.workspace.iterateAllLeaves((leaf) => {
		const view = leaf.view;
		if (!(view instanceof MarkdownView) || !view.containerEl.querySelector(selector)) {
			return;
		}
		// `rebuildView` is not part of the API; without it, at least the reading view is updated.
		const rebuild = (leaf as unknown as { rebuildView?: () => Promise<void> }).rebuildView;
		if (rebuild) {
			void rebuild.call(leaf);
		} else {
			view.previewMode.rerender(true);
		}
	});
}
