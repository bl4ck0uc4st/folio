import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import fs from 'node:fs';
const [SP, ...cases] = process.argv.slice(2);
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const page = doc.addPage([612, 300]);
let y = 260;
for (const c of cases) {
  const [path, subset] = c.split('|');
  const font = await doc.embedFont(fs.readFileSync(path), { subset: subset === '1' });
  page.drawText(`${path.split('/').pop()} subset=${subset}: Hello office café`, { x: 20, y, size: 13, font, color: rgb(0, 0, 0) });
  y -= 28;
}
fs.writeFileSync(`${SP}/fonttest2.pdf`, await doc.save());
