import { MarkdownView, Plugin } from 'obsidian';
import { ID_PREFIX } from './note';
import type { MathRenderer } from './renderer';
import { SLOT_TAG } from './slot';

const REFERENCE = `${SLOT_TAG} a[href^="#"]`;
/**
 * The containers in which an equation is looked for, from the innermost on. A view in reading
 * mode keeps its editor (with rendered math) around, and the other way around, so the search is
 * limited to the mode that is shown.
 */
const SCOPES =
	'.markdown-embed, .hover-popover, .markdown-reading-view, .markdown-source-view, .workspace-leaf-content';

/**
 * Make the references to equations (`\eqref`) work: a click scrolls to the equation.
 *
 * The links point to the `id` of the equation, which Obsidian does not deal with by itself. In the
 * editor, a click on math would also move the cursor into it, so the links take the mouse button
 * from the editor.
 */
export function registerReferenceLinks(plugin: Plugin, renderer: MathRenderer) {
	const onMouse = (event: MouseEvent) => {
		const target = event.target as Element | null;
		const link = target?.closest?.<HTMLElement>(REFERENCE);
		if (!link || event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (event.type === 'click') {
			followReference(plugin, renderer, link);
		}
	};
	const register = (doc: Document) => {
		plugin.registerDomEvent(doc, 'mousedown', onMouse, { capture: true });
		plugin.registerDomEvent(doc, 'click', onMouse, { capture: true });
	};
	register(document);
	plugin.registerEvent(plugin.app.workspace.on('window-open', (win) => register(win.doc)));
}

function followReference(plugin: Plugin, renderer: MathRenderer, link: HTMLElement) {
	const href = link.getAttribute('href') ?? '';
	let id: string;
	try {
		id = decodeURIComponent(href.slice(1));
	} catch {
		id = href.slice(1);
	}
	const slot = link.closest<HTMLElement>(SLOT_TAG)!;
	const scope = slot.closest<HTMLElement>(SCOPES) ?? slot.doc.body;
	const selector = `[id="${CSS.escape(id)}"]`;

	// The equation is on screen, or at least rendered.
	const target = findVisible(scope, selector);
	if (target) {
		reveal(target);
		return;
	}

	// The equation is in a part of the note which is not rendered right now: scroll the view to
	// its line, and then to the equation itself.
	const found = renderer.noteOf(slot);
	const index = found ? found.note.findLabel(id.slice(ID_PREFIX.length)) : -1;
	const snippet = found?.note.snippet(index);
	if (!found || !snippet) {
		return;
	}
	let view: MarkdownView | null = null;
	plugin.app.workspace.iterateAllLeaves((leaf) => {
		if (
			!view &&
			leaf.view instanceof MarkdownView &&
			leaf.view.file === found.file &&
			leaf.view.containerEl.contains(slot)
		) {
			view = leaf.view;
		}
	});
	const markdownView = view as MarkdownView | null;
	if (!markdownView) {
		return;
	}
	if (markdownView.getMode() === 'preview') {
		markdownView.previewMode.applyScroll(snippet.line);
	} else {
		const position = { line: snippet.line, ch: 0 };
		markdownView.editor.scrollIntoView({ from: position, to: position }, true);
	}
	// Wait for the equation to be rendered.
	window.setTimeout(() => {
		const rendered = findVisible(markdownView.containerEl, selector);
		if (rendered) {
			reveal(rendered);
		}
	}, 100);
}

function findVisible(scope: HTMLElement, selector: string): HTMLElement | null {
	for (const element of Array.from(scope.querySelectorAll<HTMLElement>(selector))) {
		if (element.getClientRects().length > 0) {
			return element;
		}
	}
	return null;
}

function reveal(target: HTMLElement) {
	target.scrollIntoView({ block: 'center' });
	const equation = target.closest<HTMLElement>(SLOT_TAG) ?? target;
	equation.removeClass('math-core-flash');
	// Start the animation again, in case it is still running from an earlier click.
	void equation.offsetWidth;
	equation.addClass('math-core-flash');
	window.setTimeout(() => equation.removeClass('math-core-flash'), 1500);
}
