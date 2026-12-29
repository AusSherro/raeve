// Draws the app icon and everything cut from it: an R hanging on the rail.
// Run after changing the drawing: node scripts/make-app-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import opentype from 'opentype.js';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const assets = new URL('../public/assets/', import.meta.url).pathname;

const INK = '#12291f';
const TAPE = '#ffd028';
const PAPER = '#fcfdf9';

const file = readFileSync(
  require.resolve('@fontsource/sofia-sans-extra-condensed/files/sofia-sans-extra-condensed-latin-900-normal.woff'),
);
const font = opentype.parse(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
);

/** The letter R as a path, `height` tall, centred on x with its top at y. */
function letter(x, y, height, widen = 1) {
  const at = font.getPath('R', 0, 0, 1000);
  const box = at.getBoundingBox();
  const k = height / (box.y2 - box.y1);
  const left = x - ((box.x1 + box.x2) / 2) * k * widen;
  return `<path transform="translate(${left} ${y - box.y1 * k}) scale(${k * widen} ${k})" d="${at.toPathData(1)}" fill="${INK}"/>`;
}

/** The mark on a 512 canvas. Everything sits in the middle 80%, so it can be cropped to any shape. */
const mark = ({ rail = true, tilt = -5 } = {}) => `
  ${
    rail
      ? `<path d="M-40 118H552" stroke="${INK}" stroke-width="26"/>
  <path d="M-40 112H552" stroke="${PAPER}" stroke-opacity=".55" stroke-width="5"/>`
      : ''
  }
  <g transform="rotate(${tilt} 256 112)">
    <path d="M214 122a42 42 0 1 1 66 33c-15 10-24 18-24 36v24" fill="none" stroke="${INK}" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/>
    ${letter(256, 196, 236, 1.28)}
  </g>`;

const svg = (body, { round = 0, background = TAPE } = {}) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="1024" height="1024">
  <clipPath id="tile"><rect width="512" height="512" rx="${round}"/></clipPath>
  <g clip-path="url(#tile)">${background ? `<rect width="512" height="512" fill="${background}"/>` : ''}${body}</g></svg>`,
  );

const icon = svg(mark(), { round: 112 });
const square = svg(mark());
const save = (image, size, name) =>
  sharp(image)
    .resize(size, size)
    .png()
    .toFile(assets + name);

await save(icon, 512, 'raeve-icon.png');
await save(icon, 192, 'raeve-icon-192.png');
await save(square, 512, 'raeve-icon-maskable.png');
// iPhones round the corners themselves and turn transparency black
await save(square, 180, 'apple-touch-icon.png');
await sharp(icon)
  .resize(512, 512)
  .webp({ quality: 90 })
  .toFile(`${assets}raeve-icon.webp`);

// Too small for a rail: only the hook and the letter. Android shows just the
// shape of the badge, in white.
const small = `<g transform="translate(256 256) scale(1.32) translate(-256 -262)">${mark({ rail: false, tilt: 0 })}</g>`;
const badge = await sharp(svg(small, { background: '' }))
  .resize(96, 96)
  .extractChannel('alpha')
  .toBuffer();
await sharp({
  create: { width: 96, height: 96, channels: 3, background: '#fff' },
})
  .joinChannel(badge)
  .png()
  .toFile(`${assets}badge.png`);

const tiny = svg(small, { round: 96 });
const sizes = [16, 32, 48];
const pngs = await Promise.all(
  sizes.map((size) => sharp(tiny).resize(size, size).png().toBuffer()),
);
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  head.writeUInt8(size, at);
  head.writeUInt8(size, at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(pngs[i].length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += pngs[i].length;
});
writeFileSync(`${assets}../favicon.ico`, Buffer.concat([head, ...pngs]));

// The same mark for use inside pages
writeFileSync(
  new URL('../views/partials/logo.hbs', import.meta.url),
  `{{!-- Raeve's mark, an R on its hook. Made by scripts/make-app-icons.mjs --}}
<svg class="logo" viewBox="150 50 212 392" aria-hidden="true">${mark({
    rail: false,
    tilt: 0,
  })
    .replaceAll(INK, 'currentColor')
    .replace(/\s*\n\s*/g, '')}</svg>
`,
);

// Home screen shortcuts, from the app's own icon set (needs a build first)
const { iconSvg } = require('../dist/graphics/icons.js');
for (const [name, drawing] of [
  ['today', 'calendar'],
  ['add', 'plus'],
  ['outfits', 'outfit'],
]) {
  const art = iconSvg(drawing)
    .replace('<svg ', '<svg x="128" y="128" width="256" height="256" ')
    .replaceAll(
      'class="icon__fill"',
      `fill="${INK}" fill-opacity=".16" stroke="none"`,
    );
  await save(
    svg(
      `<g fill="none" stroke="${INK}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${art}</g>`,
      { round: 256 },
    ),
    192,
    `shortcut-${name}.png`,
  );
}
