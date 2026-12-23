# musojianpu

A jianpu (简谱, numbered notation) text format, parser and SVG renderer, with no runtime dependencies.

- [Syntax](docs/syntax.md)

```ts
import { parse, render } from 'musojianpu';

const score = parse('T:Example\nK:G\nM:4/4\n| v3 3/5/ (6/1\'/) 5 | 5 - - - |]');
score.diagnostics;                          // problems with line and column; parse() never throws
const svg = render(score, { width: 800 });  // an SVG document as a string
```

Each note is a `<g class="mj-event">` with `data-id`, `data-start` and `data-end`, the last two being offsets into the source text. Use them for click handling, selection and playback highlighting. See `RenderOptions` for colours and what to show.

`renderPages(score, options)` returns an array of SVG documents for printing, one per page. Pages end between lines of music. `pageHeight` defaults to the proportions of A4. If the last page has little on it, everything is drawn up to 12% smaller to save that page; `tighten: false` turns this off.

Scores with several voices (`V:`) are drawn with the voices one above the other and the beats lined up.

For guqin, `view: 'jianzi'` draws the 减字 alone in rows, and `view: 'jianzi-vertical'` in ruled columns from right to left. Both leave out rhythm, dynamics and lyrics.

For shakuhachi, `view: 'shakuhachi'` draws the kana in columns, the way the Kinko and Tozan schools print them, with the rhythm. `school: 'kinko' | 'tozan'` picks the signs and converts between them if needed.

减字 are drawn with the JianZiPu font, which is not part of the JavaScript. The package has it at `musojianpu/fonts/JianZiPu.ttf`. Either load it in your page under the name `JianZiPu`, or pass its URL as the `jianziFont` option to `render`. With a `data:` URL the SVG works on its own, about 750 KB larger. The font is by Nancy Yi Liang / Nellodee LLC, under the SIL Open Font License (`fonts/JianZiPu-OFL.txt`).

`convertLegacy(oldText)` translates scores from musobuddy's original notation. It returns `{ text, problems }`; a problem marked `error` means some music could not be carried over.

`respellShakuhachi(score, school)` gives the `q:` tokens in the signs of the other school, by note id, and `shakuhachiRegisters(score)` the register each fingered note is in. `shiftFingerings(score, steps)` moves guqin 减字 and shakuhachi fingerings by steps of the scale.

`examples/` holds musobuddy's sample scores, converted and rendered, and a duet.

Text uses the viewer's fonts, so Chinese text needs a Chinese font installed.

`npm test`, `npm run typecheck`, `npm run build`

## License

MIT, see `LICENSE`. The JianZiPu font in `fonts/` has its own license, the SIL Open Font License (`fonts/JianZiPu-OFL.txt`).
