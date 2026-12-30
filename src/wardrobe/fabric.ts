/** What a garment is made of, as far as it matters for washing and weather. */
export type Fibre =
  | 'linen'
  | 'hemp'
  | 'cotton'
  | 'denim'
  | 'corduroy'
  | 'velvet'
  | 'silk'
  | 'viscose'
  | 'wool'
  | 'cashmere'
  | 'fleece'
  | 'down'
  | 'acrylic'
  | 'synthetic'
  | 'elastane'
  | 'leather'
  | 'suede';

export interface Fabric {
  /** Shares of the main fabric, from 0 to 1. */
  main: Map<Fibre, number>;
  /** Everything that gets wet in a wash, lining and filling included. */
  all: Set<Fibre>;
  /** Padded, with down or anything else. */
  filled: boolean;
}

/**
 * Words in the app's languages, lower case and without accents. The first
 * match wins, so imitations come before what they imitate.
 */
const FIBRE_WORDS: [Fibre, string][] = [
  [
    'synthetic',
    String.raw`(?:faux|fake|vegan|imitation|artificial|eco|pu)[ -](?:leather|suede|fur|wool|silk|down)|kunstleder|kunstfell|simili ?cuir|cuir vegan|кожзам\p{L}*|экокож\p{L}*|искусственн\p{L}+ (?:кож|мех|замш)\p{L}*|(?:leather|suede|wool|silk|linen|denim)[ -](?:look|like|effect|feel)`,
  ],
  [
    'cashmere',
    'cashmere|kaschmir|cachemire|cachemir|cachemira|kashmir|кашемир\\p{L}*',
  ],
  [
    'wool',
    'wool|woollen|woolen|merino|lambswool|mohair|alpaca|angora|yak|tweed|(?:schur|merino|lamm)?wolle|laine|merinos|lana|(?:овеч\\p{L}+ )?шерст\\p{L}*|меринос\\p{L}*',
  ],
  ['linen', 'linen|flax|leinen|lin|lino|лен|льна|льнян\\p{L}*'],
  ['hemp', 'hemp|ramie|jute|hanf|chanvre|canamo|canapa|конопл\\p{L}*'],
  ['denim', 'denim|jeansstoff|деним\\p{L}*'],
  [
    'corduroy',
    'corduroy|cord|velours cotele|pana|velluto a coste|вельвет\\p{L}*',
  ],
  ['velvet', 'velvet|velour|samt|velours|terciopelo|velluto|бархат\\p{L}*'],
  ['fleece', 'fleece|sherpa|polaire|forro polar|pile|флис\\p{L}*'],
  [
    'cotton',
    'cotton|canvas|chambray|seersucker|poplin|baumwolle|coton|algodon|cotone|хлоп\\p{L}+',
  ],
  ['silk', 'silk|seide|soie|seda|seta|шелк\\p{L}*'],
  [
    'viscose',
    'viscose|rayon|modal|lyocell|tencel|cupro|acetate|triacetate|bamboo|viskose|bambus|bambou|viscosa|bambu|вискоз\\p{L}*|модал\\p{L}*|бамбук\\p{L}*',
  ],
  [
    'down',
    '(?<!button[ -])down|feathers?|daunen?|federn|duvet|plumes?|plumon|plumas?|piumino|piume?|пух\\p{L}*',
  ],
  ['acrylic', 'acrylic|acryl|acrylique|acrilico|polyacryl|акрил\\p{L}*'],
  [
    'elastane',
    'elastane|spandex|lycra|elasthanne?|elastano?|эластан\\p{L}*|лайкр\\p{L}*',
  ],
  [
    'suede',
    'suede|nubuck|wildleder|veloursleder|nubuk|daim|gamuza|scamosciato|замш\\p{L}*',
  ],
  ['leather', 'leather|(?:echt)?leder|cuir|cuero|pelle|кож\\p{L}+'],
  [
    'synthetic',
    'polyester|nylon|polyamide?|polyurethane|polypropylene|neoprene|microfibre|microfiber|poliester|poliamida?|poliestere|poliammide|нейлон\\p{L}*|полиэстер\\p{L}*|полиамид\\p{L}*',
  ],
];

