import type { Decoration, DecorationCategory, NavigationMark } from './types.js';

/** Canonical name -> space-separated aliases. */
type Table = Record<string, string>;

const TABLES: Record<DecorationCategory, Table> = {
  bowing: {
    pull: 'down downbow la 拉 拉弓', push: 'up upbow tui 推 推弓',
    trem: 'tremolo /// 颤弓 抖弓', stacc: 'staccato dun 顿 顿弓', spicc: 'spiccato 跳 跳弓 抛弓',
    retake: 'lift 换弓 提弓', pizz: '+ 拨 拨弦'
  },
  finger: { '0': 'open 空 空弦', '1': 'f1 一 一指', '2': 'f2 二 二指', '3': 'f3 三 三指', '4': 'f4 四 四指' },
  string: {
    in: 'inner nei 内 内弦', out: 'outer wai 外 外弦',
    s1: 'str1 一弦 子弦', s2: 'str2 二弦 中弦', s3: 'str3 三弦 老弦', s4: 'str4 四弦 缠弦'
  },
  position: {
    pos1: 'p1 一把 第一把 传统一把', pos2: 'p2 二把 第二把', pos3: 'p3 三把 第三把', pos4: 'p4 四把 第四把', pos5: 'p5 五把 第五把',
    upper: '上把', middle: '中把', lower: '下把', shift: '换把', shiftup: 'shift+ 上换把 ↑', shiftdown: 'shift- 下换把 ↓'
  },
  ornament: {
    su: 'slideup shanghua 上滑 上滑音', sd: 'slidedown xiahua 下滑 下滑音', sr: 'huihua 回滑 回滑音',
    vib: 'vibrato rou 揉 揉弦 吟 ~', pvib: 'pressvib yarou 压揉 压', tr: 'trill chan 颤 颤音', da: 'mordent dayin 打 打音 丁',
    fermata: 'hold 延长 延', accent: '> 重音', harm: 'harmonic 泛 泛音', aharm: '人工泛 人工泛音'
  },
  technique: {
    tan: '弹', tiao: '挑', gun: '滚', lun: 'lunzhi 轮 轮指', banlun: '半轮', sao: 'strum 扫 扫弦', fu: '拂', fen: '分', zhi: '摭',
    jiao: '绞 绞弦', sha: '煞 煞音', dai: '带 带起', tuixian: '推弦', laxian: '拉弦',
    tuo: '托', pi: '劈', mo: '抹', gou: '勾', ti: '剔', cuo: 'dacuo 撮 大撮', xiaocuo: '小撮', yao: 'yaozhi 摇 摇指',
    gua: 'gliss glissup 刮 刮奏 上刮', guadown: 'glissdown 下刮 下行刮奏', huazhi: '花 花指', arp: 'arpeggio payin pa 琶音 琶',
    an: '按 按音', dian: '点 点音',
    breath: 'qikou 换气 气口', circ: 'xunhuan 循环换气 循环', tu: 'dantu 单吐 吐', ktu: '', dtu: 'shuangtu tk 双吐',
    ttu: 'santu ttk 三吐', huashe: 'flutter flz 花舌 * ※', qizhen: 'bvib 气震 气震音', die: 'dieyin 叠 叠音 又',
    zeng: 'zengyin 赠 赠音', li: 'liyin 历 历音 上历音 上历', lidown: 'xiali 下历 下历音', duo: 'duoyin 剁 剁音',
    feizhi: 'fei 飞指 飞', bo: 'boyin 波 波音'
  },
  dynamic: {
    ppp: '', pp: '', p: '', mp: '', mf: '', f: '', ff: '', fff: '', sfz: '',
    cresc: '渐强', dim: '渐弱', rit: '渐慢', accel: '渐快', atempo: '原速'
  }
};

const LOOKUP = new Map<string, Decoration>();
for (const [category, table] of Object.entries(TABLES) as [DecorationCategory, Table][]) {
  for (const [name, aliases] of Object.entries(table)) {
    for (const key of [name, ...aliases.split(' ').filter(Boolean)]) {
      const taken = LOOKUP.get(key);
      if (taken) throw new Error(`Decoration alias "${key}" is used by both ${taken.name} and ${name}`);
      LOOKUP.set(key, { name, category });
    }
  }
}

const NAVIGATION: Record<string, NavigationMark> = {
  segno: 'segno', coda: 'coda', tocoda: 'toCoda', dacoda: 'toCoda', fine: 'fine',
  dc: 'dc', dacapo: 'dc', dcalfine: 'dcAlFine', dcalcoda: 'dcAlCoda',
  ds: 'ds', dalsegno: 'ds', dsalfine: 'dsAlFine', dsalcoda: 'dsAlCoda',
  segue: 'segue', attacca: 'attacca'
};

/** What a marking is called in Chinese, as short as it gets. */
export const chineseName = ({ name, category }: Decoration): string | undefined =>
  TABLES[category][name]?.split(' ').find(alias => /\p{Script=Han}/u.test(alias));

export const lookupDecoration = (raw: string): Decoration | undefined => LOOKUP.get(raw.toLowerCase());

/** Ignores case, dots and spaces, so "D.C. al Fine" works. */
export const lookupNavigation = (raw: string): NavigationMark | undefined => {
  const key = raw.toLowerCase().replace(/[.\s]/g, '');
  return Object.hasOwn(NAVIGATION, key) ? NAVIGATION[key] : undefined;
};

/** Single letters usable before a note. A score can add its own with `U:`. */
export const DEFAULT_SHORTHANDS: Readonly<Record<string, string>> = {
  v: 'pull', u: 'push', T: 'tr', H: 'fermata', S: 'segno', O: 'coda'
};

/** Closest known name to a misspelt one, if there is a convincing match. */
export function suggestDecoration(raw: string): string | undefined {
  const word = raw.toLowerCase();
  if (word.length < 3) return undefined;
  let best: string | undefined;
  let bestDistance = word.length > 5 ? 3 : 2;
  for (const key of [...LOOKUP.keys(), ...Object.keys(NAVIGATION)]) {
    if (key.length < 3) continue;
    const d = editDistance(word, key);
    if (d < bestDistance) {
      best = key;
      bestDistance = d;
    }
  }
  return best;
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}
