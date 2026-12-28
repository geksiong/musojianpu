# Changes

## 0.7.0 (2026-12-28)

### Changed

- **Sharps and flats last until the end of the bar.** In `#4 4 | 4`, the second 4 is now sharp too. Before, a sign counted only for the digit it was written on. It holds for the same digit in the same octave, until the bar ends, another sign replaces it or the key changes; a tie takes it across the barline. If you repeated a sign within a bar, nothing changes. If you left it out to mean a natural, write `=4`. In the parsed score, `carried` on a pitch is a sign that still counts from earlier.

### New

- **Playback.** `playback(score)` gives every note with its pitch, start, length and loudness, for Web Audio, a sampler or MIDI. Repeats, endings and D.C./D.S. are played out.
  - Dynamics, hairpins, `cresc`, `dim`, `rit`, `accel`, fermatas and accents are followed, and a held note can swell and fade.
  - Trills, tremolo, slides, vibrato, sweeps, strums, tonguing and other ornaments for erhu, pipa, guzheng, dizi and xiao are played, and so are the movements of guqin 减字 and shakuhachi techniques.
  - The [API](docs/api.md#playback) lists what each marking does and what is not played. Speeds and widths are estimates of common playing.
- **An editor** at https://geksiong.github.io/musojianpu/, to write a score, see it and hear it.
- **减字 as outlines.** Pass a `JianziFont` as `jianziFont`, and the SVG shows 减字 without a font, also in an `<img>` or on GitHub. A URL still works as before.
- The package can be installed straight from GitHub: `npm install github:geksiong/musojianpu`.
- An [API reference](docs/api.md), and an MIT license. The JianZiPu font keeps its own, the SIL Open Font License.

### Corrected

- The example scores: bars of the wrong length, a digit that did not match its 减字, and missing string marks.