const FILLING =
  'filling|fill|padding|fullung|garnissage|relleno|imbottitura|наполнитель';
const LINING = 'lining|futter|doublure|forro|fodera|подкладка';
/** Too small to decide how to wash the whole garment. */
const DETAIL =
  'trim|rib|ribbing|contrast|lace|collar|cuffs?|pockets?|sole|insole|laces';
const MAIN = 'main|body|self|shell|outer|upper|obermaterial|exterieur|esterno';

const withoutAccents = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '');

const PATTERN = new RegExp(
  [
    String.raw`(?<amount>\d{1,3}(?:[.,]\d+)?)\s?%`,
    String.raw`(?<!\p{L})(?<part>(?:${[FILLING, LINING, DETAIL, MAIN].join('|')}))(?: fabric)?(?=\s*:|\s+\d)`,
    ...FIBRE_WORDS.map(
      ([, words], i) =>
        String.raw`(?<!\p{L})(?<f${i}>${withoutAccents(words)})(?!\p{L})`,
    ),
  ].join('|'),
  'gu',
);

type Token = { amount: number } | { part: string } | { fibre: Fibre };

function tokens(text: string): Token[] {
  const plain = withoutAccents(text.toLowerCase());
  return [...plain.matchAll(PATTERN)].map(({ groups = {} }) => {
    if (groups.amount) {
      return { amount: Number(groups.amount.replace(',', '.')) };
    }
    if (groups.part) return { part: groups.part };
    const index = FIBRE_WORDS.findIndex((_, i) => groups[`f${i}`]);
    return { fibre: FIBRE_WORDS[index][0] };
  });
}

const isPart = (words: string, part: string) =>
  new RegExp(`^(?:${words})$`, 'u').test(part);

/**
 * Make sense of a freely written fabric, such as "linen", "80% wool, 20%
 * nylon" or "Cotton 60% polyester 40%; Lining: silk". Null if it names nothing
 * known.
 */
export function readFibres(text?: string | null): Fabric | null {
  if (!text) return null;
  const parts: { name: string; tokens: Token[] }[] = [{ name: '', tokens: [] }];
  for (const token of tokens(text)) {
    if ('part' in token) parts.push({ name: token.part, tokens: [] });
    else parts.at(-1)!.tokens.push(token);
  }

  const main = new Map<Fibre, number>();
  const all = new Set<Fibre>();
  let filled = false;
  for (const part of parts) {
    if (isPart(DETAIL, part.name)) continue;
    const shares = readShares(part.tokens);
    shares.forEach((_, fibre) => all.add(fibre));
    if (isPart(FILLING, part.name) && shares.size) filled = true;
    else if (!isPart(LINING, part.name)) {
      shares.forEach((share, fibre) =>
        main.set(fibre, (main.get(fibre) ?? 0) + share),
      );
    }
  }
  if (!all.size) return null;
  const total = [...main.values()].reduce((sum, share) => sum + share, 0);
  main.forEach((share, fibre) => main.set(fibre, total ? share / total : 0));
  return { main, all, filled: filled || all.has('down') };
}

/** Amounts stand either all before or all after their fibre. */
function readShares(list: Token[]): Map<Fibre, number> {
  const shares = new Map<Fibre, number>();
  const amountsFirst = list.length > 0 && 'amount' in list[0];
  let amount = 1;
  for (const [i, token] of list.entries()) {
    if ('amount' in token) {
      if (amountsFirst) amount = token.amount;
      continue;
    }
    if (!('fibre' in token)) continue;
    if (!amountsFirst) {
      const next = list.slice(i + 1).find((other) => 'amount' in other);
      amount = next && 'amount' in next ? next.amount : 1;
    }
    // "80% merino wool" names one fibre twice.
    const before = list[i - 1];
    const repeated =
      before && 'fibre' in before && before.fibre === token.fibre;
    if (!repeated) {
      shares.set(token.fibre, (shares.get(token.fibre) ?? 0) + amount);
    }
  }
  return shares;
}

