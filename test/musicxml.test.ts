import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { musicXml, parse } from '../src/index.js';

const write = (text: string) => musicXml(parse(text));
const all = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map(m => m[1] ?? m[0]);
const measures = (xml: string) => all(xml, /<measure [^>]*>\n([\s\S]*?)<\/measure>/g);
const length = (xml: string) => all(xml, /<duration>(\d+)/g).map(Number);

/** Each note in short: pitch, sign, length in quarters, type, ties. */
function notes(xml: string): string[] {
  const divisions = Number(/<divisions>(\d+)/.exec(xml)![1]);
  return all(xml, /<note>.*?<\/note>/g).map(n => {
    const get = (tag: string) => new RegExp(`<${tag}>([^<]*)`).exec(n)?.[1] ?? '';
    const alter = ({ '-2': 'bb', '-1': 'b', 1: '#', 2: '##' } as Record<string, string>)[get('alter')] ?? '';
    const pitch = n.includes('<rest') ? 'rest' : `${n.includes('<chord/>') ? '+' : ''}${get('step')}${alter}${get('octave')}`;
    const accidental = get('accidental') && `(${get('accidental')})`;
    const type = get('type') + '.'.repeat(n.split('<dot/>').length - 1);
    const ties = (n.includes('<tie type="stop"/>') ? '<' : '') + (n.includes('<tie type="start"/>') ? '>' : '');
    return n.includes('<grace') ? `grace ${pitch} ${type}` : `${pitch}${accidental} ${Number(get('duration')) / divisions} ${type} ${ties}`.trim();
  });
}

describe('notes', () => {
  it('joins a note and its dashes', () => {
    expect(notes(write('1 - - - | 2 - 3/ 4// 5// 0 | 0 -'))).toEqual([
      'C4 4 whole', 'D4 2 half', 'E4 0.5 eighth', 'F4 0.25 16th', 'G4 0.25 16th', 'rest 1 quarter', 'rest 2 half'
    ]);
  });
  it('ties lengths that no sign has, and across the barline', () => {
    expect(notes(write('1 - - - - | - 2'))).toEqual(['C4 4 whole >', 'C4 1 quarter <>', 'C4 1 quarter <', 'D4 1 quarter']);
    expect(notes(write('1~ | 1'))).toEqual(['C4 1 quarter >', 'C4 1 quarter <']);
  });
  it('ties only the notes of a chord that come back', () => {
    expect(notes(write('[135]~ [136]'))).toEqual(['C4 1 quarter >', '+E4 1 quarter >', '+G4 1 quarter', 'C4 1 quarter <', '+E4 1 quarter <', '+A4 1 quarter']);
  });
  it('spells notes in the key, with signs where the staff needs them', () => {
    expect(notes(write('K:F\n4 #4 4 =4 | 4')).map(n => n.split(' ')[0])).toEqual(['Bb4', 'B4(natural)', 'B4', 'Bb4(flat)', 'Bb4']);
    expect(notes(write('K:D\n#7 b3 ##4')).map(n => n.split(' ')[0])).toEqual(['C##5(double-sharp)', 'F4(natural)', 'G##4(double-sharp)']);
  });
  it('writes keys that have too many signs as their equal', () => {
    const xml = write('K:G#\n1 4');
    expect(xml).toContain('<fifths>-4</fifths>');
    expect(notes(xml).map(n => n.split(' ')[0])).toEqual(['Ab4', 'Db5']);
  });
  it('avoids triple signs', () => expect(notes(write('K:Cb\nbb7'))[0]).toBe('Ab4 1 quarter'));
  it('changes key inside a bar', () => {
    const xml = write('K:G\n1 [K:D] 1 | [K:F] 1');
    expect(all(xml, /<fifths>(-?\d)/g)).toEqual(['1', '2', '-1']);
    expect(notes(xml).map(n => n.split(' ')[0])).toEqual(['G4', 'D4', 'F4']);
  });
  it('writes tuplets', () => {
    const xml = write('(3:1/2/3/ 4');
    expect(all(xml, /<actual-notes>\d<\/actual-notes><normal-notes>\d/g)).toHaveLength(3);
    expect(all(xml, /<tuplet type="(\w+)"/g)).toEqual(['start', 'stop']);
    expect(length(xml)).toEqual([1, 1, 1, 3]);
  });
  it('puts grace notes on their side', () => {
    expect(notes(write('{/5}1 {5/6/}2 - {3} | 1'))).toEqual(['grace G4 16th', 'C4 1 quarter', 'grace G4 eighth', 'grace A4 eighth', 'D4 2 half', 'grace E4 16th', 'C4 1 quarter']);
    expect(write('{/5}1')).toContain('<grace slash="yes"/>');
  });
  it('beams notes as they are joined', () => {
    expect(all(write('5/6/ 5/.6// 5/ 6/'), /<beam number="\d">[^<]+/g)).toEqual([
      '<beam number="1">begin', '<beam number="1">end', '<beam number="1">begin', '<beam number="1">end', '<beam number="2">backward hook'
    ]);
  });
  it('writes an x without a pitch as a rest', () => expect(notes(write('x 1'))[0]).toBe('rest 1 quarter'));
});

