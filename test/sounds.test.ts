import { describe, expect, it } from 'vitest';
import { parse } from '../src/index.js';
import { instrumentOf, soundOf } from '../src/sounds.js';

const of = (text: string, voice = '1') => {
  const score = parse(text);
  return instrumentOf(score, score.voices[Number(voice) - 1]!.id);
};

describe('instrumentOf', () => {
  it.each([
    ['erhu', 'erhu'], ['二胡', 'erhu'], ['高胡', 'gaohu'], ['中胡', 'zhonghu'], ['板胡', 'banhu'], ['京胡', 'jinghu'], ['小提琴', 'violin'], ['大提琴', 'cello'],
    ['dizi', 'dizi'], ['曲笛', 'dizi'], ['洞箫', 'xiao'], ['尺八', 'shakuhachi'], ['唢呐', 'suona'], ['笙', 'sheng'], ['flute', 'flute'], ['独唱', 'voice'],
    ['古琴', 'guqin'], ['扬琴', 'yangqin'], ['柳琴', 'liuqin'], ['琵琶', 'pipa'], ['中阮', 'ruan'], ['guzheng', 'guzheng'], ['古筝', 'guzheng']
  ])('knows %s', (name, instrument) => expect(of(`I:instrument ${name}\n1 2 |]`)).toBe(instrument));
  it('goes by the name of the voice first', () => {
    const text = 'I:instrument erhu\nV:1 name="琵琶"\nV:2 name="甲"\n[V:1] 1 |]\n[V:2] 1 |]';
    expect([of(text, '1'), of(text, '2')]).toEqual(['pipa', 'erhu']);
  });
  it('falls back to the guzheng, or the guqin with 减字', () => {
    expect(of('1 2 |]')).toBe('guzheng');
    expect(of('K:F\nx - |]\nq: 散挑七')).toBe('guqin');
  });
});

it('gives no two instruments the same sound', () => {
  const names = ['erhu', 'gaohu', 'zhonghu', 'banhu', 'jinghu', 'violin', 'cello', 'dizi', 'xiao', 'shakuhachi', 'flute', 'suona', 'sheng', 'voice', 'guqin', 'guzheng', 'pipa', 'liuqin', 'ruan', 'yangqin'] as const;
  expect(new Set(names.map(n => JSON.stringify(soundOf(n)))).size).toBe(names.length);
});
