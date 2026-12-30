# Changes

## Unreleased

### Changed

- **Every instrument has its own sound in the player.** Pipa, liuqin, ruan and yangqin no longer sound like the guzheng, and dizi, xiao, shakuhachi, flute, suona, sheng and voice no longer like each other. Gaohu, zhonghu, banhu, jinghu, violin and cello differ from the erhu. Erhu, guzheng and guqin are as they were.

## 0.10.0 (2026-12-29)

### New

- **A player for the browser.** `Player` in `musojianpu/player` plays a score with the sounds of the editor, with speed, loops, count-in, metronome and muting of voices. See the [API](docs/api.md#new-playerended---void).

## 0.9.1 (2026-12-29)

### Corrected

- The example scores: wrong notes in 茉莉花 (the second half), 送别, 欢乐颂 and 友谊地久天长, which now also has its chorus; the words under 美丽的; 揉弦 on open strings; and a 打音 on the lowest note of the xiao study. A test now compares the four tunes with printed versions.

## 0.9.0 (2026-12-29)

### New

- **MusicXML files.** `musicXml(score)` writes a score in staff notation, for MuseScore and other notation programs. In the editor it is in the new Save menu, with SVG and MIDI.
- **Practice tools in the editor.** Loop a few bars, count in, hear a metronome, and silence voices to play along.

## 0.8.0 (2026-12-28)

### New

- **MIDI files.** `midiFile(score)` writes a score for other music software, with its bars, key signatures, tempo changes, slides, vibrato and swells. The editor has a button for it.
- **Tone colours.** 泛音, 人工泛音, 绞弦, 煞音 and guqin harmonics have a `colour` in the playback, and their own sounds in the editor.
- **点音 and 飞指** are played. 按音 sounds as written.
- `playback` also gives the `bars` as they are played, with their key and the time of each beat.
- The release tag holds the built files, so it also installs with `--ignore-scripts`.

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
- The package builds itself when it is installed from GitHub, so `npm install github:geksiong/musojianpu` gives the latest version.
- An [API reference](docs/api.md).

### Corrected

- The example scores: bars of the wrong length, a digit that did not match its 减字, and missing string marks.
