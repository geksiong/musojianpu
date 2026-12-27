/** Plays a score with sounds made on the spot, without samples. */
import type { Playback, PlaybackNote, Score, Vibrato } from '../src/index.js';

/** `ringing` is the guqin, whose strings sound long enough to slide along. */
type Timbre = 'plucked' | 'ringing' | 'bowed' | 'blown';

const AHEAD = 0.25;
const LEAD_IN = 0.08;

export function timbreOf(score: Score, voice: string): Timbre {
  const { name } = score.voices.find(v => v.id === voice) ?? {};
  for (const hint of [`${voice} ${name ?? ''}`, score.header.settings.instrument ?? '']) {
    if (/erhu|huqin|gaohu|zhonghu|banhu|jinghu|胡|violin|cello|提琴/i.test(hint)) return 'bowed';
    if (/dizi|xiao|flute|shakuhachi|suona|sheng|笛|[箫簫]|尺八|[唢嗩]|笙|voice|vocal|[唱声聲]/i.test(hint)) return 'blown';
    if (/guqin|古琴|七弦琴/i.test(hint)) return 'ringing';
    if (/guzheng|pipa|yangqin|ruan|liuqin|琴|[筝箏]|琵琶|阮/i.test(hint)) return 'plucked';
  }
  const jianzi = score.blocks.some(b => b.kind === 'music' && b.voice === voice && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.jianzi)));
  return jianzi ? 'ringing' : 'plucked';
}

export class Player {
  private context?: AudioContext;
  private bus?: GainNode;
  private timer = 0;
  private strings = new Map<string, { buffer: AudioBuffer; frequency: number }>();
  private noise?: AudioBuffer;
  private music?: Playback;
  private timbres = new Map<string, Timbre>();
  private next = 0;
  /** This position in the score sounds at this time of the audio clock. */
  private anchor = { position: 0, time: 0 };
  private rate = 1;

  constructor(private ended: () => void) {}

  get playing() { return this.bus !== undefined; }

  /** Seconds into the score, at its own tempo. */
  get position() {
    return this.anchor.position + (this.context ? Math.max(0, this.context.currentTime - this.anchor.time) * this.rate : 0);
  }

  set speed(rate: number) {
    if (this.playing && this.context && this.context.currentTime > this.anchor.time) {
      this.anchor = { position: this.position, time: this.context.currentTime };
    }
    this.rate = rate;
  }

