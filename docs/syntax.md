# MusoJianpu syntax

A text format for jianpu (简谱). It follows the structure of [ABC notation](https://abcnotation.com/wiki/abc:standard:v2.1), with scale degrees `1`-`7` in place of letter names. It is not valid ABC; see [Differences from ABC](#differences-from-abc).

- [Structure of a score](#structure-of-a-score)
- Music: [Notes](#notes) · [Groups](#groups) · [Bars](#bars) · [Markings](#markings)
- [Fields](#fields) · [Lyrics](#lyrics) · [Voices](#voices)
- Tablature: [Guqin 减字](#guqin-减字) · [Shakuhachi fingerings](#shakuhachi-fingerings)
- [Differences from ABC](#differences-from-abc)

## Structure of a score

```jianpu
T:茉莉花
T:Jasmine Flower
C:江苏民歌
I:instrument erhu
I:strings 5-2
K:G
M:4/4
Q:"柔美抒情地" 84

P:第一段
| !mp,out,1!v3 3/5/ (6/1'/) (1'/6/) | !out,3!v5 (5/6/) !3,vib!u5 - |
w: 好 一 朵 美 丽 的 _ 茉 莉 _ 花，
| !mf,out,3!v5 !3!u5 !3!v5 (3/5/) | !4,vib!u6 !4!v6 !3,dim!u5 - |]
w: 芬 芳 美 丽 _ 满 枝 桠，
```

A line that starts with a letter and a colon is a [field](#fields); any other line is music. Fields before the first music describe the whole score. `w:` and `q:` lines belong to the line of music above them. Each line of music starts a new line in the drawing, and is broken further if it is too long for the page.

## Notes

| Write | Meaning |
|---|---|
| `1` to `7` | Quarter note on that degree |
| `0` | Quarter rest |
| `5'` `5''` / `5,` `5,,` | One or two octaves up / down |
| `#4` `b7` `=4` | Sharp, flat, natural (`##` and `bb` for doubles) |
| `5/` `5//` | Eighth, sixteenth: each `/` halves the length and adds an underline |
| `5.` `5/.` | Dotted |
| `5 - -` | Each `-` extends the note by a quarter |
| `5~ \| 5` | Tie to the same pitch |
| `[135]` | Chord; length marks go after it, as in `[135]/` |

The order is always accidental, degree, octave, length, tie: `#4'/.~`. A note can have up to four `/` and two `.`. A plain digit is a quarter note in every meter.

**Accidentals** last until the end of the bar, for the same digit in the same octave: in `#4 4 4'` the first two are sharp and the third is not. `=` ends one early. A tie takes its accidental across the bar line, but only for the tied note. A key change inside a bar ends them all.

**Beams.** Notes shorter than a quarter share an underline when written without a space: `5/6/` is beamed and `5/ 6/` is not. Slur brackets, markings and grace notes don't break a beam.

## Groups

| Write | Meaning |
|---|---|
| `(1 2 3)` | Slur. Slurs can nest and can cross bars and lines |
| `(3:1/2/3/` | Triplet: the next 3 notes in the time of 2 |
| `(p:q:r:` | General form: p in the time of q, for the next r notes, e.g. `(3:2:2:1 2/` |
| `{56}1` | Grace notes before 1, drawn as sixteenths. `{5/6/}` makes them eighths |
| `{/5}1` | Slashed grace note |
| `1{2} \|` | Grace notes with no note after them in the bar, or before a `-`, follow the previous note |

Without q, tuplets of 2 or 4 take the time of 3; 3 takes 2; 5, 6 and 7 take 4; 8 takes 6; 9 takes 8. A tuplet has to end within its bar, and tuplets cannot be nested.

Grace notes hold only pitches and `/`. Markings go outside the braces.

## Bars

| Write | Meaning |
|---|---|
| `\|` `\|\|` `\|]` | Bar line, double bar, final bar |
| `\|:` `:\|` `::` | Repeat start, repeat end, both. `:\|\|:` and `:\|:` also work for both |
| `[1.` `[2.` `[1,2.` | Endings, at the start of a bar |

```jianpu
M:2/4
|: 1 2 | (3:3/4/5/ 6 | [1. 5 - :| [2. 1 - |]
```

Bars are checked against the meter. The first and last bars, and bars split by repeats, double bars or endings, may be short. A bar may continue on the next line if the line doesn't end in a bar line. With `M:none`, or no `M:` at all, bars can have any length.

## Markings

Markings go before the note: `!name!`, or several at once with `!mp,out,1!`. Chinese names work too: `!拉,外,一!`.

They can also go before a `-`. Each marking has several names; these tables give the short one and a Chinese one. [`src/decorations.ts`](../src/decorations.ts) lists them all. Unknown names are errors.

**Bowing, fingers and positions**

| Kind | Names |
|---|---|
| Bowing | `pull` 拉, `push` 推, `trem` 颤弓, `stacc` 顿弓, `spicc` 跳弓, `retake` 换弓, `pizz` 拨弦 |
| Finger | `0` 空弦, `1` to `4` 一指 to 四指 |
| String | `in` 内弦, `out` 外弦, `s1` to `s4` 一弦 to 四弦 |
| Position | `pos1` to `pos5` 一把 to 五把, `upper` 上把, `middle` 中把, `lower` 下把, `shift` 换把, `shiftup` 上换把, `shiftdown` 下换把 |

**Ornaments and techniques**

| Kind | Names |
|---|---|
| Ornament | `su` 上滑音, `sd` 下滑音, `sr` 回滑音, `vib` 揉弦, `pvib` 压揉, `tr` 颤音, `da` 打音, `fermata` 延长, `accent` 重音, `harm` 泛音, `aharm` 人工泛音 |
| Pipa, guzheng | `tan` 弹, `tiao` 挑, `gun` 滚, `lun` 轮指, `banlun` 半轮, `sao` 扫弦, `fu` 拂, `fen` 分, `zhi` 摭, `jiao` 绞弦, `sha` 煞音, `dai` 带起, `tuixian` 推弦, `laxian` 拉弦, `tuo` 托, `pi` 劈, `mo` 抹, `gou` 勾, `ti` 剔, `cuo` 大撮, `xiaocuo` 小撮, `yao` 摇指, `gua` 上刮, `guadown` 下刮, `huazhi` 花指, `arp` 琶音, `an` 按音, `dian` 点音 |
| Dizi, xiao | `breath` 换气, `circ` 循环换气, `tu` 单吐, `ktu` (single tonguing on "k"), `dtu` 双吐, `ttu` 三吐, `huashe` 花舌, `qizhen` 气震音, `die` 叠音, `zeng` 赠音, `li` 上历音, `lidown` 下历音, `duo` 剁音, `feizhi` 飞指, `bo` 波音 |

**Dynamics and navigation**

| Kind | Names |
|---|---|
| Dynamics | `ppp` `pp` `p` `mp` `mf` `f` `ff` `fff` `sfz`, `cresc` 渐强, `dim` 渐弱 |
| Tempo | `rit` 渐慢, `accel` 渐快, `atempo` 原速 |
| Hairpins | `!<(!` … `!<)!` and `!>(!` … `!>)!`, before the first and last notes |
| Start of a bar | `segno` `coda` |
| End of a bar | `tocoda` `fine` `D.C.` `D.C. al fine` `D.C. al coda` `D.S.` `D.S. al fine` `D.S. al coda` `segue` `attacca`, written after the last note: `5 - !D.C. al fine!\|` |

**Free text.** Use `"text"` above the note or `"_text"` below it.

**Shorthands.** `v` pull, `u` push, `T` trill, `H` fermata, `S` segno, `O` coda. `U:` defines your own for the lines after it, using any letter except `b` and `x`:

```jianpu
U:m = !out,vib!
M:4/4
| v1 u2 mv3 T5 | !<(!1 2 3 !<)!5 | "轻"6 - H5 - |]
```

## Fields

| Field | Meaning |
|---|---|
| `T:` | Title; further `T:` lines are subtitles |
| `C:` `Z:` | Composer (repeatable); arranger |
| `K:` | Key, the pitch of 1: `K:G`, `K:Bb`, `K:1=G`. There are no minor keys: for A minor write `K:C`. Default C |
| `M:` | Meter: `M:4/4`, or `M:none` for free rhythm. `M:C` is 4/4 and `M:C\|` is 2/2 |
| `Q:` | Tempo: `Q:84`, `Q:1/8=120`, `Q:"Andante" 72`. The number counts quarter notes unless you write another beat |
| `I:` | [Settings](#settings): `I:instrument erhu`, `I:strings 5-2` |
| `U:` | Shorthand |
| `V:` | [Voice](#voices): following lines belong to it |
| `P:` `N:` | Section heading; note printed as text |
| `w:` | [Lyrics](#lyrics) for the line above |
| `q:` | [Guqin 减字](#guqin-减字) or [shakuhachi fingerings](#shakuhachi-fingerings) for the line above |
| `X:` | Accepted and ignored |
| `%` | Comment to the end of the line; write `\%` for a percent sign in a field |

`K:`, `M:` and `Q:` can change mid-piece, on their own line or inline: `1 2 [K:D] 3 4`.

### Settings

These apply to the whole score. Write them before the music.

| Setting | Effect |
|---|---|
| `I:instrument` | Printed under the title. `erhu`, `pipa`, `guzheng`, `dizi`, `xiao`, `guqin` and `shakuhachi` are shown in Chinese. `shakuhachi` also makes `q:` lines hold fingerings, and `guzheng` leaves the bar lines open between voices, as between two hands |
| `I:strings` | Tuning. For guqin, seven digits set the pitch of the strings |
| `I:flute` | Length of a shakuhachi, such as `1.8尺`, which sets its pitch |
| `I:school` | `kinko` or `tozan`, for shakuhachi |
| `I:fingering` | Text printed with the settings above, such as the fingering of a dizi |

## Lyrics

Each Chinese character or kana is one syllable. Other words split at spaces and hyphens. Rests, extensions and grace notes take no syllable. Repeated `w:` lines are verses.

`_` or `*` skips a note, `|` jumps to the next bar, and `~` puts two words under one note.

```jianpu
M:4/4
| 1 1 5 5 | 6 6 5 - |
w: Twin-kle twin-kle | lit-tle star
w: 一闪一闪亮晶晶
```

## Voices

`V:` gives a voice an id and, if you like, a name. Write it on its own line, or as `[V:id]` at the start of a line of music.

```jianpu
V:1 name="二胡"
V:2 name="扬琴"
M:2/4
[V:1] 1 2 | 3 - |
[V:2] [135] 0 | [135] - |
```

Voices are drawn one above the other in each system, with the beats lined up. They are matched by bar number, so every voice needs the same number of bars. You can write them in turns, as above, or one whole voice after the other.

- Systems end where the first voice's lines end.
- A voice with no music in a system is left out of it. Write rests to keep it there.
- Key and tempo changes, endings and signs such as D.C. are written in every voice they apply to, but shown once if they are the same.
- A repeat sign or double bar in one voice is drawn in all of them.
- A heading (`P:`) goes before the bar that follows it, and a remark (`N:`) after the bar before it. Headings repeated for each voice are shown once.
- Bar lines run through all voices, except below a voice with lyrics and between the two hands of a guzheng (`I:instrument guzheng`).
- The 减字-only and shakuhachi views show the voices one after the other.

## Guqin 减字

A `q:` line puts 减字 under the notes. Write one token per note, separated by spaces. Rests and extensions take none, `_` skips a note and `|` jumps to the next bar.

```jianpu
I:instrument guqin
I:strings 5-6-1-2-3-5-6
K:F
M:4/4
| 5, 6, 1 2 | 6 1' [6,6] - |
q: 散勾一 散挑二 散勾三 散挑四 | 名十勾五,绰,吟 名十挑六,注 散撮二七
```

A token is written the way it is read aloud: how the string is held, the 徽, the stroke, the string. Movements follow after commas.

| Part | Written as |
|---|---|
| Held | `散` open, `泛` harmonic, or a finger: `大` `食` `中` `名` `跪` |
| 徽 | `九`, `十三`, `七六` (7.6), `七半` (7.5), `外` |
| Stroke | `勾` `剔` `抹` `挑` `打` `摘` `劈` `托` `历` `撮` `反撮` `轮` `滚` `拂` `锁` `拨` `如一` |
| String | `一` to `七`; two for `散撮一六`, `历七六` |
| Movements | `绰` `注` `吟` `猱` `撞` `上七六` `下九` `进复` `退复` `掐起` `带起` `罨` `泛起` `泛止` |

Digits work too (`名7.6勾6`), and so does hyphenated pinyin (`ming-7.6-gou-6`).

**撮 on an open and a stopped string.** Write both sides with a full-width `｜` between them, each where it should be drawn. A side with only a string number is open:

| Written as | Means |
|---|---|
| `撮名十六｜三` | string 6 stopped at 徽 10, string 3 open |
| `撮三｜名十六` | the same, with the open string on the left |
| `撮大九七｜名十四` | both stopped |
| `散撮一六`, `泛七撮一六` | both open, both harmonics at 徽 7 |

`反撮` and `拨` work the same way. The last character of a side is always the string, so `名九四六` is string 6 at 徽 9.4. The short form `名十撮三六` still works, with a warning, because it does not say which string is stopped; the first one is taken to be open.

**Pitch from 减字.** Write `x` for a note whose pitch should come from its 减字. It takes lengths, ties and markings like any other note, and prints as the jianpu digit:

```jianpu
I:instrument guqin
K:F
M:4/4
| x x x/ x/ x |
q: 散勾一 散挑三 名九勾三,绰 勾四 上七六
```

- A finger and 徽 carry over until they change, so `勾四` above is still 名九.
- A token without a stroke, like `上七六`, moves on the string played last.
- Between `泛起` and `泛止`, everything not marked `散` is a harmonic.
- `I:strings` sets the tuning, lowest string first. Without it, the strings are tuned 正调 (C D F G A c d).

Notes that have no 减字 appear in the 减字-only views as digits. These views mark the end of a bar with 、 and the end of a line of music with 。, so with `M:none` you can use both to show phrases. Repeats and navigation signs become words such as 从「再作.

## Shakuhachi fingerings

With `I:instrument shakuhachi`, the `q:` line holds fingerings instead. They line up in the same way, and `x` notes take their pitch from them.

```jianpu
I:instrument shakuhachi
I:flute 1.8尺 (D)
I:school kinko
K:F
M:none
x- x x x | x x x- |
q: ロ,ナヤシ ツメ レ ウ | 甲ロ ツ,ユリ 乙ロ
```

A token is the register, the kana and メリ or カリ, with techniques after commas.

| Part | Written as |
|---|---|
| Register | `乙` `甲` `大甲`; holds until the next one. A score starts in 乙 |
| Kinko names | `ロ` `ツ` `レ` `ウ` `チ` `リ` `ヒ` `ハ` `イ` `ル` `ア`, and numbered ones such as `五のヒ` `三のハ` |
| Tozan names | `ロ` `ツ` `レ` `チ` `ハ` `ピ` `タ` `四` `ウ` `ル` `ヒ` `イ` `ラ` |
| Techniques | `ユリ` `横ユリ` `縦ユリ` `回ユリ` `ナヤシ` `スリ上` `スリ下` `メリ込` `ソリ` `オトシ` `当り` `打ち` `押し` `切り` `コロコロ` `カラカラ` `コミ` `ムラ息` `玉音` `スリ` |

Romaji works too (`kan-tsu-meri`, `yuri`).

**The schools use メ differently,** so set `I:school kinko` (the default) or `I:school tozan`. On a 1.8 flute:

| Sounds | Kinko | Tozan |
|---|---|---|
| E♭ | `ツメ` | `ツ半` (半音, drawn as a small ツ) |
| E | `ツ中` | `ツメ` |
| B♭ | `リメ` | `ハ半` |
| B | `リ中` | `ハメ` |

`大メ` goes lowest and `カ` raises by a semitone. `I:flute` sets the length, and with it the pitch of everything: `1.8尺`, `二尺一寸`. Pitches follow published charts (Koga for Kinko, Neptune for Tozan); 大甲 fingerings vary from flute to flute.

The `shakuhachi` view shows the kana alone, in columns read from the right. Notes without a fingering get the usual one for their pitch.

- **Kinko** counts with dots: at the right on the beat, at the left between beats. A line through the kana halves its length, two lines quarter it.
- **Tozan** draws a line at the right for every beat, doubled for quarter-beats, and rules off the bars.
- With `M:none`, the line under a kana shows how long to hold it.
- Lyrics are left out, and a slur is only drawn if it stays within a bar.

## Differences from ABC

| Topic | Here | Why |
|---|---|---|
| Lengths | `/`, `.` and `-`; no numbers, no `L:` | `12` has to mean two notes |
| Ties | `~` | `-` extends a note |
| Tuplets | `(3:` with a colon | `(3` is a slur starting on 3 |
| Endings | `[1.` with a dot | `\|1` and `[1` look like notes |
| Accidentals | `#` `b` `=` | As printed in jianpu |
| Markings | `!a,b!` | `!a!!b!` gets long for fingering |
