/** Plays a score in the browser with sounds made on the spot, without samples. A module of its own, as only this one needs a browser. */
import type { Playback, PlaybackNote, Vibrato } from './playback.js';
import type { Beat } from './practice.js';
import { instrumentOf, soundOf, type HeldSound, type Instrument, type StringSound } from './sounds.js';
import type { Score } from './types.js';

export { beatsOf, countIn, loopRange, type Beat } from './practice.js';

const AHEAD = 0.25;
const LEAD_IN = 0.08;

/** What to play. All times are in seconds of the score. */
export interface Part {
  from?: number;
  /** Played over and over. `from` lies within it. */
  loop?: { from: number; to: number };
  /** Beats to count before the start, from `countIn`. */
  lead?: Beat[];
  /** The beats of the score, from `beatsOf`, for the metronome. */
  beats?: Beat[];
}

export class Player {
  private context?: AudioContext;
  private bus?: GainNode;
  private timer?: ReturnType<typeof setInterval>;
  private strings = new Map<string, { buffer: AudioBuffer; frequency: number }>();
  private noise?: AudioBuffer;
  private music?: Playback;
  private waves = new Map<HeldSound['wave'], PeriodicWave>();
  private instruments = new Map<string, Instrument>();
  private voices = new Map<string, GainNode>();
  private silent: ReadonlySet<string> = new Set();
  private next = 0;
  private part: Required<Omit<Part, 'loop'>> & Pick<Part, 'loop'> = { from: 0, lead: [], beats: [] };
  private nextLead = 0;
  private nextBeat = 0;
  /** `position` in the score sounds at `time` of the audio clock. There is one for now and, close to the end of a loop, one for the next time round. */
  private anchors: { position: number; time: number; first: number }[] = [];
  private rate = 1;
  /** Clicks on every beat. */
  metronome = false;

  /** `ended` is called when the music is over, but not after `stop`. */
  constructor(private ended: () => void = () => {}) {}

  get playing() { return this.bus !== undefined; }

  /** Seconds into the score, at its own tempo. It waits at the start while the beats are counted in. */
  get position() {
    const anchor = this.anchor;
    return anchor ? Math.max(anchor.first, this.at(anchor)) : 0;
  }

  private get anchor() {
    const now = this.context?.currentTime ?? 0;
    return this.anchors.findLast(a => a.time <= now) ?? this.anchors[0];
  }

  private at({ position, time }: { position: number; time: number }) {
    return position + Math.max(0, this.context!.currentTime - time) * this.rate;
  }

  /** 1 is the tempo of the score. Can change while playing. */
  set speed(rate: number) {
    const { anchor, context } = this;
    if (this.playing && anchor && context && context.currentTime > anchor.time) {
      const now = context.currentTime;
      const later = this.anchors.filter(a => a.time > now).map(a => ({ ...a, time: now + (a.time - now) * this.rate / rate }));
      this.anchors = [{ ...anchor, position: this.at(anchor), time: now }, ...later];
    }
    this.rate = rate;
  }

  /** The ids of voices that are not heard. Can change while playing. */
  set muted(voices: ReadonlySet<string>) {
    this.silent = voices;
    for (const [id, { gain }] of this.voices) gain.setTargetAtTime(voices.has(id) ? 0 : 1, this.context!.currentTime, 0.02);
  }