  start(score: Score, music: Playback, from = 0) {
    this.stop();
    const context = this.context ??= new AudioContext();
    void context.resume();
    this.music = music;
    this.timbres = new Map(score.voices.map(v => [v.id, timbreOf(score, v.id)]));
    this.bus = context.createGain();
    this.bus.gain.value = 0.8;
    const limiter = context.createDynamicsCompressor();
    this.bus.connect(limiter).connect(context.destination);
    this.anchor = { position: from, time: context.currentTime + LEAD_IN };
    this.next = music.notes.findIndex(n => n.start >= from - 1e-6);
    if (this.next < 0) this.next = music.notes.length;
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), 60);
  }

  stop() {
    if (!this.bus || !this.context) return;
    clearInterval(this.timer);
    const { bus, context } = this;
    this.bus = undefined;
    bus.gain.setTargetAtTime(0, context.currentTime, 0.03);
    setTimeout(() => bus.disconnect(), 300);
  }

  private schedule() {
    const { context, music } = this;
    if (!context || !music || !this.bus) return;
    const horizon = this.position + AHEAD * this.rate;
    for (; this.next < music.notes.length && music.notes[this.next]!.start <= horizon; this.next++) {
      const note = music.notes[this.next]!;
      const at = this.anchor.time + (note.start - this.anchor.position) / this.rate;
      this.sound(note, Math.max(at, context.currentTime), note.duration / this.rate);
    }
    if (this.position > music.duration + 0.6 * this.rate) {
      this.stop();
      this.ended();
    }
  }

  private sound(note: PlaybackNote, at: number, duration: number) {
    const context = this.context!;
    const frequency = 440 * 2 ** ((note.midi - 69) / 12);
    const loudness = (note.velocity / 127) ** 1.6;
    const out = context.createGain();
    const timbre = this.timbres.get(note.voice);
    if (timbre === 'plucked' || timbre === 'ringing') {
      // Once plucked, a string can only fade by itself.
      out.connect(this.bus!);
      const { buffer, frequency: own } = this.string(note.midi, timbre === 'ringing');
      const source = new AudioBufferSourceNode(context, { buffer, playbackRate: frequency / own });
      this.bend(source.playbackRate, note, at, frequency / own);
      const end = at + duration + 0.25;
      out.gain.setValueAtTime(loudness * 0.9, at);
      out.gain.setTargetAtTime(0, at + duration, 0.1);
      const speed = frequency / own;
      note.vibrato?.forEach(v => this.swing(source.playbackRate, v, at, speed * Math.LN2 / 12));
      source.connect(out);
      source.start(at);
      source.stop(end + 0.3);
      return;
    }

    const swell = context.createGain();
    out.connect(swell).connect(this.bus!);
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
      swell.connect(flutter).connect(this.bus!);
      tongue.start(at);
      tongue.stop(at + duration + 0.3);
    }
    const bowed = timbre === 'bowed';
    const attack = Math.min(note.grace ? 0.015 : bowed ? 0.06 : 0.04, duration / 4);
    const peak = loudness * (bowed ? 0.2 : 0.34);
    const end = at + duration;
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(peak, at + attack);
    out.gain.setTargetAtTime(peak * 0.82, at + attack, 0.3);
    out.gain.setTargetAtTime(0, Math.max(at + attack, end - 0.02), 0.03);
    const tone = new OscillatorNode(context, { type: bowed ? 'sawtooth' : 'triangle', frequency });
    this.bend(tone.frequency, note, at, frequency);
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: Math.min(9000, frequency * (bowed ? 5 : 4)), Q: 0.8 });
    tone.connect(filter).connect(out);
    // Players let a held note swing a little even where nothing is written.
    const natural: Vibrato[] = note.duration > 0.5 && !note.grace ? [{ at: 0.25, duration: note.duration - 0.25, rate: 5, low: -0.06, high: 0.06 }] : [];
    (note.vibrato ?? natural).forEach(v => this.swing(tone.detune, v, at, 100));
    if (!bowed) {
      const breath = new AudioBufferSourceNode(context, { buffer: this.breath(), loop: true });
      const band = new BiquadFilterNode(context, { type: 'bandpass', frequency: frequency * 2, Q: 1.5 });
      breath.connect(band).connect(new GainNode(context, { gain: 0.16 })).connect(out);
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

  /** A plucked string by Karplus and Strong: a burst of noise that goes round and loses its edge. */
  private string(midi: number, ringing: boolean) {
    const id = `${midi}${ringing}`;
    let string = this.strings.get(id);
    if (!string) {
      const rate = this.context!.sampleRate;
      const frequency = 440 * 2 ** ((midi - 69) / 12);
      const period = Math.max(2, Math.round(rate / frequency - 0.5));
      const buffer = this.context!.createBuffer(1, rate * (ringing ? 8 : 4), rate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < period; i++) data[i] = last = last * 0.45 + (Math.random() * 2 - 1) * 0.55;
      let mean = 0;
      for (let i = 0; i < period; i++) mean += data[i]! / period;
      for (let i = 0; i < period; i++) data[i]! -= mean;
      const keep = 0.001 ** (1 / (frequency * (ringing ? 14 : Math.min(6, 900 / frequency + 1.2))));
      for (let i = period; i < data.length; i++) data[i] = keep * 0.5 * (data[i - period]! + (data[i - period - 1] ?? 0));
      let top = 0;
      for (const v of data) top = Math.max(top, Math.abs(v));
      for (let i = 0; i < data.length; i++) data[i]! *= 0.7 / top;
      this.strings.set(id, string = { buffer, frequency: rate / (period + 0.5) });
    }
    return string;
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
