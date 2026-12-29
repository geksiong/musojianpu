# musojianpu

A text format for jianpu (简谱, numbered notation), with a parser, an SVG renderer and playback in TypeScript. It has no runtime dependencies.

**[Try it in the editor](https://geksiong.github.io/musojianpu/)**: write on the left, see and hear the score on the right. **Practice** loops bars, counts in, clicks the beat and silences voices, so that you can play along.

![A duet for erhu and yangqin, drawn from examples/duet.jianpu](examples/duet.svg)

Guqin 减字 under the notes, from [`guqin-dual.jianpu`](examples/guqin-dual.jianpu):

![A guqin study with 减字 under numbered notation](examples/guqin-dual.svg)

A shakuhachi piece in the kana of the Kinko school, read in columns from the right, from [`shakuhachi-honkyoku.jianpu`](examples/shakuhachi-honkyoku.jianpu):

![A shakuhachi piece in columns of kana](examples/shakuhachi-honkyoku-kinko.svg)

It covers:

- melodies, chords, lyrics and several voices, with fingerings and other markings for erhu, pipa, guzheng, dizi and xiao
- guqin 减字, under the notes or alone in rows or columns
- shakuhachi fingerings of the Kinko and Tozan schools
- pages for printing
- playback: the notes with their times, with repeats played out, also as a MIDI file
- MusicXML, to go on in staff notation

## Documentation

- [Syntax](docs/syntax.md): how to write a score
- [API](docs/api.md): functions, options, the parsed score, SVG classes and diagnostics
- [`examples/`](examples): complete scores (`.jianpu`) with their drawings (`.svg`)
- [Changes](CHANGELOG.md): what is new in each version

## Install

The package is not on npm. Install it from GitHub, which also builds it:

```sh
npm install github:geksiong/musojianpu
```

To stay on one version, add its tag: `github:geksiong/musojianpu#v0.10.0`. From 0.8.0 on, tags hold the built files, so they also install with `--ignore-scripts`.

It is an ES module.

## Quick start

```ts
import { parse, render } from 'musojianpu';

const score = parse(`T:Example
K:G
M:4/4
| v3 3/5/ (6/1'/) 5 | 5 - - - |]`);

for (const d of score.diagnostics) {
  console.warn(`${d.line}:${d.column} ${d.severity}: ${d.message}`);
}

const svg = render(score, { width: 800 }); // an SVG document as a string
```

`parse()` never throws. It reports problems in `diagnostics` and still reads the rest of the score.

For printing, `renderPages(score)` returns an array of SVG documents, one per page, in the proportions of A4.

To hear the score in the browser, use the `Player` in `musojianpu/player`. For your own sounds, `playback(score)` gives every note with its pitch, start and length in seconds, and `midiFile(score)` writes a MIDI file. See the [API](docs/api.md#playback). To open the score as staff notation, in MuseScore for example, save what `musicXml(score)` returns as a `.musicxml` file.

## Views

`render` and `renderPages` take a `view` option:

| `view` | Draws | Needs |
|---|---|---|
| `'jianpu'` (default) | Numbered notation, with any 减字 or fingerings under the notes | |
| `'jianzi'` | 减字 alone, in rows | A score with 减字 |
| `'jianzi-vertical'` | 减字 alone, in ruled columns from right to left | A score with 减字 |
| `'shakuhachi'` | Kana in columns, as the Kinko or Tozan school prints them | `I:instrument shakuhachi` |

If a score does not have what the view needs, it is drawn as jianpu.

## Fonts

**减字** need the JianZiPu font, which comes with the package but is not in the JavaScript. Without it they show up as Latin letters and numbers. The surest way is to have them drawn as outlines, so that the SVG needs no font and looks the same everywhere, also in an `<img>` or on GitHub:

```ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JianziFont, parse, render } from 'musojianpu';

const file = fileURLToPath(import.meta.resolve('musojianpu/fonts/JianZiPu.ttf'));
const jianziFont = new JianziFont(readFileSync(file)); // in a browser: await (await fetch(url)).arrayBuffer()
const svg = render(parse(text), { jianziFont });
```

Create the `JianziFont` once and use it for every score. Each 减字 adds a few KB to the SVG. To keep SVGs smaller, leave the 减字 as text and do one of these instead:

- Load `musojianpu/fonts/JianZiPu.ttf` in your page under the name `JianZiPu`.
- Pass its URL as the `jianziFont` option. A browser does not load the font this way when the SVG is shown in an `<img>`.

**Other text** uses the viewer's fonts, so Chinese and Japanese text needs a font for that language installed.

## Development

```sh
npm install         # also builds dist
npm test            # run the tests
npm run typecheck   # check types in src, test and site
npm run build       # compile src to dist
npm run site        # start the editor on your computer
```

The editor is in `site/`. A push to `main` publishes it to GitHub Pages.

The tests need Node.js 22.12 or later, 24, or 26 and up.

Parsing starts in `src/parser.ts` and drawing in `src/render.ts`. `src/types.ts` describes the parsed score that connects them.

## License

MIT, see [`LICENSE`](LICENSE). The JianZiPu font in `fonts/` is by Nancy Yi Liang / Nellodee LLC and has its own license, the SIL Open Font License ([`fonts/JianZiPu-OFL.txt`](fonts/JianZiPu-OFL.txt)).
