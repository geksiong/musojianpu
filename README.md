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

`convertLegacy(oldText)` translates scores from musobuddy's original notation. It returns `{ text, problems }`; a problem marked `error` means some music could not be carried over.

`examples/` holds musobuddy's sample scores, converted and rendered.

Text uses the viewer's fonts, so Chinese text needs a Chinese font installed.

`npm test`, `npm run typecheck`, `npm run build`
