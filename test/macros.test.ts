import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { initSync } from 'math-core-web-interactive';
import { checkMacros as check, readMacros } from '../src/macros.ts';
import type { MacroEntry } from '../src/macros.ts';
import type { MathOptions } from '../src/note.ts';

initSync({
	module: readFileSync(
		new URL('../node_modules/math-core-web-interactive/dist/math_core_bg.wasm', import.meta.url),
	),
});

const OPTIONS: MathOptions = {
	tags: 'ams',
	allowUnreliableRendering: true,
	globalGroup: false,
	unicodeSubstitution: 'never',
	maxExpansions: 1000,
};

function checkMacros(entries: MacroEntry[], options: Partial<MathOptions> = {}) {
	return check(entries, { ...OPTIONS, ...options });
}

test('accepts names without a backslash', () => {
	const { macros, errors } = checkMacros([
		['R', '\\mathbb{R}'],
		[' bb ', '\\mathbb{#1}'],
	]);
	assert.deepEqual([...macros], [
		['R', '\\mathbb{R}'],
		['bb', '\\mathbb{#1}'],
	]);
	assert.equal(errors.size, 0);
});

test('refuses a name with a backslash, and says to leave it out', () => {
	const { macros, errors } = checkMacros([['\\abs', '\\left|#1\\right|']]);
	assert.equal(macros.size, 0);
	assert.equal(errors.get(0), 'Leave out the backslash: abs');
});

test('leaves out only the macros math-core does not accept', () => {
	const { macros, errors } = checkMacros([
		['R', '\\mathbb{R}'],
		['R1', 'x'],
		['a', '\\foo'],
		['b', '\\R'],
	]);
	assert.deepEqual([...macros.keys()], ['R', 'b']);
	assert.deepEqual([...errors.keys()], [1, 2]);
	assert.match(errors.get(1)!, /Invalid macro name/);
	assert.match(errors.get(2)!, /Unknown command/);
});

test('a macro may use one defined after it', () => {
	const { macros, errors } = checkMacros([
		['a', '\\b'],
		['b', 'y'],
	]);
	assert.equal(macros.size, 2);
	assert.equal(errors.size, 0);
});

test('a name defined twice is an error on the second one', () => {
	const { macros, errors } = checkMacros([
		['R', '\\mathbb{R}'],
		[' R', '\\mathbb{C}'],
	]);
	assert.deepEqual([...macros], [['R', '\\mathbb{R}']]);
	assert.match(errors.get(1)!, /already defined/);
});

test('ignores empty rows, but not a definition without a name', () => {
	const { macros, errors } = checkMacros([
		['', ''],
		['  ', 'x'],
	]);
	assert.equal(macros.size, 0);
	assert.deepEqual([...errors.keys()], [1]);
});

test('checks the macros with the options they are used with', () => {
	const entries: MacroEntry[] = [['wt', '\\widetilde{#1}']];
	assert.equal(checkMacros(entries).errors.size, 0);
	const { macros, errors } = checkMacros(entries, { allowUnreliableRendering: false });
	assert.equal(macros.size, 0);
	assert.match(errors.get(0)!, /Unknown command "\\widetilde"/);
});

test('reads only well-formed macros from saved settings', () => {
	assert.deepEqual(readMacros(undefined), []);
	assert.deepEqual(readMacros('x'), []);
	assert.deepEqual(readMacros([['R', 'x'], ['a'], [1, 'y'], 'z', ['b', 'y']]), [
		['R', 'x'],
		['b', 'y'],
	]);
});
