// daisyUI without the rules Raeve has no use for, because they made phones slow.
//
// Its form controls can also be a label around an input, styled with rules such
// as `.input:has(> input[disabled])::placeholder`. For a browser that means any
// change on the page, even one button being disabled, can restyle everything on
// it: with a few hundred garments a phone stalls for over 100 ms each time.
// Raeve only puts these classes on the controls themselves.
//
// The same goes for our own styles: beside a :has(), end a selector with a class
// and never with `> *`, `p` or a bare `:first-child`.
import daisyui from 'daisyui';

const CONTROL = /^\.(input|select|textarea|file-input|toggle)(-|$)/;

/** The selectors of a list, split at the commas that aren't inside brackets. */
function selectorsOf(list) {
  const selectors = [''];
  let depth = 0;
  for (const letter of list) {
    if (letter === '(' || letter === '[') depth++;
    if (letter === ')' || letter === ']') depth--;
    if (letter === ',' && !depth) selectors.push('');
    else selectors[selectors.length - 1] += letter;
  }
  return selectors.map((selector) => selector.trim());
}

function withoutWrappers(rules) {
  if (Array.isArray(rules)) return rules.map(withoutWrappers);
  if (!rules || typeof rules !== 'object') return rules;
  return Object.fromEntries(
    Object.entries(rules).flatMap(([key, value]) => {
      if (key.startsWith('@')) return [[key, withoutWrappers(value)]];
      const kept = selectorsOf(key).filter((one) => !one.includes(':has('));
      return kept.length ? [[kept.join(', '), withoutWrappers(value)]] : [];
    }),
  );
}

const { handler, config } = daisyui({
  exclude: ['validator', 'filter', 'rating'],
});

export default {
  config,
  handler: (api) =>
    handler({
      ...api,
      addComponents: (components, options) =>
        api.addComponents(
          [components]
            .flat()
            .map((rules) =>
              Object.fromEntries(
                Object.entries(rules).map(([name, rule]) => [
                  name,
                  CONTROL.test(name) ? withoutWrappers(rule) : rule,
                ]),
              ),
            ),
          options,
        ),
    }),
};