describe('bars', () => {
  it('writes repeats and endings', () => {
    const bars = measures(write('M:2/4\n|: 1 2 | [1. 3 4 :| [2. 5 6 |]'));
    expect(bars.map(b => all(b, /<(?:repeat|ending)[^>]*>/g))).toEqual([
      ['<repeat direction="forward"/>'],
      ['<ending number="1" type="start">', '<ending number="1" type="stop"/>', '<repeat direction="backward"/>'],
      ['<ending number="2" type="start">', '<ending number="2" type="stop"/>']
    ]);
  });
  it('fills voices that are short or silent', () => {
    const xml = write('M:4/4\nV:1\nV:2\n[V:1] 1 2 3 4 | 1 - - - |]\n[V:2] 1 |');
    expect(notes(xml.slice(xml.indexOf('<part id="P1"')).replace(/<part id="P2">[\s\S]*/, ''))).toHaveLength(5);
    const second = xml.slice(xml.indexOf('<part id="P2"'));
    expect(measures(second).map(b => length(b).reduce((a, n) => a + n, 0))).toEqual([4, 4]);
    expect(second).toContain('<rest measure="yes"/>');
  });
  it('writes signs for all voices once', () => {
    const xml = write('V:1\nV:2\nQ:60\nP:A\n[V:1] 1 [Q:90] 2 !D.C.!|\n[V:2] 1 [Q:90] 2 !D.C.!|');
    for (const once of ['tempo="60"', 'tempo="90"', 'dacapo="yes"', '>A</words>']) expect(xml.split(once)).toHaveLength(2);
  });
  it('has free time', () => expect(write('M:none\n1 2 3')).toContain('<senza-misura/>'));
});

describe('markings', () => {
  it('uses signs where there are some, and names otherwise', () => {
    const xml = write('!pull,3,out!1 !lun!2 !tr,fermata!3');
    for (const part of ['<down-bow/>', '<fingering>3</fingering>', '>外</words>', '<tremolo type="single">3</tremolo>', '>轮</words>', '<trill-mark/>', '<fermata/>']) expect(xml).toContain(part);
  });
  it('places what happens during a note', () => {
    const xml = write('1 !p!- 2');
    expect(xml).toMatch(/<p\/><\/dynamics><\/direction-type><offset>1<\/offset>/);
    expect(notes(xml)).toHaveLength(2);
    expect(notes(write('1 !tr!- 2'))).toEqual(['C4 1 quarter >', 'C4 1 quarter <', 'D4 1 quarter']);
  });
  it('gives slurs that meet or nest their own numbers', () => {
    expect(all(write('((1 2) (3 4))'), /<slur [^>]*>/g)).toEqual([
      '<slur type="start" number="1"/>', '<slur type="start" number="2"/>', '<slur type="stop" number="2"/>',
      '<slur type="start" number="2"/>', '<slur type="stop" number="1"/>', '<slur type="stop" number="2"/>'
    ]);
  });
  it('writes lyrics and fingerings under the notes', () => {
    const xml = write('I:instrument guqin\nK:F\n5, 6,\nw: Twin-kle\nq: 散勾一 散挑二');
    expect(all(xml, /<syllabic>\w+<\/syllabic><text>[^<]*/g)).toEqual([
      '<syllabic>begin</syllabic><text>Twin', '<syllabic>single</syllabic><text>散勾一', '<syllabic>end</syllabic><text>kle', '<syllabic>single</syllabic><text>散挑二'
    ]);
    expect(xml).toContain('<sign>F</sign>');
  });
  it('escapes text', () => expect(write('T:a & <b>\n"x<y"1')).toMatch(/a &amp; &lt;b&gt;[\s\S]*x&lt;y/));
});

it('writes a score without notes', () => expect(write('')).toContain('<rest measure="yes"/>'));

it.each(readdirSync('examples').filter(f => f.endsWith('.jianpu')))('fills every bar of %s alike', name => {
  const score = parse(readFileSync(`examples/${name}`, 'utf8'));
  const xml = musicXml(score);
  const totals = xml.split('<part id=').slice(1).map(part => measures(part).map(b =>
    all(b, /<note>.*?<\/note>/g).filter(n => !n.includes('<chord/>') && !n.includes('<grace')).reduce((sum, n) => sum + length(n)[0]!, 0)));
  for (const t of totals) expect(t).toEqual(totals[0]);
  // Every sign has a type, and everything opened is closed.
  expect(all(xml, /<note>.*?<\/note>/g).filter(n => !n.includes('<type>') && !n.includes('measure="yes"'))).toEqual([]);
  for (const tag of ['slur', 'tie', 'tuplet']) expect(xml.split(`<${tag} type="start"`).length).toBe(xml.split(`<${tag} type="stop"`).length);
});
