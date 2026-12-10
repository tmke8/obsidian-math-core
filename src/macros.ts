import { InteractiveDocument } from 'math-core-web-interactive';
import type { MathOptions } from './note';

/**
 * A macro as the settings keep it: its name, without the backslash, and its definition, in which
 * `#1`, `#2`, … stand for the arguments.
 */
export type MacroEntry = [name: string, definition: string];

export interface CheckedMacros {
	/** The macros which math-core accepts, in the form its options take them. */
	macros: Map<string, string>;
	/** Why an entry is left out, by the index of the entry in the settings. */
	errors: Map<number, string>;
}

/** The macros in saved settings, with anything which is not a macro left out. */
export function readMacros(value: unknown): MacroEntry[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value
		.filter(
			(entry): entry is MacroEntry =>
				Array.isArray(entry) &&
				entry.length === 2 &&
				typeof entry[0] === 'string' &&
				typeof entry[1] === 'string',
		)
		.map(([name, definition]) => [name, definition]);
}

/**
 * Check the macros of the settings with math-core, with the options they will be used with (some
 * options decide which commands exist). Rows without a name or definition are ignored, since
 * they are still being filled in.
 *
 * math-core refuses all the macros if one of them is wrong, so the wrong ones are taken out one
 * after the other, until math-core accepts the rest.
 */
export function checkMacros(entries: readonly MacroEntry[], options: MathOptions): CheckedMacros {
	const errors = new Map<number, string>();
	/** The index of the entry which defines a name. */
	const defined = new Map<string, number>();
	entries.forEach(([rawName, definition], index) => {
		const name = rawName.trim();
		if (name === '') {
			if (definition.trim() !== '') {
				errors.set(index, 'The macro has no name.');
			}
		} else if (name.startsWith('\\') && name.length > 1) {
			// math-core would say that the name is invalid, which does not say what to do.
			errors.set(index, `Leave out the backslash: ${name.slice(1)}`);
		} else if (defined.has(name)) {
			errors.set(index, `\\${name} is already defined above.`);
		} else {
			defined.set(name, index);
		}
	});

	for (;;) {
		const macros = new Map<string, string>();
		for (const [name, index] of defined) {
			macros.set(name, entries[index]![1]);
		}
		const failure = tryMacros(macros, options);
		if (failure === null) {
			return { macros, errors };
		}
		// The error gives the definition in which it is, but not the name.
		const culprit = Array.from(defined).find(
			([, index]) => entries[index]![1] === failure.definition,
		);
		if (!culprit) {
			for (const index of defined.values()) {
				errors.set(index, failure.message);
			}
			return { macros: new Map(), errors };
		}
		errors.set(culprit[1], failure.message);
		defined.delete(culprit[0]);
	}
}

function tryMacros(
	macros: Map<string, string>,
	options: MathOptions,
): { message: string; definition?: string } | null {
	try {
		new InteractiveDocument({ ...options, macros }).free();
		return null;
	} catch (error) {
		return describeError(error);
	}
}

/** Read an error of math-core, which is an object of its own, not an `Error`. */
function describeError(error: unknown): { message: string; definition?: string } {
	const unknown = 'math-core does not accept the macro.';
	if (typeof error !== 'object' || error === null) {
		return { message: unknown };
	}
	const { message, context, free } = error as {
		message?: unknown;
		context?: unknown;
		free?: unknown;
	};
	const result = {
		message: typeof message === 'string' ? message : unknown,
		definition: typeof context === 'string' ? context : undefined,
	};
	if (typeof free === 'function') {
		free.call(error);
	}
	return result;
}
