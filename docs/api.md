# API

Everything here is exported from `musojianpu`, along with the types of the parsed score.

- [Parsing](#parsing)
- [Rendering](#rendering)
- [Working with the SVG](#working-with-the-svg)
- [Playback](#playback)
- [Guqin and shakuhachi](#guqin-and-shakuhachi)
- [Converting old scores](#converting-old-scores)
- [Diagnostics](#diagnostics)

## Parsing

### `parse(text: string): Score`

Reads a score written in the [MusoJianpu syntax](syntax.md). It never throws: problems are listed in `score.diagnostics` and the rest is still parsed.

| `Score` | Holds |
|---|---|
| `header` | Title, composers, key, meter, tempo and `I:` settings |
| `voices` | Id and name of each voice |
| `blocks` | Lines of music, headings (`P:`) and remarks (`N:`), in source order |
| `slurs` `tuplets` `hairpins` | Each has the ids of its first and last event, so it can cross bars and lines |
| `diagnostics` | [Problems](#diagnostics), in source order |

A line of music has `measures`, and a measure has `items`:

| `kind` | Is |
|---|---|
| `note` | A note, chord or rest. `pitches` is empty for a rest, and for an `x` whose pitch is unknown (`placeholder` is then true) |
| `extension` | A `-` |
| `change` | A new key, meter or tempo |

A pitch has the `accidental` that is written, or `carried` if one from earlier in the bar still counts. It sounds with `accidental ?? carried`.

Notes and extensions have an `id`, a `source` range (offsets into the text) and a `duration` in quarter notes. Durations are exact fractions, `[numerator, denominator]`: an eighth note is `[1, 2]`.

For example, to list all notes:

```ts
const notes = score.blocks
  .flatMap(block => (block.kind === 'music' ? block.measures : []))
  .flatMap(measure => measure.items)
  .filter(item => item.kind === 'note');
```

Ids are given out in order as the text is parsed. Editing the text can change them, so don't store them.

`src/types.ts` documents every field.

### `lookupDecoration(name: string): Decoration | undefined`

Finds a marking by any of its names: `lookupDecoration('拉')` gives `{ name: 'pull', category: 'bowing' }`. It does not know hairpins or navigation signs.

## Rendering

### `render(score: Score, options?: RenderOptions): string`

Draws a score as one SVG document. The height follows from the content.

| Option | Default | Meaning |
|---|---|---|
| `width` | `800` | Width in SVG units, at least 200 |
| `margin` | `32` | Space around the page |
| `color` | `'currentColor'` | Notes and text. The default follows the text colour of the page if the SVG is inline |
| `markingColor` | `'#C23E1E'` | Fingerings, bowings and other markings |
| `background` | none | Page background |
| `view` | `'jianpu'` | `'jianpu'`, `'jianzi'`, `'jianzi-vertical'` or `'shakuhachi'`; see [Views](../README.md#views) |
| `showHeader` | `true` | Title, composers, key, meter and tempo |
| `showMarkings` | `true` | Markings on the notes |
| `showLyrics` | `true` | Lyrics |
| `showBarNumbers` | `true` | Bar numbers at the start of each line after the first |
| `showJianzi` | `true` | 减字 or shakuhachi fingerings under the notes |
| `fingering` | `'chinese'` | Finger numbers as 一二三 (`'chinese'`) or 123 (`'arabic'`) |
| `jianziFont` | none | A [`JianziFont`](#new-jianzifontfile-arraybuffer--arraybufferview), to draw 减字 as outlines, or the URL of `JianZiPu.ttf`; see [Fonts](../README.md#fonts) |
| `school` | from `I:school` | `'kinko'` or `'tozan'`: whose signs the `shakuhachi` view uses. Fingerings written for the other school are converted |
| `columnHeight` | `520` | Height of the columns in the `jianzi-vertical` and `shakuhachi` views, at least 160 |

The 减字-only views leave out rhythm, dynamics and lyrics. The shakuhachi view shows rhythm but no lyrics.

### `renderPages(score: Score, options?: PageOptions): string[]`

Draws a score as pages of the same size, each an SVG document. Pages end between lines of music, and a heading stays with the music after it. It takes the options above and these:

| Option | Default | Meaning |
|---|---|---|
| `pageHeight` | `width × √2` | Height of a page in SVG units. The default has the proportions of A4 |
| `showPageNumbers` | `true` | "2 / 3" at the foot of each page, if there is more than one |
| `tighten` | `true` | Draw everything up to 12% smaller if that saves a last page with little on it |

In the views with columns, `columnHeight` is adjusted so that the columns fill the page.

## Working with the SVG

| Class | Element |
|---|---|
| `mj-event` | One note, rest or `-`. The 减字-only and shakuhachi views do not have one for every event |
| `mj-system` | One line of music, or one frame of columns |
| `mj-voice` | One voice within a system, in scores with several voices |
| `mj-slur` | A slur or tie |
| `mj-jianzi` `mj-fingering` | The 减字 or shakuhachi fingering of a note, with its source text as `<title>` |

Each `mj-event` has `data-id`, the id of the note in the score, and `data-start` and `data-end`, offsets into the source text. Use them for clicks, selection and playback highlighting:

```ts
container.innerHTML = render(score);
container.addEventListener('click', e => {
  const event = (e.target as Element).closest<SVGGElement>('.mj-event');
  if (event) editor.setSelectionRange(Number(event.dataset.start), Number(event.dataset.end));
});
```

## Playback

### `playback(score: Score, options?: PlaybackOptions): Playback`

Works out what the score sounds like. It makes no sound itself: give the notes to Web Audio, a sampler or a MIDI library.

| `Playback` | Holds |
|---|---|
| `notes` | What to play, in order of time: `id`, `voice`, `start` and `duration` in seconds, `midi` pitch, `velocity` (1 to 127), `grace` for grace notes and those passed in a sweep, `swell` for notes that get louder or softer, `bend` for slides, `vibrato`, `flutter`, `covered`, and `colour` |
| `events` | Every note, rest and `-` as it goes by: `id`, `voice`, `start` and `duration`, for highlighting |
| `bars` | The bars as they are played: `number`, `start` in seconds, `beats` (length in quarter notes), `key`, `meter`, and `tempo`, a list of points `{ beat, at }` that says at how many seconds from the start of the bar each beat falls |
| `duration` | Length of the whole in seconds |

`options.tempo` is the number of quarter notes per minute until the score gives a tempo, 80 by default.

- Repeats, endings and signs such as D.C. al fine are played out, so an `id` can come up more than once. After D.C. or D.S., repeats are not taken again and only the last ending is played.
- Tied notes are one entry in `notes`, with the `id` of the first.
- Dynamics, hairpins, accents, fermatas, staccato (`stacc`, `spicc`) and grace notes are played.
- A trill (`tr`) is a row of short notes that alternate with the next note of the major scale above. A tremolo (`trem`, `lun`, `yao`, `gun`) is a row of short repeated notes, and `banlun` one that stops after a moment. All of them have the `id` of the written note.
- Slides are in `bend`, a list of points `{ at, semitones }`: how far the sound is from `midi`, `at` seconds from the start of the note. It moves evenly between points and stays at the last. `su` slides in from the pentatonic note below, `sd` from the one above, and `sr` goes up to it and back.
- 减字 slide too: `绰` and `注` into the note, `进复` and `退复` away and back, and `上` and `下` to another 徽. A token without a stroke, such as `上七六` or `吟`, continues the note before it, under that note's `id`. For shakuhachi, `ナヤシ`, `スリ上`, `スリ下`, `メリ込`, `ソリ` and `オトシ` slide.
- Vibrato is in `vibrato`, a list of `{ at, duration, rate, low, high }`: from `at`, the pitch swings `rate` times a second between `low` and `high`, in semitones on top of `bend`. It comes from `vib`, `pvib` and `qizhen`, from `吟` and `猱`, and from the `ユリ` techniques. It is left out within trills and tremolo.
- A note that gets louder or softer while it sounds has a `swell`, a list of points `{ at, velocity }` that starts at its `velocity`; two points at the same time are a sudden change. A hairpin arrives as its last note begins, or at the end of a `-` if that is where it closes, so `!<(!1 - !<)!!>(!- !>)!-` swells and fades. Dynamics on a `-` count too. A plucked string cannot swell, so leave `swell` out for those.
- `cresc` and `dim` work like a hairpin, for their own voice, until the next dynamic, hairpin or `dim`/`cresc`, or else to the end of the section.
- `rit` and `accel` change the tempo evenly, for all voices, until the next `atempo`, `Q:` or `accel`/`rit`, or else to the end of the section (any barline other than `|`). They lead to the tempo of that `Q:` if it lies in their direction; otherwise `rit` slows to two thirds and `accel` speeds up to 1.4 times. `atempo` and a new section return to the last tempo given with `Q:`.
- `gua` and `guadown` sweep over the pentatonic strings, up or down: from one end of a chord to the other, or into a single note from an octave away. The strings on the way ring as long as the note. `li` and `lidown` are a quick run up or down the major scale into the note, from an octave away. A sweep takes no more than half of its note, so it is shorter where there is no time. The notes on the way have `grace` and the `id` of the written note.
- `huazhi` is a sweep down over four strings into the note, and `arp` spreads a chord from the lowest note to the highest.
- `da` and `bo` touch the next note of the major scale below or above and come back, `die` starts from the one above, and `zeng` ends with a soft higher note. These quick notes have `grace`.
- `sao` strums a chord from the lowest note up and `fu` from the highest down, much faster than `arp`. `tuixian` and `laxian` bend up to the next pentatonic note and back.
- `dtu` and `ttu` divide a note into two or three. `huashe` sets `flutter`, the number of times a second that the tongue interrupts the sound. `duo` is louder and falls quickly onto the note from the pentatonic one above. `撞` goes up to the next note of the scale and straight back.
- Ornaments on a `-` start there. The note goes on if it only slides or swings, and begins again for a trill, tremolo, tonguing, quick notes or a sweep.
- `colour` is for notes with a different sound: `'harmonic'` for `harm`, `aharm` and 减字 with `泛`, `'twisted'` for `jiao` (two strings twisted together, more noise than pitch) and `'choked'` for `sha` (a nail against the string). `midi` is the pitch as written.
- `dian` begins on the next note of the major scale above and drops to its own at once. `feizhi` sets `covered`, a list of `{ at, duration, semitones }`: each time a finger rubs past an open hole the note is lower by that much, and should sound duller and softer, until the finger has gone by. It is left out within trills, tremolo and tonguing. `an` changes nothing, as the note is written at the pitch the string is pressed to.
- The digit 1 lies between B♭3 and A4. It is an octave higher for the dizi, and for the guqin it is where the strings really sound.

```ts
const { notes, events } = playback(score);
const now = context.currentTime;
for (const { midi, start, duration } of notes) {
  const tone = new OscillatorNode(context, { frequency: 440 * 2 ** ((midi - 69) / 12) }); // without bend
  tone.connect(context.destination);
  tone.start(now + start);
  tone.stop(now + start + duration);
}
```

The player below does this with plucked, bowed and blown sounds.

### `new Player(ended?: () => void)`

Plays a score in the browser, with sounds made by Web Audio and no samples. It is a module of its own, so the rest of the library also works without a browser.

```ts
import { parse, playback } from 'musojianpu';
import { Player } from 'musojianpu/player';

const player = new Player(() => showStopped());
const score = parse(text);
button.onclick = () => player.start(score, playback(score));
```

| Member | |
|---|---|
| `start(score, music, part?)` | Plays from the start, or `part`: `from` in seconds, `loop` (`{ from, to }`, played over and over), `lead` (beats to count in) and `beats` (for the metronome). Browsers allow sound only after a click or key press |
| `stop()` | Stops. `ended` is only called when the music is over |
| `close()` | Stops and frees the audio, for when the player is no longer needed |
| `playing`, `position` | Whether it plays, and where: in seconds of the score, whatever the speed. Compare `position` with `events` to highlight notes |
| `speed = 1` | How fast, also while playing. The pitch stays the same |
| `muted = new Set()` | The ids of voices that are not heard, also while playing |
| `metronome = false` | Clicks on the `beats` |

The sound follows the name of the voice, or else `I:instrument`, in Chinese or pinyin:

- bowed: erhu, gaohu, zhonghu, banhu, jinghu, violin, cello
- blown: dizi, xiao, shakuhachi, flute, suona, sheng, and voice
- plucked or struck: guzheng, guqin, pipa, liuqin, ruan, yangqin

Scores that name no instrument sound like the guzheng, or like the guqin if they have 减字.

For the options of `start`, the same module has `loopRange(bars, duration, first, last)` for a loop from one bar to another, `countIn(bars, from)` for the beats before a start, and `beatsOf(bars)` for all beats. They take the `bars` of `playback`.

### `midiFile(score: Score, options?: PlaybackOptions): Uint8Array`

Writes what `playback` gives as a Standard MIDI File, with a track for each voice, for notation programs, sequencers and samplers.

- Bars and beats fall where they are written, with `rit`, `accel` and fermatas as changes of tempo. A bar of another length, such as a pickup, has its own time signature.
- Key signatures are written as major keys, like `K:`. A change after the first note of a bar shows from the next bar on.
- Repeats are played out.
- Slides and vibrato are pitch bends; the swells, 花舌 and 飞指 of bowed and blown instruments are changes of expression (controller 11). These count for a whole voice at a time, so the notes of a chord share them.
- Every voice gets the closest General MIDI sound to its instrument, such as Fiddle for erhu and Koto for guzheng, or a piano if there is none. `colour` is left out.

```ts
await writeFile('score.mid', midiFile(parse(text)));
```

## Staff notation

### `musicXml(score: Score): string`

Writes the score as MusicXML 4.0, with a part for each voice, for notation programs such as MuseScore.

- Pitches are those that `playback` gives, on a treble clef, or a bass clef if the voice lies low. Keys are major, like `K:`; a key with more than seven sharps or flats is written as its equal, so G♯ becomes A♭.
- A note and the `-` after it become one note, or tied notes where one sign cannot show the length. Beams are as the underlines were joined.
- Repeats, endings, D.C. and the like, slurs, ties, tuplets, grace notes, hairpins, dynamics, tempo and lyrics are kept. A sign that counts for all voices is in the first part.
- Bowing, fingers, strings, harmonics, trills, 打音 and 波音 (mordents), tremolo, fermatas, accents, breaths, double and triple tonguing and slides into a note use the signs of staff notation. 扫 and 拂 are arpeggios with their name. Any other marking is its Chinese name above the note.
- 减字 and shakuhachi fingerings are written out, as an extra line of lyrics.
- Headings and remarks go above the bar that follows. Subtitles, `I:` settings and remarks after the music are in `miscellaneous`, which programs may not show.
- A bar that is too short is filled with rests. An `x` without a pitch is a rest.

```ts
await writeFile('score.musicxml', musicXml(parse(text)));
```

## Guqin and shakuhachi

These functions return a `Map` by note id. None of them changes the score.

### `shiftFingerings(score: Score, steps: number): Map<string, ShiftedSign>`

Moves guqin 减字 or shakuhachi fingerings up or down by steps of the scale, to go with digits moved the same way. `token` is the new `q:` token. If no sign gives the new pitch, `unplayable` is true and `token` holds only what is left, such as 泛起 or shakuhachi techniques; it may be empty. An `x` note then needs a digit instead.

### `respellShakuhachi(score: Score, school: 'kinko' | 'tozan'): Map<string, string>`

Gives the `q:` tokens in the signs of a school. They sound the same. If you write them back into the text, change `I:school` too.

### `shakuhachiRegisters(score: Score): Map<string, ShakuhachiRegister>`

Gives the register of each fingered note, `'otsu'`, `'kan'` or `'daikan'`, whether it is written there or carried over.

### `spellJianzi(jianzi: Jianzi): { before: string[]; core?: string; after: string[] }`

Gives what to type in the JianZiPu font to draw a 减字: signs before the character, the character itself, and signs after it. You only need it if you draw 减字 yourself.

### `new JianziFont(file: ArrayBuffer | ArrayBufferView)`

Reads the content of `JianZiPu.ttf`, for the `jianziFont` option. It throws if the file is not a TrueType font or uses features that JianZiPu does not have; WOFF files do not work.

`path(text)` gives the outline of a text from `spellJianzi` as SVG path data, in units of 1/1000 of the font size, with y downwards from the baseline.

## Converting old scores

### `convertLegacy(text: string): LegacyConversion`

Translates a score from musobuddy's original notation. It returns `{ text, problems }`. Each problem has a `line` in the old text, a `message` and a `severity`: `error` means some music was lost, `warning` that the result is worth checking.

```ts
const { text, problems } = convertLegacy(oldText);
const score = parse(text);
```

## Diagnostics

Each diagnostic has a `severity`, a `code`, a `message` for people, a `source` range, and a `line` and `column` that count from 1.

### Errors

| Code | Cause |
|---|---|
| `unexpected-character` | A character that means nothing there, or a bracket or quote that is not closed |
| `bad-field` `unknown-field` | A field that cannot be read; `L:`, which this format does not have |
| `bad-inline-field` | An inline field other than `K`, `M` and `Q`, or `[V:…]` inside a line |
| `bad-length` | More than four `/` or two `.` |
| `bad-grace` | Something other than pitches in `{ }` |
| `nested-tuplet` | A tuplet inside a tuplet |
| `unmatched-slur` `unmatched-hairpin` | An end without a start |
| `empty-bar` | `:\|` or `\|]` with no bar to close |
| `misplaced-ending` `misplaced-mark` | An ending or navigation sign in the wrong part of a bar |
| `unknown-decoration` | An unknown marking; the message suggests a similar one if there is one |
| `stray-lyrics` `stray-jianzi` | `w:` or `q:` with no music before it |
| `bad-jianzi` `bad-fingering` | A `q:` token that cannot be read |

### Warnings

| Code | Cause |
|---|---|
| `bar-too-long` `bar-too-short` | A bar that does not fit the meter |
| `incomplete-tuplet` | The bar or line ends before the tuplet is full |
| `bad-tie` | A tie to a different pitch, or to nothing |
| `bad-rest` | A rest with an accidental, octave mark or tie |
| `single-chord` | A chord of one note, often an ending without its dot |
| `short-slur` `open-slur` `open-hairpin` | A slur on fewer than two notes; a slur or hairpin that is never closed |
| `stray-grace` `stray-marking` `stray-change` | Grace notes, a marking or a change with no note or music to belong to |
| `misplaced-ending` | An ending with no bar after it on the line |
| `lyrics-overflow` `jianzi-overflow` | More syllables or `q:` tokens than notes, in a bar or line |
| `duplicate-jianzi` | A second `q:` line for the same note |
| `unclear-pinch` | A 撮 that does not say which string is stopped |
| `unknown-pitch` | An `x` whose pitch cannot be worked out |
| `unknown-field` | An unknown field, which is ignored |
