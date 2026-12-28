import { JianziFont, midiFile, musicXml, parse, playback, render, renderPages, type Playback, type RenderOptions, type Score } from '../src/index.js';
import fontUrl from '../fonts/JianZiPu.ttf?url';
import { Player } from './player.js';
import { beatsOf, countIn, loopRange } from './practice.js';
import { forget, fromLink, load, save, sources, toLink, type Source } from './scores.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const text = $<HTMLTextAreaElement>('text');
const marks = $('marks');
const paper = $('paper');
const desk = $('desk');
const picker = $<HTMLSelectElement>('source');
const view = $<HTMLSelectElement>('view');
const playButton = $<HTMLButtonElement>('play');
const speed = $<HTMLInputElement>('speed');
const practice = $('practice');
const loop = $<HTMLInputElement>('loop');
const first = $<HTMLInputElement>('first');
const last = $<HTMLInputElement>('last');
const count = $<HTMLInputElement>('count');
const metronome = $<HTMLInputElement>('metronome');

let source: Source;
let score: Score;
let music: Playback | undefined;
let jianziFont: JianziFont | undefined;
/** Note that was clicked: playing starts here. */
let from: string | undefined;

const player = new Player(() => showPlaying(false));

// ---- Drawing ----

const NAMES = { jianpu: 'Jianpu', jianzi: '减字 in rows', 'jianzi-vertical': '减字 in columns', shakuhachi: 'Shakuhachi columns' };
type View = keyof typeof NAMES;

function views(): View[] {
  const signs = (kind: 'jianzi' | 'shakuhachi') => score.blocks.some(b =>
    b.kind === 'music' && b.measures.some(m => m.items.some(i => i.kind === 'note' && i[kind])));
  if (/shakuhachi|尺八/i.test(score.header.settings.instrument ?? '')) return ['jianpu', 'shakuhachi'];
  return signs('jianzi') ? ['jianpu', 'jianzi', 'jianzi-vertical'] : ['jianpu'];
}

async function needFont() {
  if (jianziFont || !views().includes('jianzi')) return;
  try {
    const response = await fetch(fontUrl);
    if (!response.ok) throw new Error(String(response.status));
    jianziFont ??= new JianziFont(await response.arrayBuffer());
    draw();
  } catch (error) {
    console.error('Could not load the 减字 font', error);
  }
}

function options(): RenderOptions {
  return { view: view.value as View, ...(jianziFont && { jianziFont }) };
}

function update() {
  score = parse(text.value);
  music = undefined;
  if (player.playing) stop();
  const possible = views();
  const chosen = view.value as View;
  if (possible.join() !== [...view.options].map(o => o.value).join()) {
    view.replaceChildren(...possible.map(v => new Option(NAMES[v], v)));
    view.value = possible.includes(chosen) ? chosen : 'jianpu';
  }
  $('views').hidden = possible.length < 2;
  void needFont();
  fitPractice();
  draw();
  problems();
}

function draw() {
  const style = getComputedStyle(desk);
  const room = desk.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  // The renderer escapes everything it takes from the text.
  paper.innerHTML = render(score, { ...options(), width: Math.round(Math.min(900, Math.max(340, room))), margin: room < 500 ? 16 : 32 });
  mark();
  markLoop();
}

const events = (id: string) => paper.querySelectorAll<SVGGElement>(`.mj-event[data-id="${CSS.escape(id)}"]`);

/** Shows the chosen note in the score and the text. */
function mark() {
  paper.querySelectorAll('.at').forEach(e => e.classList.remove('at'));
  let range: [number, number] | undefined;
  if (from) events(from).forEach(e => {
    e.classList.add('at');
    range = [Number(e.dataset.start), Number(e.dataset.end)];
  });
  const spots = score.diagnostics.map(d => ({ start: d.source.start, end: Math.max(d.source.end, d.source.start + 1), kind: d.severity as string }));
  if (range) spots.push({ start: range[0], end: range[1], kind: 'at' });
  spots.sort((a, b) => a.start - b.start);
  const parts: (Node | string)[] = [];
  let done = 0;
  for (const { start, end, kind } of spots) {
    if (end <= done) continue;
    const begin = Math.max(start, done);
    const element = document.createElement('mark');
    element.className = kind;
    element.textContent = text.value.slice(begin, end);
    parts.push(text.value.slice(done, begin), element);
    done = end;
  }
  marks.replaceChildren(...parts, text.value.slice(done));
}

