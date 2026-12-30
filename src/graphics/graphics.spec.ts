import { GarmentCategory } from '../wardrobe/garment-category.enum';
import { emptyArt, standIn } from './empty-art';
import { categoryIconName, ICON_NAMES, iconSvg } from './icons';
import { skyOf, weatherArt } from './weather-art';

const day = { low: 10, high: 20, rainChance: 0 };

describe('icons', () => {
  it('draws every icon, hidden from screen readers', () => {
    for (const name of ICON_NAMES) {
      const svg = iconSvg(name);
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).toMatch(/<(path|circle)/);
      expect(svg).not.toMatch(/undefined|NaN/);
    }
  });

  it('leaves out icons it does not have', () => {
    expect(iconSvg('nothing')).toBe('');
    expect(iconSvg('constructor')).toBe('');
  });

  it('escapes the class', () => {
    expect(iconSvg('heart', '"><script>')).not.toContain('<script>');
  });

  it('gives built-in categories their own icon and others a hanger', () => {
    expect(categoryIconName(GarmentCategory.FOOTWEAR)).toBe('footwear');
    expect(categoryIconName('Tops')).toBe('tops');
    expect(categoryIconName('swimwear')).toBe('hanger');
    expect(categoryIconName(null)).toBe('hanger');
  });
});

describe('weather pictures', () => {
  it('shows the sky the forecast gives', () => {
    expect(skyOf({ ...day, rainChance: 90, sky: 'cloud' })).toBe('cloud');
    expect(skyOf({ ...day, rainChance: 60, sky: 'rain' })).toBe('rain');
  });

  it('draws no rain on a day that will most likely stay dry', () => {
    expect(skyOf({ ...day, rainChance: 8, sky: 'rain' })).toBe('cloud');
  });

  it('goes by rain and warmth without one', () => {
    expect(skyOf({ ...day, rainChance: 80 })).toBe('rain');
    expect(skyOf({ low: -6, high: -1, rainChance: 80 })).toBe('snow');
    expect(skyOf({ ...day, high: 33 })).toBe('clear');
    expect(skyOf(day)).toBe('partly');
  });

  it('is empty without weather', () => {
    expect(weatherArt(null)).toBe('');
    expect(weatherArt(day)).toContain('weather-art--partly');
  });
});

describe('empty pages and stand-ins', () => {
  it('hangs three pieces, whatever the name', () => {
    for (const name of ['wardrobe', 'packing', 'unknown', undefined]) {
      expect(emptyArt(name).match(/data-hang/g)).toHaveLength(3);
    }
  });

  it('draws a different garment for each category', () => {
    const drawings = Object.values(GarmentCategory)
      .filter((category) => category !== GarmentCategory.OTHER)
      .map(standIn);
    expect(new Set(drawings).size).toBe(drawings.length);
  });
});
