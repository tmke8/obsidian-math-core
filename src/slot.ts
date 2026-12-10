/**
 * The element which Obsidian gets in place of the output of MathJax.
 *
 * It is a custom element so that the plugin learns whenever it is put into the page or taken out
 * of it: Obsidian keeps rendered math around and moves it between places, for example when it
 * re-renders a section of the reading view, so the plugin has to work out again which snippet of
 * which note the element shows whenever it appears.
 *
 * A custom element can be defined only once per window, but the plugin can be disabled and enabled
 * again, or updated. The class therefore does nothing but call the hook of the plugin instance
 * which is loaded right now.
 */

export const SLOT_TAG = 'math-core-math';

declare global {
	interface HTMLElementTagNameMap {
		[SLOT_TAG]: HTMLElement;
	}
}

export interface SlotHook {
	connected(element: HTMLElement): void;
	disconnected(element: HTMLElement): void;
}

const HOOK = Symbol.for('obsidian-math-core/slot-hook');

type HookHolder = { [HOOK]?: SlotHook };

export function setSlotHook(hook: SlotHook | undefined) {
	(window as HookHolder)[HOOK] = hook;
}

/**
 * Define the element. The plugin creates the elements in the main window, so that is where the
 * element is defined, even when the elements end up in a pop-out window.
 */
export function defineSlotElement() {
	if (window.customElements.get(SLOT_TAG)) {
		return;
	}
	const holder = window as HookHolder;
	window.customElements.define(
		SLOT_TAG,
		class extends HTMLElement {
			connectedCallback() {
				holder[HOOK]?.connected(this);
			}

			disconnectedCallback() {
				holder[HOOK]?.disconnected(this);
			}
		},
	);
}
