/** The parts of opentype.js used here; it ships without types. */
declare module 'opentype.js' {
  export interface Glyph {
    index: number;
    advanceWidth: number;
  }
  export interface Path {
    toPathData(decimalPlaces?: number): string;
  }
  export interface Font {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    charToGlyph(char: string): Glyph;
    getAdvanceWidth(text: string, fontSize: number): number;
    getPath(text: string, x: number, y: number, fontSize: number): Path;
  }
  export function parse(data: ArrayBuffer): Font;
}