function problems() {
  $('problems').replaceChildren(...score.diagnostics.map(d => {
    const button = document.createElement('button');
    button.className = d.severity;
    const place = document.createElement('span');
    place.textContent = `Line ${d.line}`;
    button.append(place, d.message);
    button.onclick = () => select(d.source.start, d.source.end);
    return button;
  }));
}

/** Selects part of the text and brings it into view. */
function select(start: number, end: number) {
  text.focus({ preventScroll: true });
  text.setSelectionRange(start, end);
  reveal(start);
}

function reveal(start: number) {
  const before = text.value.slice(0, start);
  const line = before.split('\n').length - 1;
  const style = getComputedStyle(text);
  const y = parseFloat(style.paddingTop) + line * parseFloat(style.lineHeight);
  if (y < text.scrollTop + 20 || y > text.scrollTop + text.clientHeight - 50) text.scrollTop = y - text.clientHeight / 2;
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = style.font;
  const x = measure.measureText(before.slice(before.lastIndexOf('\n') + 1)).width;
  if (x < text.scrollLeft || x > text.scrollLeft + text.clientWidth - 60) text.scrollLeft = Math.max(0, x - text.clientWidth / 2);
}

// ---- Playing ----


function play() {
  music ??= playback(score);
  if (!music.notes.length) return;
  player.speed = Number(speed.value) / 100;
  const looped = practising() && loop.checked ? loopRange(music.bars, music.duration, Number(first.value), Number(last.value)) : undefined;
  const { from: begin, to: end } = looped ?? { from: 0, to: Infinity };
  const start = music.events.find(e => e.id === from && e.start >= begin - 1e-6 && e.start < end - 1e-6)?.start ?? begin;
  player.start(score, music, {
    from: start, ...(looped && { loop: looped }),
    lead: practising() && count.checked ? countIn(music.bars, start) : [], beats: beatsOf(music.bars)
  });
  showPlaying(true);
  follow();
}

function stop() {
  player.stop();
  showPlaying(false);
}

