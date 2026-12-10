import {
	App,
	MarkdownPostProcessorContext,
	MarkdownView,
	TFile,
	editorInfoField,
	finishRenderMath,
} from 'obsidian';
import { EditorView } from '@codemirror/view';
import { ConverterOptions, NoteMath, StandaloneConverter } from './note';
import { mathKey } from './parser';
import { SLOT_TAG, SlotHook } from './slot';

/** What the plugin knows about one math element. */
interface SlotState {
	latex: string;
	display: boolean;
	key: string;
	/** The note the element belongs to, while it is on screen and the note is known. */
	note: NoteMath | null;
	/** The HTML the element shows. */
	shown: string | null;
}

/**
 * Where an element is, for telling apart snippets with the same LaTeX source in one note (which
 * matters when they get different output, such as `\begin{equation}x\end{equation}` twice).
 */
type Hint =
	/** At the given offset in the note. */
	| { kind: 'offset'; offset: number }
	/** The `ordinal`-th of the snippets with this source in the given lines. */
	| { kind: 'lines'; from: number; to: number; ordinal: number }
	/** The `ordinal`-th of the snippets with this source from the given offset on. */
	| { kind: 'after'; offset: number; ordinal: number }
	/** The `ordinal`-th of the snippets with this source in the note. */
	| { kind: 'ordinal'; ordinal: number };

interface Location {
	file: TFile;
	/** The text of the note, if the place the element is in knows it. */
	text: () => string | null;
	hint: () => Hint;
}

/** The time a note which is no longer on screen is kept, in case it shows up again. */
const KEEP_UNUSED_NOTES_MS = 60_000;

const ERROR_PREFIX = '<span class="math-core-error"';

export interface RendererOptions extends ConverterOptions {
	fallbackToMathJax: boolean;
}

/**
 * Renders the math for Obsidian, and keeps it up to date.
 *
 * Obsidian renders every snippet of math on its own, by calling `MathJax.tex2chtml`, which the
 * plugin replaces with {@link MathRenderer.render}. That returns an element (see `slot.ts`), and
 * as soon as the element is on screen, the plugin works out which note it belongs to, and which of
 * the snippets in the note it shows. All snippets of a note are converted together, by a
 * {@link NoteMath}; whenever the note changes, the elements on screen whose output has changed
 * are updated, even if Obsidian does not render them again.
 */
export class MathRenderer implements SlotHook {
	private readonly notes = new Map<TFile, NoteMath>();
	private readonly states = new WeakMap<HTMLElement, SlotState>();
	/** The math elements on screen. */
	private readonly onScreen = new Set<HTMLElement>();
	/** The elements which must be matched to a snippet again. */
	private readonly pending = new Set<HTMLElement>();
	/** The notes whose text may have changed. */
	private readonly dirty = new Set<TFile>();
	private readonly loading = new Set<TFile>();
	/** The context of the sections of rendered Markdown, which tells which note they are from. */
	private readonly sections = new WeakMap<HTMLElement, MarkdownPostProcessorContext>();
	/** The texts of notes, as found during one update. */
	private readonly texts = new Map<TFile, string>();
	private readonly parser = new DOMParser();
	private standalone: StandaloneConverter;
	private scheduled = false;
	private usedMathJax = false;

	constructor(
		private readonly app: App,
		private options: RendererOptions,
		/** The original `MathJax.tex2chtml`. */
		private readonly mathJax: (latex: string, display: boolean) => HTMLElement,
	) {
		this.standalone = new StandaloneConverter(options);
	}

	/** Takes the place of `MathJax.tex2chtml`. */
	render(latex: string, display: boolean): HTMLElement {
		const element = createEl(SLOT_TAG, {
			cls: ['math-core', display ? 'math-core-display' : 'math-core-inline'],
		});
		const state: SlotState = {
			latex,
			display,
			key: mathKey(latex, display),
			note: null,
			shown: null,
		};
		this.states.set(element, state);

		// The element is matched to its snippet once it is on screen. Until then it shows a first
		// guess, so that it changes as rarely as possible: the snippet with the same source in the
		// note which is open, if there is one.
		const file = this.app.workspace.getActiveFile();
		const note = file ? this.notes.get(file) : undefined;
		const index = note?.candidates(state.key)[0];
		this.show(element, state, note && index !== undefined ? note.output(index) : null);
		return element;
	}