/** 1 (hot days) to 5 (freezing). Cotton and synthetics come in any weight. */
const WARMTH: Partial<Record<Fibre, number>> = {
  linen: 1.3,
  hemp: 1.6,
  silk: 2.2,
  viscose: 2.2,
  denim: 2.8,
  velvet: 3.6,
  leather: 3.6,
  suede: 3.6,
  acrylic: 3.7,
  corduroy: 3.8,
  wool: 4.2,
  cashmere: 4.5,
  fleece: 4.6,
  down: 5,
};
const MILD = 3;
const PADDED = 4.6;
/** Less than this says little about the whole, such as 5% cashmere. */
const TELLING_SHARE = 0.3;

const BREATHES: Fibre[] = ['linen', 'hemp', 'cotton', 'silk', 'viscose'];
const STIFLES: Fibre[] = ['synthetic', 'acrylic'];
/** Water leaves marks on these. */
const RAIN_SHY: Fibre[] = ['suede', 'silk', 'velvet'];

export interface FabricFeel {
  warmth?: number;
  /** Whether it lets the heat out. Undefined for mixtures. */
  breathes?: boolean;
  rainShy?: boolean;
  /** What at least half of it is made of. */
  mostly?: Fibre;
}

/** How a fabric wears, for matching clothes to the weather. */
export function fabricFeel({ main, all, filled }: Fabric): FabricFeel {
  const shareOf = (fibres: Fibre[]) =>
    fibres.reduce((sum, fibre) => sum + (main.get(fibre) ?? 0), 0);
  const known = [...main].filter(([fibre]) => WARMTH[fibre]);
  const telling = known.reduce((sum, [, share]) => sum + share, 0);
  const warmth = [...main].reduce(
    (sum, [fibre, share]) => sum + share * (WARMTH[fibre] ?? MILD),
    0,
  );
  const [mostly] = [...main].find(([, share]) => share >= 0.5) ?? [];
  const airy = shareOf(BREATHES);
  const stuffy = shareOf(STIFLES);
  return {
    warmth: filled ? PADDED : telling >= TELLING_SHARE ? warmth : undefined,
    breathes: airy >= 0.7 ? true : stuffy >= 0.7 ? false : undefined,
    rainShy: shareOf(RAIN_SHY) >= 0.5 || undefined,
    mostly: all.has('down') ? 'down' : filled ? undefined : mostly,
  };
}

export interface CareTip {
  /** Name of the icon. */
  icon: 'wash' | 'no-wash' | 'dry-clean' | 'dry-line' | 'dry-flat' | 'iron';
  /** The end of its `lang.CARE_` key. */
  key: string;
}

const TIPS = {
  WASH_30: 'wash',
  WASH_INSIDE_OUT: 'wash',
  WASH_GENTLE: 'wash',
  WASH_WOOL: 'wash',
  WASH_HAND: 'wash',
  DRY_CLEAN: 'dry-clean',
  WIPE: 'no-wash',
  BRUSH: 'no-wash',
  DRY_LINE: 'dry-line',
  DRY_LOW: 'dry-line',
  DRY_FLAT: 'dry-flat',
  IRON_WARM: 'iron',
  IRON_DAMP: 'iron',
  IRON_COOL: 'iron',
  STEAM: 'iron',
} as const satisfies Record<string, CareTip['icon']>;
type Tip = keyof typeof TIPS;

