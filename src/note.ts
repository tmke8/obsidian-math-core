import { InteractiveDocument } from 'math-core-web-interactive';
import { extractMath, mathKey, MathSpan } from './parser';

export interface Snippet extends MathSpan {
	key: string;
}

/** The options of math-core which the settings choose, apart from the macros. */
export interface MathOptions {
	/** Which display math gets an equation number automatically. */
	tags: 'ams' | 'all' | 'none';
	/** Allow commands whose output browsers may render badly, such as `\widetilde`. */
	allowUnreliableRendering: boolean;
	/** Keep commands defined with `\newcommand` for the snippets after the one defining them. */
	globalGroup: boolean;
	/** Whether commands such as `\coloneqq` become one Unicode character. */
	unicodeSubstitution: 'never' | 'conventional';
	/** How many macros may be expanded in one snippet before the conversion gives up. */
	maxExpansions: number;
}

/** The options which all documents of math-core are created with. */
export interface ConverterOptions extends MathOptions {
	/** Commands defined for all notes, by their names without the backslash. */
	macros: Map<string, string>;
}

/** The prefix of the `id`s of labelled equations, and of the links which refer to them. */
export const ID_PREFIX = 'math-core-';

export function createConverter(options: ConverterOptions): InteractiveDocument {
	const { macros, ...mathOptions } = options;
	const base = { ...mathOptions, throwOnError: false, idPrefix: ID_PREFIX };
	try {
		return new InteractiveDocument({ ...base, macros });
	} catch (error) {
		// The macros have been checked (see `checkMacros`), so this should not happen; if it does,
		// the math is better shown without the macros than not at all.
		console.error('math-core: the macros were not accepted', error);
		return new InteractiveDocument(base);
	}
}

/**
 * All the math of one note, converted by math-core as one document, so that equations are
 * numbered in order, references resolve, and `\gdef` defines commands for the rest of the note.
 */
export class NoteMath {
	private readonly doc: InteractiveDocument;
	private snippets: Snippet[] = [];
	private byKey = new Map<string, number[]>();
	/** The text the snippets were taken from, or null before there was any. */
	text: string | null = null;
	/** Set when the text in the vault has changed and must be read again. */
	stale = false;
	/** The math elements on screen which show snippets of this note. */
	readonly slots = new Set<HTMLElement>();
	/** When the note last had elements on screen, for freeing notes which are no longer shown. */
	lastUsed = Date.now();

	constructor(options: ConverterOptions) {
		this.doc = createConverter(options);
	}

	/**
	 * Take over a new text of the note. Returns `'same'` if the text has not changed, `'moved'` if
	 * the math is the same but may have moved within the text, and `'changed'` if the math has
	 * changed, so that any snippet may have new output or a new index.
	 */
	update(text: string): 'same' | 'moved' | 'changed' {
		this.stale = false;
		if (text === this.text) {
			return 'same';
		}
		this.text = text;
		const oldSnippets = this.snippets;
		const newSnippets = extractMath(text).map((span) => ({
			...span,
			key: mathKey(span.latex, span.display),
		}));
		this.snippets = newSnippets;
		this.byKey.clear();
		newSnippets.forEach((snippet, index) => {
			const list = this.byKey.get(snippet.key);
			if (list) {
				list.push(index);
			} else {
				this.byKey.set(snippet.key, [index]);
			}
		});

		// Only tell math-core about the snippets between the unchanged ones at the start and at
		// the end, so that it converts no more than it has to.
		const shorter = Math.min(oldSnippets.length, newSnippets.length);
		let same = 0;
		while (same < shorter && sameSnippet(oldSnippets[same]!, newSnippets[same]!)) {
			same++;
		}
		let sameAtEnd = 0;
		while (
			sameAtEnd < shorter - same &&
			sameSnippet(
				oldSnippets[oldSnippets.length - 1 - sameAtEnd]!,
				newSnippets[newSnippets.length - 1 - sameAtEnd]!,
			)
		) {
			sameAtEnd++;
		}
		const deleted = oldSnippets.length - same - sameAtEnd;
		const inserted = newSnippets.slice(same, newSnippets.length - sameAtEnd);
		if (deleted === 0 && inserted.length === 0) {
			return 'moved';
		}
		this.doc.splice(
			same,
			deleted,
			inserted.map(({ latex, display }) => ({ latex, displayStyle: display })),
		);
		return 'changed';
	}

	/**
	 * Whether there are several snippets with the given key, so that which of them an element
	 * shows depends on where the element is.
	 */
	isAmbiguous(key: string): boolean {
		return this.candidates(key).length > 1;
	}

	/** The indices of the snippets with the given key, in ascending order. */
	candidates(key: string): readonly number[] {
		return this.byKey.get(key) ?? [];
	}

	snippet(index: number): Snippet | undefined {
		return this.snippets[index];
	}

	/** The index of the snippet which defines the given label, or -1. */
	findLabel(label: string): number {
		const pattern = `\\label{${label}}`;
		return this.snippets.findIndex((snippet) => snippet.latex.includes(pattern));
	}

	/** The MathML of the snippet at `index`, or the HTML of its error. */
	output(index: number): string {
		return this.doc.get(index);
	}

	free() {
		this.doc.free();
	}
}

function sameSnippet(a: Snippet, b: Snippet): boolean {
	return a.latex === b.latex && a.display === b.display;
}

/** Converts snippets on their own, for math which belongs to no note. */
export class StandaloneConverter {
	private readonly doc: InteractiveDocument;

	constructor(options: ConverterOptions) {
		this.doc = createConverter(options);
		this.doc.insert(0, '', false);
	}

	convert(latex: string, display: boolean): string {
		this.doc.replace(0, latex, display);
		return this.doc.get(0);
	}

	free() {
		this.doc.free();
	}
}