	connected(element: HTMLElement) {
		if (!this.states.has(element)) {
			return;
		}
		this.onScreen.add(element);
		this.pending.add(element);
		this.schedule();
	}

	disconnected(element: HTMLElement) {
		const state = this.states.get(element);
		if (!state) {
			return;
		}
		this.onScreen.delete(element);
		this.pending.delete(element);
		state.note?.slots.delete(element);
		state.note = null;
	}

	/** Called for every section of rendered Markdown. */
	postProcess(element: HTMLElement, context: MarkdownPostProcessorContext) {
		this.sections.set(element, context);
		const file = this.app.vault.getFileByPath(context.sourcePath);
		const note = file ? this.notes.get(file) : undefined;
		if (file && note) {
			// The sections which are not rendered again may have moved to other lines, which
			// matters for telling apart snippets with the same source.
			this.queueSlots(note, 'moved', this.pending);
			this.markDirty(file);
		}
	}

	/** The text of the note may have changed. */
	markDirty(file: TFile) {
		if (this.notes.has(file)) {
			this.dirty.add(file);
			this.schedule();
		}
	}

	/** The note has changed in the vault. */
	markModified(file: TFile) {
		const note = this.notes.get(file);
		if (note) {
			note.stale = true;
			this.markDirty(file);
		}
	}

	forget(file: TFile) {
		const note = this.notes.get(file);
		if (note) {
			this.notes.delete(file);
			this.dirty.delete(file);
			note.free();
		}
	}

	/** Convert everything again, with new options. */
	setOptions(options: RendererOptions) {
		this.options = options;
		for (const note of this.notes.values()) {
			note.free();
		}
		this.notes.clear();
		this.dirty.clear();
		this.standalone.free();
		this.standalone = new StandaloneConverter(options);
		for (const element of this.onScreen) {
			const state = this.states.get(element)!;
			state.note = null;
			state.shown = null;
			this.pending.add(element);
		}
		this.schedule();
	}

	/** Free the notes which have not been on screen for a while. */
	collectGarbage() {
		const now = Date.now();
		for (const [file, note] of this.notes) {
			if (note.slots.size > 0) {
				note.lastUsed = now;
			} else if (now - note.lastUsed > KEEP_UNUSED_NOTES_MS) {
				this.forget(file);
			}
		}
	}

	destroy() {
		for (const note of this.notes.values()) {
			note.free();
		}
		this.notes.clear();
		this.standalone.free();
	}

	/** The note an element belongs to, and the file of the note. */
	noteOf(element: HTMLElement): { file: TFile; note: NoteMath } | null {
		const note = this.states.get(element)?.note;
		if (note) {
			for (const [file, other] of this.notes) {
				if (other === note) {
					return { file, note };
				}
			}
		}
		return null;
	}

	private schedule() {
		if (!this.scheduled) {
			this.scheduled = true;
			// After the code which put the elements into the page has finished, but before the
			// page is drawn.
			queueMicrotask(() => this.update());
		}
	}

	private update() {
		this.scheduled = false;
		this.texts.clear();
		const queue = new Set(this.pending);
		this.pending.clear();
		try {
			for (const file of this.dirty) {
				const note = this.notes.get(file);
				if (note) {
					this.updateNote(file, note, null, queue);
				}
			}
			this.dirty.clear();
			while (queue.size > 0) {
				const batch = Array.from(queue);
				queue.clear();
				for (const element of batch) {
					if (element.isConnected) {
						this.resolve(element, queue);
					}
				}
			}
		} catch (error) {
			console.error('math-core: could not update the math', error);
		}
		if (this.usedMathJax) {
			this.usedMathJax = false;
			void finishRenderMath();
		}
	}

	/**
	 * Bring a note up to date with its text, and put the elements whose output may have changed
	 * into `queue`. Returns false if the text is not available right now.
	 */
	private updateNote(
		file: TFile,
		note: NoteMath,
		fallback: (() => string | null) | null,
		queue: Set<HTMLElement>,
	): boolean {
		const text = this.textOf(file, fallback);
		if (text === null) {
			this.load(file);
			return false;
		}
		this.queueSlots(note, note.update(text), queue);
		return true;
	}