  /** Browsers allow sound only after a click or key press, so call this from one. `music` is the `playback` of the score. */
  start(score: Score, music: Playback, { from = 0, loop, lead = [], beats = [] }: Part = {}) {
    this.stop();
    const part = this.part = { from, loop, lead, beats };
    const context = this.context ??= new AudioContext();
    void context.resume();
    this.music = music;
    this.instruments = new Map(score.voices.map(v => [v.id, instrumentOf(score, v.id)]));
    const bus = this.bus = context.createGain();
    bus.gain.value = 0.8;
    const limiter = context.createDynamicsCompressor();
    bus.connect(limiter).connect(context.destination);
    this.voices = new Map(score.voices.map(({ id }) => {
      const gain = new GainNode(context, { gain: this.silent.has(id) ? 0 : 1 });
      const { body = [], level = 1 } = soundOf(this.instruments.get(id)!);
      const last = body.reduce<AudioNode>((from, [frequency, gain, Q]) => from.connect(new BiquadFilterNode(context, { type: 'peaking', frequency, gain, Q })), gain);
      last.connect(new GainNode(context, { gain: level })).connect(bus);
      return [id, gain];
    }));
    const position = Math.min(part.from, part.lead[0]?.at ?? part.from);
    this.anchors = [{ position, time: context.currentTime + LEAD_IN, first: part.from }];
    this.nextLead = 0;
    this.seek(part.from);
    this.schedule();
    this.timer = setInterval(() => this.schedule(), 60);
  }

  stop() {
    if (!this.bus || !this.context) return;
    clearInterval(this.timer);
    const { bus, context } = this;
    this.bus = undefined;
    bus.gain.setTargetAtTime(0, context.currentTime, 0.03);
    setTimeout(() => bus.disconnect(), 300);
  }

  /** Stops and gives the audio back to the browser. A later `start` begins afresh. */
  close() {
    this.stop();
    void this.context?.close();
    this.context = this.noise = undefined;
    this.strings.clear();
    this.waves.clear();
    this.voices.clear();
  }

  /** Goes to a place in the score, for the last of the anchors. */
  private seek(from: number) {
    const { notes } = this.music!;
    const { beats } = this.part;
    const first = <T>(list: T[], at: (item: T) => number) => {
      const found = list.findIndex(item => at(item) >= from - 1e-6);
      return found < 0 ? list.length : found;
    };
    this.next = first(notes, n => n.start);
    this.nextBeat = first(beats, b => b.at);
    // What is held over from before is still heard, unless it was plucked.
    for (const note of notes.slice(0, this.next)) {
      const left = note.start + note.duration - from;
      if (left < 0.05 || soundOf(this.instruments.get(note.voice)!).kind === 'string') continue;
      const { id, voice, velocity, colour, flutter } = note;
      this.play({ id, voice, velocity, colour, flutter, start: from, duration: left, midi: note.midi + (note.bend?.at(-1)?.semitones ?? 0) });
    }
  }

  private play(note: PlaybackNote) {
    const end = Math.min(note.start + note.duration, this.part.loop?.to ?? Infinity);
    this.sound(note, this.timeOf(note.start), (end - note.start) / this.rate);
  }

  /** When a place in the score sounds, this time round. */
  private timeOf(at: number) {
    const { position, time } = this.anchors.at(-1)!;
    return Math.max(this.context!.currentTime, time + (at - position) / this.rate);
  }

  private schedule() {
    const { context, music, part: { loop, lead, beats } } = this;
    if (!context || !music || !this.bus) return;
    for (;;) {
      const latest = this.anchors.at(-1)!;
      const horizon = latest.position + (context.currentTime + AHEAD - latest.time) * this.rate;
      const until = Math.min(horizon, loop ? loop.to - 1e-6 : Infinity);
      for (; this.nextLead < lead.length && lead[this.nextLead]!.at <= until; this.nextLead++) this.click(lead[this.nextLead]!);
      for (; this.nextBeat < beats.length && beats[this.nextBeat]!.at <= until; this.nextBeat++) if (this.metronome) this.click(beats[this.nextBeat]!);
      for (; this.next < music.notes.length && music.notes[this.next]!.start <= until; this.next++) this.play(music.notes[this.next]!);
      if (!loop || horizon < loop.to) break;
      const now = this.anchor!;
      this.anchors = [...(now === latest ? [] : [now]), latest, { position: loop.from, time: latest.time + (loop.to - latest.position) / this.rate, first: loop.from }];
      this.seek(loop.from);
    }
    if (!loop && this.position > music.duration + 0.6 * this.rate) {
      this.stop();
      this.ended();
    }
  }

