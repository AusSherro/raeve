import type { Size } from './arrange';

/**
 * A PDF with one JPEG per page and nothing else: no author, dates or other
 * details about where it came from.
 */
export function picturePdf(pictures: Buffer[], size: Size): Buffer {
  // 6 inches wide on paper
  const width = 432;
  const height = Math.round((width * size.height) / size.width);
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (...chunks: (string | Buffer)[]) => {
    for (const chunk of chunks) {
      const bytes = Buffer.from(chunk as string);
      parts.push(bytes);
      length += bytes.length;
    }
  };
  const object = (id: number, ...body: (string | Buffer)[]) => {
    offsets[id] = length;
    write(`${id} 0 obj\n`, ...body, '\nendobj\n');
  };

  write('%PDF-1.4\n');
  object(1, '<</Type/Catalog/Pages 2 0 R>>');
  const pages = pictures.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  object(2, `<</Type/Pages/Count ${pictures.length}/Kids[${pages}]>>`);
  pictures.forEach((picture, i) => {
    const id = 3 + i * 3;
    const content = `q ${width} 0 0 ${height} 0 0 cm /P Do Q`;
    object(
      id,
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]` +
        `/Resources<</XObject<</P ${id + 2} 0 R>>>>/Contents ${id + 1} 0 R>>`,
    );
    object(
      id + 1,
      `<</Length ${content.length}>>stream\n${content}\nendstream`,
    );
    object(
      id + 2,
      `<</Type/XObject/Subtype/Image/Width ${size.width}/Height ${size.height}` +
        `/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode` +
        `/Length ${picture.length}>>stream\n`,
      picture,
      '\nendstream',
    );
  });
  const start = length;
  const entries = offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
  write(
    `xref\n0 ${offsets.length}\n0000000000 65535 f \n${entries.join('')}`,
    `trailer\n<</Size ${offsets.length}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`,
  );
  return Buffer.concat(parts);
}
