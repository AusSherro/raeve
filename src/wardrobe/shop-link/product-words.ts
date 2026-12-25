import { GarmentCategory } from '../garment-category.enum';
import { GarmentColor } from '../garment-color.enum';

const list = (words: string) => words.split(' ');

const byWord = <T extends string>(groups: Record<string, string>) =>
  new Map(
    Object.entries(groups).flatMap(([value, words]) =>
      list(words).map((word): [string, T] => [word, value as T]),
    ),
  );

/** Colours that are unlikely to mean anything else in a product's name. */
const PLAIN_COLORS = byWord<GarmentColor>({
  red: 'red burgundy maroon crimson scarlet',
  pink: 'pink fuchsia magenta',
  orange: 'orange',
  yellow: 'yellow mustard',
  green: 'green khaki teal',
  blue: 'blue navy cobalt',
  purple: 'purple lilac lavender',
  black: 'black',
  white: 'white ivory',
  grey: 'grey gray charcoal',
  beige: 'beige ecru taupe',
  brown: 'brown',
  gold: 'gold',
  silver: 'silver',
});

/** Shop names for colours, read only where a shop says it is a colour. */
const SHOP_COLORS = new Map([
  ...PLAIN_COLORS,
  ...byWord<GarmentColor>({
    red: 'wine bordeaux cherry ruby oxblood',
    pink: 'rose blush coral salmon',
    orange: 'rust apricot terracotta peach tangerine',
    yellow: 'lemon butter',
    green: 'olive sage mint forest emerald lime moss pistachio',
    blue: 'sky azure turquoise aqua indigo midnight royal',
    purple: 'violet plum mauve aubergine eggplant',
    black: 'onyx jet noir ebony',
    white: 'snow chalk',
    grey: 'graphite slate anthracite ash heather',
    beige: 'cream sand stone oatmeal oat camel tan nude natural',
    brown: 'chocolate coffee mocha cognac espresso chestnut walnut tobacco',
    pattern:
      'multi multicolor multicolour multicoloured multicolored print printed ' +
      'floral stripe stripes striped check checked plaid tartan gingham ' +
      'leopard zebra camo camouflage paisley',
  }),
]);

/** Only a colour when no other is named, as in "washed black denim". */
const DENIM = new Set(['denim', 'wash']);

const CATEGORIES = byWord<GarmentCategory>({
  tops:
    'top tee tshirt shirt overshirt blouse sweater jumper hoodie sweatshirt ' +
    'pullover cardigan knit polo tank singlet camisole cami bodysuit henley ' +
    'jersey turtleneck vest tunic',
  bottoms:
    'pant trouser jean chino short skirt legging jogger sweatpant trackpant ' +
    'culotte skort slack tight',
  outerwear:
    'jacket coat parka blazer anorak windbreaker raincoat trench puffer gilet ' +
    'overcoat poncho shacket bomber peacoat',
  dresses: 'dress jumpsuit playsuit romper gown overall dungaree sundress',
  footwear:
    'shoe boot sneaker trainer sandal loafer heel slipper mule clog thong ' +
    'espadrille brogue moccasin footwear slide',
  bags: 'bag handbag backpack tote clutch satchel purse duffle duffel wallet',
  accessories:
    'belt hat cap beanie scarf glove mitten sock tie sunglass watch necklace ' +
    'bracelet earring ring jewellery jewelry accessory umbrella',
});

const tokens = (text: string) => text.toLowerCase().match(/\p{L}+/gu) ?? [];

/** Try a word as it is, then as a plural. */
function singular(word: string): string[] {
  return [
    word,
    word.replace(/s$/, ''),
    word.replace(/es$/, ''),
    word.replace(/ies$/, 'y'),
  ];
}

/** Our name for the colour a shop gives, such as "Washed Navy / Ecru". */
export function readColor(text: string): GarmentColor | undefined {
  const words = tokens(text);
  if (words.some((word) => SHOP_COLORS.get(word) === GarmentColor.PATTERN)) {
    return GarmentColor.PATTERN;
  }
  // Of two colours the first is the main one; "olive green" is one colour,
  // and its last word is the one to go by.
  for (const part of text.split(/[/,&+;|]|\band\b/i)) {
    const named = tokens(part).flatMap((word) => SHOP_COLORS.get(word) ?? []);
    if (named.length) return named.at(-1);
  }
  return words.some((word) => DENIM.has(word)) ? GarmentColor.BLUE : undefined;
}

/** The colour in a product's name, if it mentions exactly one. */
export function readColorFromName(name: string): GarmentColor | undefined {
  const named = new Set(
    tokens(name).flatMap((word) => PLAIN_COLORS.get(word) ?? []),
  );
  return named.size === 1 ? [...named][0] : undefined;
}

/**
 * What kind of garment a product name or shop category describes. The last
 * word decides, so a shirt dress is a dress and a dress shirt is a top.
 */
export function readCategory(text: string): GarmentCategory | undefined {
  // "Boots with a leather belt" are boots.
  const [subject] = text.split(/\s(?:with|in|for|by)\s|\s[-–—|]\s|[,(]/i);
  for (const part of [subject, text]) {
    const found = tokens(part).flatMap(
      (word) =>
        singular(word).flatMap((form) => CATEGORIES.get(form) ?? [])[0] ?? [],
    );
    if (found.length) return found.at(-1);
  }
  return undefined;
}
