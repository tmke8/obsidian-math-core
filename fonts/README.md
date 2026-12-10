# Fonts

`NewCMMath-Book.woff2` is a **modified version** of New Computer Modern Math, Book weight, by Antonis Tsolomitis ([original](https://ctan.org/pkg/newcomputermodern)), patched for MathML in browsers by [math-core-fonts](https://github.com/tmke8/math-core-fonts). The changes are listed in `NewCMMath-Book-MODIFICATIONS.txt`.

The font is under the GUST Font License (`GUST-FONT-LICENSE.txt`), which is the LaTeX Project Public License 1.3c or later (`lppl.txt`) with a request to rename derived fonts. **The MIT license of the plugin does not apply to the files in this directory.**

The build embeds the font into `styles.css`, together with a comment that names the font as modified, summarises the changes and gives the addresses of the original and of the license.

## Updating the font

The files are copied from `NewComputerModernMath/` in math-core-fonts, after a build there:

```sh
python NewComputerModernMath/build.py
woff2_compress NewComputerModernMath/NewCMMath-Book.otf
```

Copy `NewCMMath-Book.woff2`, `NewCMMath-Book-MODIFICATIONS.txt`, `GUST-FONT-LICENSE.txt` and `lppl.txt` here. If the patches have changed, also update the comment above `@font-face` in `src/styles.css`.

The current copy was built from math-core-fonts commit `b8daee2` (New Computer Modern 8.1.1).