  private click({ at, strong }: Beat) {
    const context = this.context!;
    const start = this.timeOf(at);
    const tone = new OscillatorNode(context, { type: 'square', frequency: strong ? 1760 : 1175 });
    const out = new GainNode(context, { gain: 0 });
    out.gain.setValueAtTime(strong ? 0.22 : 0.14, start);
    out.gain.exponentialRampToValueAtTime(0.001, start + 0.045);
    tone.connect(out).connect(this.bus!);
    tone.start(start);
    tone.stop(start + 0.05);
  }

  private sound(note: PlaybackNote, at: number, duration: number) {
    const context = this.context!;
    const frequency = 440 * 2 ** ((note.midi - 69) / 12);
    const loudness = (note.velocity / 127) ** 1.6;
    const out = context.createGain();
    const voice = this.voices.get(note.voice)!;
    const instrument = this.instruments.get(note.voice)!;
    const sound = soundOf(instrument);
    if (sound.kind === 'string') {
      // Once plucked, a string can only fade by itself.
      out.connect(voice);
      const { buffer, frequency: own } = this.string(note.midi, instrument, sound, note.colour);
      const end = at + duration + 0.25;
      const course = sound.course ?? [0];
      out.gain.setValueAtTime(loudness * 0.9 / Math.sqrt(course.length), at);
      out.gain.setTargetAtTime(0, at + duration, 0.1);
      for (const cents of course) {
        const speed = frequency / own * 2 ** (cents / 1200);
        const source = new AudioBufferSourceNode(context, { buffer, playbackRate: speed });
        this.bend(source.playbackRate, note, at, speed);
        note.vibrato?.forEach(v => this.swing(source.playbackRate, v, at, speed * Math.LN2 / 12));
        source.connect(out);
        source.start(at);
        source.stop(end + 0.3);
      }
      return;
    }

    const swell = context.createGain();
    out.connect(swell).connect(voice);
    note.swell?.forEach((point, i) => {
      const gain = (point.velocity / note.velocity) ** 1.6;
      if (!i) swell.gain.setValueAtTime(gain, at);
      swell.gain.linearRampToValueAtTime(gain, at + point.at / this.rate);
    });
    if (note.flutter) {
      const tongue = new OscillatorNode(context, { frequency: note.flutter });
      const flutter = new GainNode(context, { gain: 0.65 });
      tongue.connect(new GainNode(context, { gain: 0.35 })).connect(flutter.gain);
      swell.disconnect();
      swell.connect(flutter).connect(voice);
      tongue.start(at);
      tongue.stop(at + duration + 0.3);
    }
    const { wave } = sound;
    const rich = wave === 'sawtooth';
    const attack = Math.min(note.grace ? 0.015 : sound.attack, duration / 4);
    const peak = loudness * (rich ? 0.2 : 0.34) * (note.colour === 'harmonic' ? 0.8 : 1);
    const end = at + duration;
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(peak, at + attack);
    out.gain.setTargetAtTime(peak * 0.82, at + attack, 0.3);
    out.gain.setTargetAtTime(0, Math.max(at + attack, end - 0.02), 0.03);
    // A harmonic is close to a pure tone.
    const pure = note.colour === 'harmonic';
    const tone = new OscillatorNode(context, pure ? { type: rich ? 'triangle' : 'sine', frequency } : rich ? { type: wave, frequency } : { frequency, periodicWave: this.wave(wave) });
    this.bend(tone.frequency, note, at, frequency);
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: Math.min(9000, frequency * sound.open), Q: 0.8 });
    tone.connect(filter).connect(out);
    // Players let a held note swing a little even where nothing is written.
    const natural: Vibrato[] = sound.swing && note.duration > 0.5 && !note.grace ? [{ at: 0.25, duration: note.duration - 0.25, rate: 5, low: -sound.swing, high: sound.swing }] : [];
    (note.vibrato ?? (note.covered ? [] : natural)).forEach(v => this.swing(tone.detune, v, at, 100));
    if (note.covered) {
      const muffle = context.createGain();
      filter.disconnect();
      filter.connect(muffle).connect(out);
      for (const { at: from, duration: time, semitones } of note.covered) {
        const start = at + from / this.rate;
        for (const [parameter, open, closed] of [[tone.detune, 0, semitones * 100], [filter.frequency, filter.frequency.value, frequency * 1.2], [muffle.gain, 1, 0.6]] as const) {
          // A finger takes a moment to close the hole, so this does not click.
          parameter.setValueAtTime(open, start);
          parameter.linearRampToValueAtTime(closed, start + 0.006);
          parameter.setValueAtTime(closed, start + time / this.rate - 0.006);
          parameter.linearRampToValueAtTime(open, start + time / this.rate);
        }
      }
    }
    if (sound.air) {
      const breath = new AudioBufferSourceNode(context, { buffer: this.breath(), loop: true });
      const band = new BiquadFilterNode(context, { type: 'bandpass', frequency: frequency * 2, Q: 1.5 });
      const air = new GainNode(context, { gain: sound.air });
      if (sound.chiff && !note.grace) {
        air.gain.setValueAtTime(sound.air * sound.chiff, at);
        air.gain.setTargetAtTime(sound.air, at + attack, 0.04);
      }
      breath.connect(band).connect(air).connect(out);
      breath.start(at, Math.random());
      breath.stop(end + 0.3);
    }
    tone.start(at);
    tone.stop(end + 0.3);
  }

  /** Moves a frequency or speed along with a slide. */
  private bend(parameter: AudioParam, note: PlaybackNote, at: number, value: number) {
    note.bend?.forEach((point, i) => {
      const bent = value * 2 ** (point.semitones / 12);
      if (!i) parameter.setValueAtTime(bent, at);
      parameter.exponentialRampToValueAtTime(bent, at + point.at / this.rate);
    });
  }

  /** Adds a vibrato to a frequency, detuning or speed; `unit` is what a semitone is there. Its rate does not follow the speed of playing. */
  private swing(parameter: AudioParam, { at: from, duration, rate, low, high }: Vibrato, at: number, unit: number) {
    const context = this.context!;
    const start = at + from / this.rate;
    const end = start + duration / this.rate;
    const ease = Math.min(0.25, (end - start) / 3);
    const wave = new OscillatorNode(context, { frequency: rate });
    const middle = new ConstantSourceNode(context, { offset: 1 });
    for (const [source, amount] of [[wave, (high - low) / 2], [middle, (high + low) / 2]] as const) {
      if (!amount) continue;
      const depth = new GainNode(context, { gain: 0 });
      depth.gain.setValueAtTime(0, start);
      depth.gain.linearRampToValueAtTime(amount * unit, start + ease);
      depth.gain.setValueAtTime(amount * unit, end);
      depth.gain.linearRampToValueAtTime(0, end + 0.05);
      source.connect(depth).connect(parameter);
      source.start(start);
      source.stop(end + 0.1);
    }
  }

  /** A plucked string by Karplus and Strong: a short sound that goes round and loses its edge. */
  private string(midi: number, instrument: Instrument, sound: StringSound, colour?: PlaybackNote['colour']) {
    const id = `${midi} ${instrument} ${colour}`;
    let string = this.strings.get(id);
    if (!string) {
      const rate = this.context!.sampleRate;
      const frequency = 440 * 2 ** ((midi - 69) / 12);
      if (colour === 'harmonic' || colour === 'twisted') {
        this.strings.set(id, string = { buffer: this.partials(frequency, colour, !!sound.long), frequency });
        return string;
      }
      const period = Math.max(2, Math.round(rate / frequency - sound.dull));
      const buffer = this.context!.createBuffer(1, rate * sound.length, rate);
      const data = buffer.getChannelData(0);
      if (sound.touch) {
        const { place, soft } = sound.touch;
        for (let n = 1; n < period / 2; n++) {
          const amount = Math.sin(Math.PI * n * place) / n ** soft;
          const phase = Math.random() * 2 * Math.PI;
          for (let i = 0; i < period; i++) data[i]! += amount * Math.sin(2 * Math.PI * n * i / period + phase);
        }
      } else {
        let last = 0;
        for (let i = 0; i < period; i++) data[i] = last = last * 0.45 + (Math.random() * 2 - 1) * 0.55;
      }
      let mean = 0;
      for (let i = 0; i < period; i++) mean += data[i]! / period;
      for (let i = 0; i < period; i++) data[i]! -= mean;
      const keep = 0.001 ** (1 / (frequency * (colour === 'choked' ? 0.22 : Math.min(sound.ring.most, sound.ring.base + sound.ring.fall / frequency))));
      for (let i = period; i < data.length; i++) data[i] = keep * ((1 - sound.dull) * data[i - period]! + sound.dull * (data[i - period - 1] ?? 0));
      // A nail against the string makes it rattle.
      if (colour === 'choked') for (let i = 0; i < data.length; i++) data[i] = Math.tanh(data[i]! * 6) * 0.6 + (Math.random() - 0.5) * 0.5 * Math.exp(-i / rate / 0.03);
      let top = 0;
      for (const v of data) top = Math.max(top, Math.abs(v));
      for (let i = 0; i < data.length; i++) data[i]! *= 0.7 / top;
      this.strings.set(id, string = { buffer, frequency: rate / (period + sound.dull) });
    }
    return string;
  }

  /** Adds up single tones: a few clear ones for a harmonic, and many that clash for strings twisted together. */
  private partials(frequency: number, colour: 'harmonic' | 'twisted', ringing: boolean): AudioBuffer {
    const rate = this.context!.sampleRate;
    const long = ringing ? 5 : 3;
    /** How high, how loud, and seconds until it has faded to a third. */
    const tones = colour === 'harmonic'
      ? [[1, 1, long / 3], [2, 0.3, long / 6], [3, 0.12, long / 10], [4, 0.05, long / 16]]
      : [[1, 0.6, 0.2], [1.06, 0.6, 0.17], [1.52, 0.5, 0.13], [2.17, 0.5, 0.12], [2.83, 0.45, 0.1], [3.91, 0.4, 0.08], [5.27, 0.35, 0.06]];
    const buffer = this.context!.createBuffer(1, rate * (colour === 'harmonic' ? long : 1.5), rate);
    const data = buffer.getChannelData(0);
    for (const [ratio, amount, fade] of tones as [number, number, number][]) {
      const turn = 2 * Math.PI * frequency * ratio / rate;
      if (turn > 2.8) continue;
      for (let i = 0; i < data.length; i++) data[i]! += amount * Math.sin(turn * i) * Math.exp(-i / rate / fade);
    }
    if (colour === 'twisted') for (let i = 0; i < data.length; i++) data[i]! += (Math.random() - 0.5) * 1.6 * Math.exp(-i / rate / 0.05);
    let top = 0;
    for (const v of data) top = Math.max(top, Math.abs(v));
    // Clear tones last, so at the same height they would drown the other strings.
    const level = colour === 'harmonic' ? 0.17 : 0.6;
    const attack = rate * 0.003;
    const tail = data.length - rate * 0.05;
    for (let i = 0; i < data.length; i++) data[i]! *= level / top * Math.min(1, i / attack) * (i > tail ? (data.length - i) / (data.length - tail) : 1);
    return buffer;
  }

  private wave(loudness: number[]) {
    let wave = this.waves.get(loudness);
    if (!wave) this.waves.set(loudness, wave = new PeriodicWave(this.context!, { imag: [0, ...loudness], real: [0, ...loudness.map(() => 0)] }));
    return wave;
  }

  private breath() {
    if (!this.noise) {
      const rate = this.context!.sampleRate;
      this.noise = this.context!.createBuffer(1, rate * 2, rate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }
}
