import type { DayWeather, Sky } from '../wardrobe/suggest/weather.service';

/** Weather as stitched-on patches: coloured cloth, an ink edge, a row of thread. */
const INK = '#12291f';
const THREAD = `fill="none" stroke="${INK}" stroke-opacity=".45" stroke-width="1.1" stroke-dasharray="2.6 2.2"`;
const EDGE = `stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;

const RAYS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i * Math.PI) / 4;
  const at = (r: number) =>
    `${(Math.cos(angle) * r).toFixed(1)} ${(Math.sin(angle) * r).toFixed(1)}`;
  return `M${at(17.5)}L${at(22)}`;
}).join('');

const sun = (x: number, y: number, size = 1) =>
  `<g transform="translate(${x} ${y}) scale(${size})"><path class="weather-art__rays" d="${RAYS}" fill="none" ${EDGE} stroke-width="2.6"/><circle r="12.5" fill="#ffd028" ${EDGE}/><circle r="9.3" ${THREAD}/></g>`;

const CLOUD =
  'M17 44h29a10 10 0 0 0 1.5-19.9A14 14 0 0 0 20.3 22 11.1 11.1 0 0 0 17 44Z';
const cloud = (y: number, fill: string, x = 0) =>
  `<g transform="translate(${x} ${y})"><g class="weather-art__cloud"><path d="${CLOUD}" fill="${fill}" ${EDGE}/><path d="${CLOUD}" transform="translate(6 6.4) scale(.81)" ${THREAD}/></g></g>`;

const drop = (x: number, y: number, i: number) =>
  `<path class="weather-art__drop" style="--i:${i}" d="M${x} ${y}c2.8 3.6 4 5.2 4 7a4 4 0 0 1-8 0c0-1.8 1.2-3.4 4-7Z" fill="#4aa3df" ${EDGE} stroke-width="1.6"/>`;
const flake = (x: number, y: number, i: number) =>
  `<path class="weather-art__drop" style="--i:${i}" d="M${x} ${y - 4.5}v9M${x - 3.9} ${y - 2.25}l7.8 4.5M${x - 3.9} ${y + 2.25}l7.8-4.5" fill="none" ${EDGE} stroke-width="1.8"/>`;

const ART: Record<Sky, string> = {
  clear: sun(32, 32, 1.2),
  partly: sun(42, 22, 0.86) + cloud(10, '#ffffff'),
  cloud: `<g transform="translate(18 -4) scale(.72)">${cloud(6, '#c3d0dc')}</g>${cloud(8, '#ffffff')}`,
  fog: `${cloud(-4, '#dfe5ea')}<path class="weather-art__fog" d="M12 47h30M48 47h5M20 54h32M10 54h3" fill="none" ${EDGE}/>`,
  rain:
    cloud(-4, '#c3d0dc') + drop(21, 46, 0) + drop(33, 49, 1) + drop(45, 46, 2),
  snow:
    cloud(-4, '#ffffff') +
    flake(20, 51, 0) +
    flake(33, 55, 1) +
    flake(46, 51, 2),
  storm: `${cloud(-4, '#93a3b5')}<path class="weather-art__bolt" d="m34 36-8 12h6l-3 11 11-14.5h-6.5l3.5-8.5Z" fill="#ffd028" ${EDGE}/>`,
};

/** Likely enough that you'd take an umbrella. */
const WET = 50;
const HOT = 28;

/** Below this the day is worth no more than a cloud, whatever the code says. */
const UNLIKELY = 25;
const FALLING: Sky[] = ['rain', 'snow', 'storm'];

/** Forecasts without a sky, such as saved ones, go by rain and warmth. */
export function skyOf(weather: DayWeather): Sky {
  if (weather.sky) {
    // The code is for the day's worst hour, even when that is a long shot.
    return FALLING.includes(weather.sky) && weather.rainChance < UNLIKELY
      ? 'cloud'
      : weather.sky;
  }
  if (weather.rainChance >= WET) return weather.high <= 1 ? 'snow' : 'rain';
  return weather.high >= HOT ? 'clear' : 'partly';
}

/** A picture of the day. The words beside it say the same, so it stays silent. */
export function weatherArt(
  weather: DayWeather | null | undefined,
  className = '',
): string {
  if (!weather) return '';
  const sky = skyOf(weather);
  const extra = /^[\w -]+$/.test(className) ? ` ${className}` : '';
  return `<svg class="weather-art weather-art--${sky}${extra}" viewBox="0 0 64 64" aria-hidden="true">${ART[sky]}</svg>`;
}
