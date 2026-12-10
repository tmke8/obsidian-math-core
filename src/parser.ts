/**
 * Finding the math in the Markdown source of a note.
 *
 * The rules follow the ones of Obsidian's own Markdown parser as closely as is practical:
 *
 * - `$…$` is inline math. The opening `$` must not be followed by a space or a tab, and the
 *   closing `$` must not follow a space or a tab and must not be followed by a digit.
 * - `$$…$$` is display math, whether it is on lines of its own or inside a paragraph.
 * - A backslash escapes the character after it, so `\$` is a dollar sign.
 * - There is no math in code blocks, code spans, comments (`%%…%%` and `<!--…-->`) and the
 *   frontmatter.
 *
 * This file must not import anything, so that the tests can run it in Node directly.
 */

export interface MathSpan {
	/** The LaTeX source, as it is given to math-core. */
	latex: string;
	/** Whether this is display math (`$$…$$`). */
	display: boolean;
	/** Offset of the opening delimiter. */
	from: number;
	/** Offset right after the closing delimiter. */
	to: number;
	/** Line (counted from 0) of the opening delimiter. */
	line: number;
}

/**
 * A string which identifies a math snippet independently of incidental whitespace, and of the
 * blockquote markers at the start of lines when the math is in a blockquote or a callout.
 *
 * Obsidian does not give the plugin the position of a snippet it renders, only its LaTeX source,
 * and not always in exactly the form it has in the note. The key is what the snippets which
 * Obsidian renders are matched against the snippets in the note with.
 */
export function mathKey(latex: string, display: boolean): string {
	const normalized = latex
		.replace(/\n[ \t]*(?:>[ \t]?)+/g, '\n')
		.replace(/\s+/g, ' ')
		.trim();
	return (display ? 'D' : 'I') + normalized;
}

const FENCE = /^(`{3,}|~{3,})/;
/** The container markers at the start of a line: indentation and blockquote markers. */
const LINE_PREFIX = /^(?:[ \t]*>)*[ \t]*/;
/** A line which starts a new block, so that inline math cannot continue into it. */
const BLOCK_START = /^(?:#{1,6}(?:[ \t]|$)|[-*+][ \t]|\d{1,9}[.)][ \t]|\$\$|`{3,}|~{3,}|\||$)/;

export function extractMath(text: string): MathSpan[] {
	return new Scanner(text).run();
}

class Scanner {
	private readonly spans: MathSpan[] = [];
	private readonly lineStarts: number[] = [0];
	private readonly text: string;