	/** Put the elements of a note into `queue` which have to be matched again after a change. */
	private queueSlots(note: NoteMath, change: 'same' | 'moved' | 'changed', queue: Set<HTMLElement>) {
		if (change === 'same') {
			return;
		}
		for (const element of note.slots) {
			// An element whose source is unique in the note shows the same snippet as long as the
			// math of the note is the same.
			if (change === 'changed' || note.isAmbiguous(this.states.get(element)!.key)) {
				queue.add(element);
			}
		}
	}

	/**
	 * The current text of a note: preferably from a view in which the note is open, because that
	 * may have changes which are not saved yet.
	 */
	private textOf(file: TFile, fallback: (() => string | null) | null): string | null {
		let text = this.texts.get(file) ?? null;
		if (text !== null) {
			return text;
		}
		// The views of a note are not always in step: the reading view takes over the changes
		// made in an editor only when it renders the note again. The view the user works in is
		// the one which is up to date, and otherwise an editor.
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		let best: MarkdownView | null = null;
		let bestRank = 0;
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.file === file) {
				const rank = view === active ? 3 : view.getMode() === 'source' ? 2 : 1;
				if (rank > bestRank) {
					best = view;
					bestRank = rank;
				}
			}
		}
		if (best) {
			text = best.getViewData();
		}
		text ??= fallback?.() ?? null;
		if (text === null) {
			const note = this.notes.get(file);
			if (note && !note.stale) {
				text = note.text;
			}
		}
		if (text !== null) {
			this.texts.set(file, text);
		}
		return text;
	}

	/** Read a note which is not open anywhere, such as one which is embedded in another one. */
	private load(file: TFile) {
		if (this.loading.has(file)) {
			return;
		}
		this.loading.add(file);
		this.app.vault.cachedRead(file).then(
			(text) => {
				this.loading.delete(file);
				let note = this.notes.get(file);
				if (!note) {
					note = new NoteMath(this.options);
					this.notes.set(file, note);
				}
				note.update(text);
				for (const element of note.slots) {
					this.pending.add(element);
				}
				// The elements which waited for the note.
				for (const element of this.onScreen) {
					if (!this.states.get(element)!.note) {
						this.pending.add(element);
					}
				}
				this.schedule();
			},
			(error) => {
				this.loading.delete(file);
				console.error(`math-core: could not read ${file.path}`, error);
			},
		);
	}

	/** Match an element to its snippet, and show the output of the snippet. */
	private resolve(element: HTMLElement, queue: Set<HTMLElement>) {
		const state = this.states.get(element)!;
		const location = this.locate(element);
		let note: NoteMath | null = null;
		if (location) {
			note = this.notes.get(location.file) ?? null;
			if (!note) {
				note = new NoteMath(this.options);
				this.notes.set(location.file, note);
			}
			if (!this.updateNote(location.file, note, location.text, queue) || note.text === null) {
				note = null;
			}
		}
		if (state.note !== note) {
			state.note?.slots.delete(element);
			note?.slots.add(element);
			state.note = note;
		}
		const index = note && location ? this.pick(note, state.key, location.hint) : -1;
		this.show(element, state, index >= 0 ? note!.output(index) : null);
	}

	/** The index of the snippet which an element shows, or -1. */
	private pick(note: NoteMath, key: string, hint: () => Hint): number {
		const candidates = note.candidates(key);
		if (candidates.length <= 1) {
			return candidates[0] ?? -1;
		}
		const where = hint();
		const snippets = candidates.map((index) => ({ index, snippet: note.snippet(index)! }));
		const nearest = (offset: number) =>
			snippets.reduce((best, current) =>
				Math.abs(current.snippet.from - offset) < Math.abs(best.snippet.from - offset)
					? current
					: best,
			).index;
		switch (where.kind) {
			case 'offset': {
				const containing = snippets.find(
					({ snippet }) => snippet.from <= where.offset && where.offset <= snippet.to,
				);
				return containing ? containing.index : nearest(where.offset);
			}
			case 'lines': {
				const inLines = snippets.filter(
					({ snippet }) => snippet.line >= where.from && snippet.line <= where.to,
				);
				if (inLines.length > 0) {
					return inLines[Math.min(where.ordinal, inLines.length - 1)]!.index;
				}
				return snippets.reduce((best, current) =>
					Math.abs(current.snippet.line - where.from) <
					Math.abs(best.snippet.line - where.from)
						? current
						: best,
				).index;
			}
			case 'after': {
				const after = snippets.filter(({ snippet }) => snippet.from >= where.offset);
				if (after.length > 0) {
					return after[Math.min(where.ordinal, after.length - 1)]!.index;
				}
				return nearest(where.offset);
			}
			case 'ordinal':
				return candidates[Math.min(where.ordinal, candidates.length - 1)]!;
		}
	}

	/** Find out which note an element belongs to, and where in the note it is. */
	private locate(element: HTMLElement): Location | null {
		let section: HTMLElement | null = element.parentElement;
		while (section && !this.sections.has(section)) {
			section = section.parentElement;
		}
		const editorElement = element.closest<HTMLElement>('.cm-editor');
		const editor = editorElement ? editorOf(editorElement) : null;

		// Rendered Markdown: the reading view, embedded notes, callouts and tables in the editor,
		// and so on. The context of the post processor tells which note it is from.
		if (section && (!editorElement || editorElement.contains(section))) {
			const context = this.sections.get(section)!;
			const file = this.app.vault.getFileByPath(context.sourcePath);
			if (!file || file.extension !== 'md') {
				return null;
			}
			const container = section;
			const info = () => {
				try {
					return context.getSectionInfo(container);
				} catch {
					return null;
				}
			};
			return {
				file,
				text: () => info()?.text ?? null,
				hint: () => {
					const ordinal = this.ordinal(element, container);
					const lines = info();
					if (lines) {
						return { kind: 'lines', from: lines.lineStart, to: lines.lineEnd, ordinal };
					}
					if (editor && editor.file === file) {
						const offset = offsetOf(editor.view, container);
						if (offset !== null) {
							return { kind: 'after', offset, ordinal };
						}
					}
					const root = container.parentElement ?? container;
					return { kind: 'ordinal', ordinal: this.ordinal(element, root) };
				},
			};
		}

		// Live preview.
		if (editor?.file && editor.file.extension === 'md') {
			const { view, file } = editor;
			return {
				file,
				text: () => view.state.doc.toString(),
				hint: () => {
					const offset = offsetOf(view, element);
					return offset === null
						? { kind: 'ordinal', ordinal: 0 }
						: { kind: 'offset', offset };
				},
			};
		}
		return null;
	}

	/** The number of elements with the same source in front of `element` inside `scope`. */
	private ordinal(element: HTMLElement, scope: HTMLElement): number {
		const key = this.states.get(element)!.key;
		let count = 0;
		for (const other of Array.from(scope.querySelectorAll<HTMLElement>(SLOT_TAG))) {
			if (other === element) {
				break;
			}
			if (this.states.get(other)?.key === key) {
				count++;
			}
		}
		return count;
	}

	/**
	 * Show the given HTML in an element; with `null`, the output of the snippet converted on its
	 * own, without the rest of the note.
	 */
	private show(element: HTMLElement, state: SlotState, html: string | null) {
		html ??= this.standalone.convert(state.latex, state.display);
		if (html === state.shown) {
			return;
		}
		state.shown = html;
		if (this.options.fallbackToMathJax && html.startsWith(ERROR_PREFIX)) {
			try {
				element.replaceChildren(this.mathJax(state.latex, state.display));
				this.usedMathJax = true;
				return;
			} catch {
				// Show the error of math-core instead.
			}
		}
		const body = this.parser.parseFromString(html, 'text/html').body;
		element.replaceChildren(...Array.from(body.childNodes));
	}
}

function editorOf(element: HTMLElement): { view: EditorView; file: TFile | null } | null {
	const view = EditorView.findFromDOM(element);
	if (!view) {
		return null;
	}
	return { view, file: view.state.field(editorInfoField, false)?.file ?? null };
}

function offsetOf(view: EditorView, node: Node): number | null {
	try {
		return view.posAtDOM(node);
	} catch {
		return null;
	}
}
