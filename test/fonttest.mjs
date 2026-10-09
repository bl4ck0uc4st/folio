import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import fs from 'node:fs';
const SP = process.argv[2];
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const page = doc.addPage([612, 792]);
let y = 740;
for (const f of ['Carlito-Regular', 'Carlito-Bold', 'Caladea-Italic', 'LiberationSans-Regular', 'LiberationSerif-BoldItalic', 'LiberationMono-Regular']) {
  const bytes = fs.readFileSync(`${SP}/fonts/${f}.woff`);
  const font = await doc.embedFont(bytes, { subset: true, features: { liga: false } });
  const fk = fontkit.create(bytes);
  const txt = `${f}: office — “quotes” ₹1,250 café Ωμέγα Привет ✓ • fi`;
  page.drawText(txt, { x: 40, y, size: 14, font, color: rgb(0.1, 0.1, 0.4) });
  console.log(f, 'upm', fk.unitsPerEm, 'asc', fk.ascent, 'desc', fk.descent, 'gap', fk.lineGap, 'width', font.widthOfTextAtSize('Hello world', 12).toFixed(2), 'has ✓', fk.hasGlyphForCodePoint(0x2713), 'has ₹', fk.hasGlyphForCodePoint(0x20b9));
  y -= 30;
}
fs.writeFileSync(`${SP}/fonttest.pdf`, await doc.save());
