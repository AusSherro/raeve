/** What clothes are made of, in English and the app's other languages. */
const FIBRE =
  'cotton|linen|flax|hemp|ramie|jute|wool|merino|cashmere|mohair|alpaca|angora|yak|silk|' +
  'polyester|nylon|polyamide|acrylic|elastane|spandex|lycra|viscose|rayon|modal|' +
  'lyocell|tencel|cupro|acetate|triacetate|bamboo|polyurethane|polypropylene|' +
  'neoprene|leather|suede|nubuck|rubber|down|feathers?|lurex|metallic|denim|canvas|' +
  'baumwolle|leinen|wolle|seide|viskose|elasthan|polyamid|leder|' +
  'coton|lin|laine|soie|[ée]lasthanne|cuir|' +
  'algod[óo]n|lino|lana|seda|elastano|poli[ée]ster|cuero|' +
  'cotone|seta|elastan|poliestere|viscosa|pelle|' +
  'хлопок|хлопка|лён|лен|шерсть|шерсти|шёлк|шелк|полиэстер|вискоза|эластан|кожа';

const AMOUNT = String.raw`\d{1,3}(?:[.,]\d+)?\s?%`;
const WORD = String.raw`[\p{L}'’®™-]+`;
/** "80% merino wool" or "Merino wool 80%". */
const SHARE = String.raw`(?:${AMOUNT}\s+(?:${WORD}\s+){0,3}?(?:${FIBRE})(?![\p{L}])(?:\s+(?:${FIBRE}|fib(?:re|er)s?)(?![\p{L}]))*|(?<![\p{L}])(?:${FIBRE})(?:\s+(?:${FIBRE}))?:?\s+${AMOUNT})`;
/** Parts of a garment that may be made of something else. */
const PART =
  'main|body|self|shell|outer|upper|lining|trim|rib|ribbing|contrast|' +
  'filling|fill|padding|sleeves?|sole|insole|inner|lace|collar|cuffs?|pocket';
const COMPOSITION = new RegExp(
  String.raw`(?:(?<![\p{L}])(${PART})(?:\s+fabric)?\s*[:\-–]?\s+)?(${SHARE}(?:\s*(?:[,/&+;|]|and|und|et|y|e)?\s*${SHARE})*)`,
  'giu',
);
const HAS_FIBRE = new RegExp(String.raw`(?<!\p{L})(?:${FIBRE})(?!\p{L})`, 'iu');
const MAIN_PART = /^(?:main|body|self|shell|outer)$/i;

const LABEL =
  /^(?:fabrics?|materials?|composition|fabrication|made (?:from|of)|(?:fabric|material)s? (?:and|&) care|care (?:and|&) (?:fabric|material)s?|material(?:ien)?|zusammensetzung|matières?|matériau|composición|composizione|materiale|состав|материал)$/i;
const CARE =
  /\b(?:machine wash|hand ?wash|wash(?:ed)? (?:cold|warm|separately|before|at \d)|wash (?:\w+ )?inside|wash (?:dark|light|with|similar|like)[\w ]* colou?rs?|(?:cold|warm|cool|gentle)[\w ]* wash|dry ?clean|tumble dry|(?:line|drip) dry|dry (?:flat|in (?:the )?shade|away from)|(?:cool|warm|low|medium|hot) iron|iron (?:on|inside|at) |do not (?:bleach|iron|wash|soak|wring|tumble|dry))/i;

const MAX_FABRIC = 255;
/** Longer ones are not meant to be read by people. */
const MAX_LINE = 3000;
const MAX_LABELLED = 80;
/** Lines this far apart are about different things, such as other products. */
const NEARBY_LINES = 6;
const MAX_CARE_LINES = 12;
/** Other lines allowed between two instructions, such as a heading. */
const MAX_CARE_GAP = 2;
const MAX_CARE_LINE = 200;

const total = (shares: string) =>
  [...shares.matchAll(/\d+(?:[.,]\d+)?(?=\s?%)/g)].reduce(
    (sum, [amount]) => sum + Number.parseFloat(amount.replace(',', '.')),
    0,
  );

/** Compositions in one line. Amounts must add up, unlike those of a sale. */
function compositionsIn(line: string): string[] {
  if (line.length > MAX_LINE) return [];
  return [...line.matchAll(COMPOSITION)].flatMap(([, part, shares]) => {
    const sum = total(shares);
    if (sum < 98 || sum > 102) return [];
    return part && !MAIN_PART.test(part) ? `${part}: ${shares}` : shares;
  });
}

/** "59% rayon, 41% linen; Lining: 100% rayon", from the first place it is. */
function readComposition(lines: string[]): string | undefined {
  const first = lines.findIndex((line) => compositionsIn(line).length);
  if (first === -1) return undefined;
  const found = new Set<string>();
  for (const line of lines.slice(first, first + NEARBY_LINES)) {
    for (const composition of compositionsIn(line)) {
      // A second one without a part would belong to another garment.
      if (!found.size || composition.includes(': ')) found.add(composition);
    }
  }
  return [...found].join('; ').slice(0, MAX_FABRIC);
}

/** The value after a label, on the same line or the next. */
export function readLabelled(
  lines: string[],
  label: RegExp,
): string | undefined {
  for (const [index, line] of lines.entries()) {
    const [name, ...rest] = line.split(':');
    if (!label.test(name.trim())) continue;
    const value = rest.join(':').trim() || lines[index + 1];
    if (value && value.length <= MAX_LABELLED) return value;
  }
  return undefined;
}

/**
 * What a garment is made of. `stated` is what the shop's data calls its
 * material, `lines` the description or page to look in.
 */
export function readFabric(
  stated: string | undefined,
  ...sources: string[][]
): string | undefined {
  const material = stated && HAS_FIBRE.test(stated) ? stated : undefined;
  if (material?.includes('%')) return material.slice(0, MAX_FABRIC);
  for (const lines of sources) {
    const composition = readComposition(lines);
    if (composition) return composition;
  }
  if (material) return material.slice(0, MAX_FABRIC);
  return sources
    .map((lines) => readLabelled(lines, LABEL))
    .find((value) => value && HAS_FIBRE.test(value));
}

/** Washing instructions, taken from the first place that has them. */
export function readCare(...sources: string[][]): string | undefined {
  for (const lines of sources) {
    const care = findCare(lines);
    if (care.length) return care.join('\n');
  }
  return undefined;
}

/** The first list of instructions; a later one is for another product. */
function findCare(lines: string[]): string[] {
  const care: string[] = [];
  let last = lines.findIndex(isCare);
  if (last === -1) return care;
  for (let at = last; at <= last + MAX_CARE_GAP + 1; at++) {
    if (!lines[at] || !isCare(lines[at])) continue;
    if (!care.includes(lines[at])) care.push(lines[at]);
    if (care.length === MAX_CARE_LINES) break;
    last = at;
  }
  return care;
}

export const isCare = (line: string) =>
  line.length <= MAX_CARE_LINE && CARE.test(line);
