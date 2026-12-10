# Math Core for Obsidian

Renders the LaTeX math in your notes as MathML with [math-core](https://github.com/tmke8/math-core), instead of with MathJax.

All the math of a note is converted together, as one document. This makes things work which don't with Obsidian's MathJax, which sees every formula on its own:

- **Equation numbers.** `equation`, `align`, `gather` and `multline` are numbered through the whole note, like in LaTeX.
- **References, also forward ones.** `\eqref{eq:euler}` shows the number of the equation with `\label{eq:euler}`, whether it is above or below the reference. A click on the reference scrolls to the equation.
- **Definitions.** A command defined with `\gdef` can be used in all the math after it in the note.
- **Live updates.** When you add, remove or edit an equation, the numbers and references in the rest of the note are updated right away, in Live Preview and in the reading view.

```markdown
Euler's identity $\eqref{eq:euler}$ follows from the formula below.

$$
\begin{align}
e^{ix} &= \cos x + i \sin x \label{eq:euler-formula} \\
e^{i\pi} + 1 &= 0 \label{eq:euler}
\end{align}
$$
```

Math is shown in New Computer Modern Math, the OpenType version of the font of LaTeX, which comes with the plugin in a version adapted to browsers.

## Settings

- **Equation numbers**: which display math is numbered: the environments `equation`, `align`, `gather` and `multline` (as with AMSmath; the default), all display math, or none. A number set with `\tag` is always shown.
- **Use the bundled math font**: turn this off to use the math font of your system instead.
- **Font size**: the size of math relative to the text around it.
- Advanced:
  - **Allow commands which browsers may render badly** (on by default): `\widetilde`, `\widecheck` and `\utilde`, whose output not every browser renders well. When this is off, they are errors.
  - **Keep definitions for the rest of the note** (off by default): a command defined with `\newcommand` outside of braces and environments stays defined in the math after it in the note, like one defined with `\gdef`. When this is off, it is defined only in its own formula, as in LaTeX.
  - **Combined symbols**: whether commands such as `\coloneqq` and `\cdots` are shown as single characters (≔ and ⋯), as with the LaTeX package `unicode-math`, or built from several symbols (the default).
  - **Maximum macro expansions** (default 1000): how many macros may be expanded in one formula before the conversion stops with an error, so that a macro which refers to itself does not run forever.
- **Macros**: commands which can be used in the math of every note. Each has a name, such as `abs`, written without the backslash, and a definition, such as `\left|#1\right|`, in which `#1`, `#2`, … stand for the arguments; with this one, `\abs{x}` becomes $\left|x\right|$. A macro which math-core does not accept is left out, with the error shown in its row.

## Notes and limitations

- Numbers and references are counted per note. A note which is embedded in another one (`![[Note]]`) keeps its own numbering.
- References are made with `\eqref`; math-core has no `\ref`.
- The plugin finds the math in a note with its own Markdown parser, which follows Obsidian's rules for `$…$` and `$$…$$` (no math in code, comments or the frontmatter). In unusual cases where the two disagree, a formula may be rendered without the context of the note, with `(??)` for its references.
- math-core does not support every command MathJax does. Unsupported math is shown in red, with the error as a tooltip. Missing commands can often be defined as **Macros**.
- MathML is rendered by the browser engine, so the result may differ a little from MathJax.

## Installation

Until the plugin is in the community catalog: download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/math-core/`, reload Obsidian and enable **Math Core** in **Settings → Community plugins**.

## Development

```bash
npm install
npm run dev     # build main.js and styles.css, and rebuild on changes
npm run build   # type-check and build for production
npm test        # unit tests (Node.js 22.18 or newer)
npm run lint
```

For testing, link or copy `main.js`, `manifest.json` and `styles.css` into the plugin folder of a vault.

The build puts the WebAssembly module of math-core into `main.js`, and the font into `styles.css`, because Obsidian installs only these files.

### How it works

Obsidian renders each formula by calling `MathJax.tex2chtml`. The plugin replaces that function: it returns a custom element, which shows the output of math-core. Once the element is on the page, the plugin works out which note, and which formula in it, the element belongs to (from the editor position in Live Preview, and from the section in the reading view). It keeps one [`InteractiveDocument`](https://www.npmjs.com/package/math-core-web-interactive) per note with all the math of the note. Whenever a note changes, the document reports which formulas have new output, and the elements on screen are updated, also those which Obsidian does not render again.

## Credits

- [obsidian-wypst](https://github.com/0xpapercut/obsidian-wypst), which showed how to replace the math renderer of Obsidian.
- The font is [New Computer Modern Math](https://ctan.org/pkg/newcomputermodern) by Antonis Tsolomitis, in a modified version from [math-core-fonts](https://github.com/tmke8/math-core-fonts).

## License

The plugin is under the MIT license (`LICENSE`). The bundled font is not: it is a modified version of New Computer Modern Math under the GUST Font License, which is the LaTeX Project Public License with a request to rename derived fonts. Its license and a list of the changes are in [`fonts/`](fonts/README.md), and a notice at the top of `styles.css` names it as modified.
