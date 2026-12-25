import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

type Messages = { [key: string]: string | Messages };

function load(lang: string): Map<string, string> {
  const file = join(__dirname, lang, 'lang.json');
  const entries = new Map<string, string>();
  const collect = (messages: Messages, prefix: string) => {
    for (const [key, value] of Object.entries(messages)) {
      if (typeof value === 'string') entries.set(prefix + key, value);
      else collect(value, `${prefix}${key}.`);
    }
  };
  collect(JSON.parse(readFileSync(file, 'utf8')) as Messages, '');
  return entries;
}

const placeholders = (text = '') => (text.match(/\{[^}]*\}/g) ?? []).sort();

describe('translations', () => {
  const english = load('en');
  const languages = readdirSync(__dirname, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => name !== 'en' && name !== 'generated');

  it.each(languages)('%s has every English string and no others', (lang) => {
    expect([...load(lang).keys()].sort()).toEqual([...english.keys()].sort());
  });

  it.each(languages)('%s keeps the placeholders', (lang) => {
    const messages = load(lang);
    for (const [key, text] of english) {
      expect([key, placeholders(messages.get(key))]).toEqual([
        key,
        placeholders(text),
      ]);
    }
  });
});
