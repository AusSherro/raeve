import { hexToOklch, type Oklch } from '../wardrobe/photo-colors';

export const INK = '#12291f';
export const PAPER = '#fcfdf9';
export const TAPE = '#ffd028';

/** Convert OKLCH to `#rrggbb`, dulling colours a screen can't show. */
export function oklchToHex({ l, c, h }: Oklch): string {
  for (let chroma = c; ; chroma -= 0.005) {
    const rgb = toLinearRgb(l, Math.max(chroma, 0), h);
    if (chroma <= 0 || rgb.every((v) => v >= -0.001 && v <= 1.001)) {
      return `#${rgb.map(toHexPair).join('')}`;
    }
  }
}

function toLinearRgb(l: number, c: number, h: number): number[] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
}

function toHexPair(linear: number): string {
  const v = Math.min(Math.max(linear, 0), 1);
  const srgb = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(srgb * 255)
    .toString(16)
    .padStart(2, '0');
}

/** The hue that sets an outfit apart. Falls back to the app's own green. */
export function accentHue(colors: string[]): Oklch {
  return colors
    .map(hexToOklch)
    .reduce((best, color) => (color.c > best.c ? color : best), {
      l: 0.8,
      c: 0.04,
      h: 145,
    });
}

/** Whether light text reads better than dark text on this colour. */
export const isDark = (hex: string) => hexToOklch(hex).l < 0.65;

/** One background per garment that it stands out from, all of them different. */
export function panelColors(garments: string[], accent: Oklch): string[] {
  const used: Oklch[] = [];
  return garments.map((garment) => {
    const color = panelColor(hexToOklch(garment), accent);
    const isTaken = () =>
      used.some(
        ({ l, h }) =>
          Math.abs(l - color.l) < 0.04 &&
          Math.min(Math.abs(h - color.h), 360 - Math.abs(h - color.h)) < 28,
      );
    for (let i = 0; i < 12 && isTaken(); i++) color.h = (color.h + 38) % 360;
    used.push(color);
    return oklchToHex(color);
  });
}

function panelColor({ l, c, h }: Oklch, accent: Oklch): Oklch {
  // Bright yellow and the like glow against a deep opposite.
  if (l > 0.72 && c > 0.1) return { l: 0.36, c: 0.07, h: (h + 180) % 360 };
  const hue = c < 0.035 ? accent.h : h;
  if (l > 0.72) return { l: 0.52, c: 0.085, h: hue };
  return { l: 0.87, c: 0.065, h: hue };
}

/** How different two colours look: about 0.1 is clear, 0.4 is a lot. */
function difference(a: Oklch, b: Oklch): number {
  const flat = ({ c, h }: Oklch) => [
    c * Math.cos((h * Math.PI) / 180),
    c * Math.sin((h * Math.PI) / 180),
  ];
  const [a1, b1] = [flat(a), flat(b)];
  return Math.hypot(a.l - b.l, a1[0] - b1[0], a1[1] - b1[1]);
}

/**
 * A backdrop every garment stands out from. When several do, `turn` picks
 * between them, so that the pages of a book differ.
 */
export function pickBackdrop<T extends { ground: string }>(
  garments: string[],
  backdrops: T[],
  turn = 0,
): T {
  const colors = garments.map(hexToOklch);
  const contrast = ({ ground }: T) => {
    const color = hexToOklch(ground);
    const all = colors.map((garment) => difference(garment, color));
    // Past a point, more contrast doesn't help.
    return all.length ? Math.min(...all, 0.28) : 0;
  };
  const best = Math.max(...backdrops.map(contrast));
  const good = backdrops
    .filter((backdrop) => contrast(backdrop) >= best * 0.75)
    .sort((a, b) => (turn ? 0 : contrast(b) - contrast(a)));
  return good[turn % good.length];
}