	constructor(text: string) {
		this.text = text;
		for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
			this.lineStarts.push(i + 1);
		}
	}

	run(): MathSpan[] {
		const { text } = this;
		let i = this.skipFrontmatter();
		while (i < text.length) {
			if (i === 0 || text.charCodeAt(i - 1) === 10 /* \n */) {
				const next = this.lineStart(i);
				if (next !== i) {
					i = next;
					continue;
				}
			}
			i = this.inline(i);
		}
		return this.spans;
	}

	/** The offset after the frontmatter, if there is one, or 0. */
	private skipFrontmatter(): number {
		const match = /^---[ \t]*\r?\n/.exec(this.text);
		if (!match) {
			return 0;
		}
		const end = /^(?:---|\.\.\.)[ \t]*\r?$/m;
		const rest = this.text.slice(match[0].length);
		const close = end.exec(rest);
		if (!close) {
			return 0;
		}
		const after = match[0].length + close.index + close[0].length;
		return this.text.charCodeAt(after) === 10 ? after + 1 : after;
	}

	/**
	 * Deal with the constructs which can only begin at the start of a line: code blocks and
	 * display math on lines of its own. Returns the offset to continue at, which is `start` if
	 * the line is an ordinary one.
	 */
	private lineStart(start: number): number {
		const { text } = this;
		const lineEnd = this.lineEnd(start);
		const prefix = LINE_PREFIX.exec(text.slice(start, lineEnd))![0];
		const contentStart = start + prefix.length;
		const content = text.slice(contentStart, lineEnd);

		const fence = FENCE.exec(content);
		if (fence && !(fence[1]!.startsWith('`') && content.slice(fence[1]!.length).includes('`'))) {
			return this.skipCodeBlock(lineEnd, fence[1]!);
		}

		// Display math whose opening line has no other dollar sign: it ends at the next `$$`,
		// even after blank lines, and if there is none, at the end of the note.
		if (content.startsWith('$$') && !content.slice(2).replace(/^\$+/, '').includes('$')) {
			const open = contentStart + content.match(/^\$+/)![0].length;
			const close = this.findDoubleDollar(open, false);
			const end = close === -1 ? text.length : close;
			this.push(contentStart, open, end, close === -1 ? end : end + 2, true);
			return close === -1 ? text.length : end + 2;
		}
		return start;
	}

	private lineEnd(start: number): number {
		const end = this.text.indexOf('\n', start);
		return end === -1 ? this.text.length : end;
	}

	/** The offset after the code block whose opening fence ends at `openLineEnd`. */
	private skipCodeBlock(openLineEnd: number, fence: string): number {
		const { text } = this;
		let start = openLineEnd + 1;
		while (start < text.length) {
			const lineEnd = this.lineEnd(start);
			const line = text.slice(start, lineEnd);
			const content = line.slice(LINE_PREFIX.exec(line)![0].length).trimEnd();
			if (
				content.length >= fence.length &&
				content[0] === fence[0] &&
				/^(`+|~+)$/.test(content)
			) {
				return lineEnd + 1;
			}
			start = lineEnd + 1;
		}
		return text.length;
	}

	/** Look at the text at offset `i`, which is not at the start of a line; return where to go on. */
	private inline(i: number): number {
		const { text } = this;
		const c = text[i];
		if (c === '\\') {
			return i + 2;
		}
		if (c === '`') {
			return this.skipCodeSpan(i);
		}
		if (c === '%' && text[i + 1] === '%') {
			const close = text.indexOf('%%', i + 2);
			return close === -1 ? text.length : close + 2;
		}
		if (c === '<' && text.startsWith('<!--', i)) {
			const close = text.indexOf('-->', i + 4);
			return close === -1 ? text.length : close + 3;
		}
		if (c === '$') {
			return this.dollar(i);
		}
		return i + 1;
	}

	private skipCodeSpan(i: number): number {
		const { text } = this;
		let length = 0;
		while (text[i + length] === '`') {
			length++;
		}
		for (let j = i + length; j < text.length; ) {
			if (text.charCodeAt(j) === 10 && this.breaksParagraph(j + 1)) {
				break;
			}
			if (text[j] !== '`') {
				j++;
				continue;
			}
			let run = 0;
			while (text[j + run] === '`') {
				run++;
			}
			if (run === length) {
				return j + run;
			}
			j += run;
		}
		return i + length;
	}

	private dollar(i: number): number {
		const { text } = this;
		if (text[i + 1] === '$') {
			const close = this.findDoubleDollar(i + 2, true);
			if (close === -1) {
				return i + 2;
			}
			this.push(i, i + 2, close, close + 2, true);
			return close + 2;
		}
		const first = text[i + 1];
		if (first === undefined || first === ' ' || first === '\t' || first === '\n') {
			return i + 1;
		}
		for (let j = i + 1; j < text.length; j++) {
			const c = text[j];
			if (c === '\\') {
				j++;
			} else if (c === '\n') {
				if (this.breaksParagraph(j + 1)) {
					break;
				}
			} else if (c === '$') {
				const before = text[j - 1];
				const after = text.charCodeAt(j + 1);
				if (before !== ' ' && before !== '\t' && !(after >= 48 && after <= 57)) {
					this.push(i, i + 1, j, j + 1, false);
					return j + 1;
				}
			}
		}
		return i + 1;
	}

	/**
	 * The offset of the next `$$` from `from` on, which is not escaped with a backslash, or -1.
	 * With `inParagraph`, the search stops at the end of the paragraph.
	 */
	private findDoubleDollar(from: number, inParagraph: boolean): number {
		const { text } = this;
		for (let j = from; j < text.length; j++) {
			const c = text[j];
			if (c === '\\') {
				j++;
			} else if (c === '$' && text[j + 1] === '$') {
				return j;
			} else if (
				c === '\n' &&
				inParagraph &&
				this.breaksParagraph(j + 1) &&
				!this.lineContent(j + 1).startsWith('$$')
			) {
				return -1;
			}
		}
		return -1;
	}

	/** Whether the line which starts at `start` does not continue the paragraph before it. */
	private breaksParagraph(start: number): boolean {
		if (start >= this.text.length) {
			return true;
		}
		return BLOCK_START.test(this.lineContent(start).trimEnd());
	}

	/** The line which starts at `start`, without its container markers. */
	private lineContent(start: number): string {
		const line = this.text.slice(start, this.lineEnd(start));
		return line.slice(LINE_PREFIX.exec(line)![0].length);
	}

	private push(from: number, contentFrom: number, contentTo: number, to: number, display: boolean) {
		let latex = this.text.slice(contentFrom, contentTo);
		const line = this.lineOf(from);
		const lineText = this.text.slice(this.lineStarts[line], from);
		if (/^[ \t]*>/.test(lineText)) {
			// In a blockquote or a callout, the lines of the math start with the markers.
			latex = latex.replace(/\n[ \t]*(?:>[ \t]?)+/g, '\n');
		}
		this.spans.push({ latex, display, from, to, line });
	}

	private lineOf(offset: number): number {
		const { lineStarts } = this;
		let low = 0;
		let high = lineStarts.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (lineStarts[middle]! <= offset) {
				low = middle;
			} else {
				high = middle - 1;
			}
		}
		return low;
	}
}