function showPlaying(on: boolean) {
  playButton.textContent = on ? 'Stop' : 'Play';
  if (!on) paper.querySelectorAll('.playing').forEach(e => e.classList.remove('playing'));
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let following = 0;

function follow() {
  cancelAnimationFrame(following);
  const { events: all } = music!;
  const current = new Map<string, string>();
  let next = 0;
  let last = -1;
  const step = () => {
    if (!player.playing) return;
    const { position } = player;
    if (position < last) {
      next = 0;
      current.clear();
    }
    last = position;
    let changed = false;
    for (; next < all.length && all[next]!.start <= position + 0.01; next++) {
      const { id, voice } = all[next]!;
      // Some views leave out the dashes; the note before them stays lit.
      if (!events(id).length) continue;
      current.set(voice, id);
      changed = true;
    }
    if (changed) light([...current.values()]);
    following = requestAnimationFrame(step);
  };
  step();
}

function light(ids: string[]) {
  paper.querySelectorAll('.playing').forEach(e => e.classList.remove('playing'));
  const lit = ids.flatMap(id => [...events(id)]);
  lit.forEach(e => e.classList.add('playing'));
  const system = lit[0]?.closest('.mj-system') ?? lit[0];
  if (!system) return;
  // A frame of columns can be taller than the window, so there it is the note that matters.
  const target = system.getBoundingClientRect().height > innerHeight * 0.6 ? lit[0]! : system;
  const box = target.getBoundingClientRect();
  const top = Math.max(0, $('play').parentElement!.getBoundingClientRect().bottom);
  const bottom = Math.min(innerHeight, desk.getBoundingClientRect().bottom);
  if (box.top < top || box.bottom > bottom) target.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
}

// ---- Practising ----

/** What is set there only counts while it can be seen. */
const practising = () => !practice.hidden;
const measures = () => score.blocks.flatMap(b => (b.kind === 'music' ? b.measures : []));
const barOf = (id: string | undefined) => measures().find(m => m.items.some(i => i.kind !== 'change' && i.id === id))?.number;

/** Fits the loop and the list of voices to the score. */
function fitPractice() {
  const numbers = measures().map(m => m.number);
  const [low, high] = numbers.length ? [Math.min(...numbers), Math.max(...numbers)] : [1, 1];
  for (const input of [first, last]) Object.assign(input, { min: low, max: high });
  setLoop(first.value ? Number(first.value) : low, last.value ? Number(last.value) : low + 3);
  const box = $('voices');
  const old = new Map([...box.querySelectorAll('input')].map(i => [i.value, i.checked]));
  box.replaceChildren('Hear', ...score.voices.map(({ id, name }) => {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', value: id, checked: old.get(id) ?? true });
    label.append(input, name ?? id);
    return label;
  }));
  box.hidden = score.voices.length < 2;
  mute();
}

function setLoop(from: number, to: number) {
  const fit = (n: number) => Math.min(Number(first.max), Math.max(Number(first.min), Math.round(n) || 0));
  first.value = String(fit(from));
  last.value = String(Math.max(fit(from), fit(to)));
}

function markLoop() {
  paper.querySelectorAll('.looped').forEach(e => e.classList.remove('looped'));
  if (!practising() || !loop.checked) return;
  for (const { number, items } of measures()) {
    if (number < Number(first.value) || number > Number(last.value)) continue;
    for (const item of items) if (item.kind !== 'change') events(item.id).forEach(e => e.classList.add('looped'));
  }
}

function mute() {
  const boxes = [...$('voices').querySelectorAll('input')];
  player.muted = new Set(practising() && boxes.length > 1 ? boxes.filter(b => !b.checked).map(b => b.value) : []);
}

function loopChanged() {
  markLoop();
  if (player.playing) play();
}

function showPractice(on: boolean) {
  practice.hidden = !on;
  $('practise').setAttribute('aria-expanded', String(on));
  player.metronome = on && metronome.checked;
  mute();
}

// ---- Choosing a score ----

const edited = (s: Source) => load(`text:${s.id}`) !== undefined;

function list() {
  picker.replaceChildren(...sources.map(s => new Option(s.name + (s.id !== 'new' && edited(s) ? ' (edited)' : ''), s.id)));
  picker.value = source.id;
  $('revert').hidden = !edited(source);
}

function open(next: Source) {
  source = next;
  from = undefined;
  loop.checked = false;
  first.value = last.value = '';
  $('voices').replaceChildren();
  save('last', source.id);
  text.value = load(`text:${source.id}`) ?? source.original;
  text.scrollTo(0, 0);
  desk.scrollTo(0, 0);
  list();
  update();
}

// ---- Controls ----

text.addEventListener('input', () => {
  from = undefined;
  if (text.value === source.original) forget(`text:${source.id}`);
  else save(`text:${source.id}`, text.value);
  list();
  update();
});
text.addEventListener('scroll', () => {
  marks.style.transform = `translate(${-text.scrollLeft}px, ${-text.scrollTop}px)`;
});
picker.addEventListener('change', () => open(sources.find(s => s.id === picker.value)!));
$('revert').addEventListener('click', () => {
  if (!confirm('Throw away your changes to this score?')) return;
  forget(`text:${source.id}`);
  open(source);
});
view.addEventListener('change', draw);
playButton.addEventListener('click', () => (player.playing ? stop() : play()));
addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  if (player.playing) stop();
  else play();
});
speed.addEventListener('input', () => {
  $('percent').textContent = `${speed.value}%`;
  player.speed = Number(speed.value) / 100;
});
$('practise').addEventListener('click', () => {
  showPractice(!practising());
  save('practice', practising() ? 'on' : 'off');
  if (loop.checked) loopChanged();
});
loop.addEventListener('change', () => {
  const bar = barOf(from);
  if (loop.checked && bar !== undefined && (bar < Number(first.value) || bar > Number(last.value))) setLoop(bar, bar + 3);
  loopChanged();
});
for (const input of [first, last]) input.addEventListener('change', () => {
  // The bar that was just typed stays, and the other one makes way.
  if (input === last) setLoop(Math.min(Number(first.value), Number(last.value)), Number(last.value));
  else setLoop(Number(first.value), Number(last.value));
  loop.checked = true;
  loopChanged();
});
count.addEventListener('change', () => save('count', count.checked ? 'on' : 'off'));
metronome.addEventListener('change', () => {
  player.metronome = metronome.checked;
  save('metronome', metronome.checked ? 'on' : 'off');
});
$('voices').addEventListener('change', mute);
count.checked = load('count') === 'on';
metronome.checked = load('metronome') === 'on';
showPractice(load('practice') === 'on');

