import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMath, mathKey } from '../src/parser.ts';

function snippets(text: string) {
	return extractMath(text).map(({ latex, display }) => [latex, display]);
}

test('inline math', () => {
	assert.deepEqual(snippets('Let $x$ and $y_1$ be.'), [
		['x', false],
		['y_1', false],
	]);
});

test('dollar amounts are not math', () => {
	assert.deepEqual(snippets('It costs $5 and $ 10.'), []);
	assert.deepEqual(snippets('From $a $ to $b$.'), [['a $ to $b', false]]);
	assert.deepEqual(snippets('Pay $x$5 or $y$.'), [['x$5 or $y', false]]);
});

test('escaped dollar signs', () => {
	assert.deepEqual(snippets('A \\$ sign and $\\$x$.'), [['\\$x', false]]);
});

test('display math on lines of its own', () => {
	const text = 'Text\n$$\n\\begin{equation}\na\n\\end{equation}\n$$\nMore $b$.';
	assert.deepEqual(snippets(text), [
		['\n\\begin{equation}\na\n\\end{equation}\n', true],
		['b', false],
	]);
});

test('display math with blank lines inside', () => {
	assert.deepEqual(snippets('$$\na\n\nb\n$$'), [['\na\n\nb\n', true]]);
});

test('display math inside a paragraph', () => {
	assert.deepEqual(snippets('See $$a$$ and $$\nb\n$$.'), [
		['a', true],
		['\nb\n', true],
	]);
});

test('inline math does not cross paragraphs', () => {
	assert.deepEqual(snippets('$a\n\nb$'), []);
	assert.deepEqual(snippets('$a\nb$'), [['a\nb', false]]);
	assert.deepEqual(snippets('- $a\n- b$'), []);
});

test('no math in code', () => {
	const text = [
		'```',
		'$x$',
		'$$',
		'```',
		'`$y$` and ``a ` $z$`` and $w$',
		'~~~~',
		'$v$',
		'~~~~',
	].join('\n');
	assert.deepEqual(snippets(text), [['w', false]]);
});

test('no math in comments and frontmatter', () => {
	const text = '---\ntitle: $a$\n---\n%% $b$\n$c$ %% <!-- $d$ --> $e$';
	assert.deepEqual(snippets(text), [['e', false]]);
});

test('math in callouts', () => {
	const text = '> [!note]\n> $$\n> a \\\\\n> b\n> $$\n> and $c$';
	assert.deepEqual(snippets(text), [
		['\na \\\\\nb\n', true],
		['c', false],
	]);
});

test('positions', () => {
	const text = 'ab $x$\n$$\ny\n$$';
	const spans = extractMath(text);
	assert.equal(text.slice(spans[0]!.from, spans[0]!.to), '$x$');
	assert.equal(spans[0]!.line, 0);
	assert.equal(text.slice(spans[1]!.from, spans[1]!.to), '$$\ny\n$$');
	assert.equal(spans[1]!.line, 1);
});

test('unclosed display math runs to the end', () => {
	assert.deepEqual(snippets('$$\na\nb'), [['\na\nb', true]]);
});

test('keys ignore whitespace and blockquote markers', () => {
	assert.equal(mathKey('\n a  +\n> b\n', true), mathKey('a + b', true));
	assert.notEqual(mathKey('a', true), mathKey('a', false));
});
