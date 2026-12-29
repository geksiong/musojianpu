import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from '../src/index.js';

/** The tunes as printed elsewhere, without markings, so that a slip in a score does not go unnoticed. */
const TUNES: Record<string, string> = {
  jasmine: `
    3 3/5/ 6/1'/ 1'/6/ | 5 5/6/ 5 - | 3 3/5/ 6/1'/ 1'/6/ | 5 5/6/ 5 - |
    5 5 5 3/5/ | 6 6 5 - | 3 2/3/ 5 3/2/ | 1 1/2/ 1 - |
    3/2/ 1/3/ 2. 3/ | 5 6/1'/ 5 - | 2 3/5/ 2/3/ 1/6,/ | 5, - 6, 1 | 2. 3/ 1/2/ 1/6,/ | 5, - - - |`,
  songbie: `
    5 3/5/ 1' - | 6 1' 5 - | 5 1/2/ 3 2/1/ | 2 - - - | 5 3/5/ 1'. 7/ | 6 1' 5 - | 5 2/3/ 4. 7,/ | 1 - - - |
    6 1' 1' - | 7 6/7/ 1' - | 6/7/ 1'/6/ 6/5/ 3/1/ | 2 - - - | 5 3/5/ 1'. 7/ | 6 1' 5 - | 5 2/3/ 4. 7,/ | 1 - - - |`,
  'ode-to-joy': `
    3 3 4 5 | 5 4 3 2 | 1 1 2 3 | 3. 2/ 2 - | 3 3 4 5 | 5 4 3 2 | 1 1 2 3 | 2. 1/ 1 - |
    2 2 3 1 | 2 3/4/ 3 1 | 2 3/4/ 3 2 | 1 2 5, 3~ | 3 3 4 5 | 5 4 3 2 | 1 1 2 3 | 2. 1/ 1 - |`,
  'auld-lang-syne': `
    0 0 0 5, | 1. 1/ 1 3 | 2. 1/ 2 3 | 1. 1/ 3 5 | 6 - - 6 | 5. 3/ 3 1 | 2. 1/ 2 3 | 1. 6,/ 6, 5, | 1 - - 6 |
    5. 3/ 3 1 | 2. 1/ 2 6 | 5. 3/ 3 5 | 6 - - 6 | 5. 3/ 3 1 | 2. 1/ 2 3 | 1. 6,/ 6, 5, | 1 - - 0 |`
};

const melody = (text: string) =>
  parse(text).blocks.flatMap(b => (b.kind === 'music' ? b.measures : [])).map(m =>
    m.items.flatMap(i => (i.kind === 'note' ? [`${i.pitches.map(p => `${p.accidental ?? ''}${p.degree}^${p.octave}`)}:${i.duration.join('/')}${i.tie ? '~' : ''}`] : [])).join(' '));

it.each(Object.entries(TUNES))('%s has the printed melody', (name, tune) => {
  const score = readFileSync(new URL(`../examples/${name}.jianpu`, import.meta.url), 'utf8');
  expect(melody(score)).toEqual(melody(`M:4/4\n${tune}`));
});
