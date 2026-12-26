import { Parser } from 'htmlparser2';

export type Json = Record<string, unknown>;

/** The parts of a shop page that say something about the product. */
export interface PageData {
  meta: Map<string, string[]>;
  jsonLd: unknown[];
  /** The first product marked up with schema.org attributes, as JSON-LD. */
  microdata?: Json;
  /** Full-size photos WooCommerce lists beside its gallery. */
  gallery: string[];
  /** Data the page's own scripts start with, not parsed yet. */
  state: string[];
  /** What a visitor reads, one line per block, menus left out. */
  lines: string[];
}

/** Tags that don't start a new line. */
const INLINE = new Set(
  'a abbr b bdi em font i label mark small span strong sub sup u'.split(' '),
);
/** A script that only stores data: `window.__STATE__ = {…}`. */
const STATE = /^\s*(?:window|self|globalThis)[\w$.[\]"']*\s*=\s*(?=\{)/;
const UNREAD = new Set(
  'script style noscript template svg nav header footer select'.split(' '),
);

interface OpenTag {
  prop?: string;
  /** Set for an element that describes a thing of its own. */
  thing?: Json;
  value?: string;
  text: string;
}

/** Collects schema.org attributes while a page is read. */
class MicrodataReader {
  product?: Json;
  private readonly open: OpenTag[] = [];

  openTag(name: string, attributes: Record<string, string>): void {
    const { itemprop, itemtype, content, src, href } = attributes;
    const isLink = name === 'link' || name === 'a';
    this.open.push({
      prop: itemprop,
      thing:
        'itemscope' in attributes
          ? { '@type': itemtype?.split('/').at(-1) }
          : undefined,
      value: content ?? src ?? (isLink ? href : undefined),
      text: '',
    });
  }

  addText(data: string): void {
    for (const tag of this.open) if (tag.prop) tag.text += data;
  }

  closeTag(): void {
    const tag = this.open.pop();
    if (!tag) return;
    const parent = this.open.findLast(({ thing }) => thing)?.thing;
    if (tag.prop && parent) {
      const value = tag.thing ?? tag.value ?? tag.text;
      for (const name of tag.prop.split(/\s+/)) {
        parent[name] = name in parent ? [parent[name], value].flat() : value;
      }
    } else if (tag.thing?.['@type'] === 'Product') {
      this.product ??= tag.thing;
    }
  }
}

export function readPage(html: string): PageData {
  const meta = new Map<string, string[]>();
  const jsonLd: unknown[] = [];
  const gallery: string[] = [];
  const microdata = new MicrodataReader();
  const lines = new LineReader();
  const state: string[] = [];
  let script: { isJsonLd: boolean; isJson: boolean; text: string } | undefined;
  const parser = new Parser({
    onopentag(name, attributes) {
      microdata.openTag(name, attributes);
      lines.openTag(name);
      if (attributes['data-large_image']) {
        gallery.push(attributes['data-large_image']);
      }
      if (name === 'meta' && attributes.content) {
        const key = (attributes.property ?? attributes.name)?.toLowerCase();
        if (key) meta.set(key, [...(meta.get(key) ?? []), attributes.content]);
      } else if (name === 'script') {
        const type = attributes.type ?? '';
        script = {
          isJsonLd: /^\s*application\/ld\+json\b/i.test(type),
          isJson: /^\s*application\/json\b/i.test(type),
          text: '',
        };
      }
    },
    ontext(data) {
      if (script) script.text += data;
      microdata.addText(data);
      lines.addText(data);
    },
    onclosetag(name) {
      microdata.closeTag();
      lines.closeTag(name);
      if (name !== 'script' || !script) return;
      if (script.isJsonLd) {
        const data = parseJson(script.text);
        if (data !== undefined) jsonLd.push(data);
      } else if (script.isJson) {
        state.push(script.text);
      } else if (STATE.test(script.text)) {
        state.push(script.text.replace(STATE, ''));
      }
      script = undefined;
    },
  });
  parser.end(html);
  return {
    meta,
    jsonLd,
    microdata: microdata.product,
    gallery,
    state,
    lines: lines.finish(),
  };
}

/** Splits a page into the lines a visitor would see. */
class LineReader {
  private text = '';
  private unread = 0;

  openTag(name: string): void {
    if (UNREAD.has(name)) this.unread++;
    if (!INLINE.has(name)) this.text += '\n';
  }

  closeTag(name: string): void {
    if (UNREAD.has(name)) this.unread--;
    if (!INLINE.has(name)) this.text += '\n';
  }

  addText(data: string): void {
    if (!this.unread) this.text += data.replace(/\s+/g, ' ');
  }

  finish(): string[] {
    return this.text
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }
}

/** The lines of a piece of HTML, such as a product's description. */
export function readLines(html: unknown): string[] {
  if (typeof html !== 'string') return [];
  const lines = new LineReader();
  // Descriptions without tags have their line breaks written out.
  const source = html.includes('<') ? html : html.replace(/\r?\n/g, '<br>');
  const parser = new Parser({
    onopentag: (name) => lines.openTag(name),
    ontext: (data) => lines.addText(data),
    onclosetag: (name) => lines.closeTag(name),
  });
  parser.end(source);
  return lines.finish();
}

/** Parse JSON in a page, allowing for line breaks in text and comment wrappers. */
export function parseJson(source: string): unknown {
  const json = source
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/^\s*(?:<!--|\/\/\s*<!\[CDATA\[|<!\[CDATA\[)/, '')
    .replace(/(?:-->|(?:\/\/\s*)?\]\]>|;)\s*$/, '');
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