// Shift would select the text between two clicks.
desk.addEventListener('mousedown', e => { if (e.shiftKey) e.preventDefault(); });
desk.addEventListener('click', e => {
  const event = (e.target as Element).closest<SVGGElement>('.mj-event');
  if (e.shiftKey && practising() && event) {
    const [a, b] = [barOf(from) ?? Number(first.value), barOf(event.dataset.id)!];
    setLoop(Math.min(a, b), Math.max(a, b));
    loop.checked = true;
    loopChanged();
    return;
  }
  from = event?.dataset.id;
  mark();
  if (!event) return;
  // On a touch screen this would bring up the keyboard.
  if (!matchMedia('(pointer: coarse)').matches) select(Number(event.dataset.start), Number(event.dataset.end));
  else reveal(Number(event.dataset.start));
  if (player.playing) play();
});

$('share').addEventListener('click', async () => {
  const button = $('share');
  const link = await toLink(text.value);
  try {
    await navigator.clipboard.writeText(link);
    button.textContent = 'Link copied';
    setTimeout(() => { button.textContent = 'Copy link'; }, 2000);
  } catch {
    prompt('Copy this link:', link);
  }
});
function download(content: BlobPart, type: string, ending: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = `${(score.header.title ?? '').replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'score'}.${ending}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
$('download').addEventListener('click', () => download(render(score, { ...options(), color: '#111', background: '#fff' }), 'image/svg+xml', 'svg'));
$('midi').addEventListener('click', () => download(midiFile(score), 'audio/midi', 'mid'));
$('musicxml').addEventListener('click', () => download(musicXml(score), 'application/vnd.recordare.musicxml+xml', 'musicxml'));
const menu = $<HTMLDetailsElement>('save');
addEventListener('click', e => {
  const target = e.target as Element;
  if (!menu.contains(target) || target.closest('#save button')) menu.open = false;
});
menu.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !menu.open) return;
  menu.open = false;
  menu.querySelector('summary')!.focus();
});
const fillPages = () => { $('pages').innerHTML = renderPages(score, options()).join(''); };
addEventListener('beforeprint', fillPages);
addEventListener('afterprint', () => $('pages').replaceChildren());
$('print').addEventListener('click', () => print());

let width = desk.clientWidth;
new ResizeObserver(() => {
  if (desk.clientWidth === width) return;
  width = desk.clientWidth;
  draw();
}).observe(desk);

async function begin() {
  const shared = await fromLink(location.hash);
  if (shared !== undefined) {
    // Taken out of the address, so that reloading does not bring back the first version.
    history.replaceState(null, '', location.pathname);
    // The same link again keeps what was changed since.
    if (load('shared') !== shared) forget('text:shared');
    save('shared', shared);
  }
  const received = shared ?? load('shared');
  if (received !== undefined) sources.splice(1, 0, { id: 'shared', name: 'From a link', original: received });
  const wanted = shared !== undefined ? 'shared' : load('last') ?? 'jasmine';
  open(sources.find(s => s.id === wanted) ?? sources.find(s => s.id === 'jasmine')!);
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#score=')) location.reload(); });
void begin();