/** From sturdy to delicate: a blend is treated like its most delicate fibre. */
const WASH: Tip[] = [
  'WASH_30',
  'WASH_INSIDE_OUT',
  'WASH_GENTLE',
  'WASH_WOOL',
  'WASH_HAND',
];
const DRY: Tip[] = ['DRY_LINE', 'DRY_LOW', 'DRY_FLAT'];
/** 'NONE' for what an iron would flatten or melt. */
const IRON: (Tip | 'NONE')[] = [
  'IRON_DAMP',
  'IRON_WARM',
  'IRON_COOL',
  'STEAM',
  'NONE',
];

const CARE: Record<
  Exclude<Fibre, 'leather' | 'suede'>,
  [wash: Tip, dry: Tip, iron: Tip | 'NONE']
> = {
  linen: ['WASH_30', 'DRY_LINE', 'IRON_DAMP'],
  hemp: ['WASH_30', 'DRY_LINE', 'IRON_DAMP'],
  cotton: ['WASH_30', 'DRY_LINE', 'IRON_WARM'],
  denim: ['WASH_INSIDE_OUT', 'DRY_LINE', 'IRON_WARM'],
  corduroy: ['WASH_INSIDE_OUT', 'DRY_LINE', 'STEAM'],
  velvet: ['WASH_GENTLE', 'DRY_LINE', 'STEAM'],
  silk: ['WASH_HAND', 'DRY_LINE', 'IRON_COOL'],
  viscose: ['WASH_GENTLE', 'DRY_LINE', 'IRON_COOL'],
  wool: ['WASH_WOOL', 'DRY_FLAT', 'STEAM'],
  cashmere: ['WASH_WOOL', 'DRY_FLAT', 'STEAM'],
  fleece: ['WASH_30', 'DRY_LINE', 'NONE'],
  down: ['WASH_GENTLE', 'DRY_LOW', 'NONE'],
  acrylic: ['WASH_GENTLE', 'DRY_FLAT', 'NONE'],
  synthetic: ['WASH_30', 'DRY_LINE', 'IRON_COOL'],
  elastane: ['WASH_30', 'DRY_LINE', 'IRON_COOL'],
};
/** Coats and tailored trousers of these lose their shape in water. */
const DRY_CLEAN: Fibre[] = ['wool', 'cashmere', 'silk', 'viscose', 'velvet'];

/** What kind of thing it is, since shoes aren't washed like shirts. */
export type CareKind = 'clothes' | 'tailored' | 'carried';

/** A few words on washing, drying and ironing. Empty if nothing is certain. */
export function careTips(fabric: Fabric | null, kind: CareKind): CareTip[] {
  if (!fabric) return [];
  const fibres = [...fabric.all];
  const tip = (key: Tip): CareTip => ({ icon: TIPS[key], key });

  const isHide = (fibre: Fibre) => fibre === 'leather' || fibre === 'suede';
  if (fibres.some(isHide)) {
    const mixed = fibres.some((fibre) => !isHide(fibre));
    if (mixed && kind !== 'carried') return [tip('DRY_CLEAN')];
    return [tip(fibres.includes('suede') ? 'BRUSH' : 'WIPE')];
  }
  if (kind === 'carried') return [];
  if (
    kind === 'tailored' &&
    fibres.some((fibre) => DRY_CLEAN.includes(fibre))
  ) {
    return [tip('DRY_CLEAN')];
  }

  const care = fibres.map((fibre) => CARE[fibre as keyof typeof CARE]);
  const strictest = <T>(order: T[], wanted: T[]) =>
    order[Math.max(...wanted.map((one) => order.indexOf(one)))];
  const iron = strictest(
    IRON,
    care.map(([, , one]) => one),
  );
  return [
    tip(
      strictest(
        WASH,
        care.map(([one]) => one),
      ),
    ),
    tip(
      strictest(
        DRY,
        care.map(([, one]) => one),
      ),
    ),
    ...(iron === 'NONE' ? [] : [tip(iron)]),
  ];
}
