// A scan-like PDF with plain (unwrapped) JPEG images, like most scanner apps produce.
import { PDFDocument, StandardFonts } from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
for (let n = 0; n < 2; n++) {
  const jpg = await doc.embedJpg(fs.readFileSync(path.join(dir, `_scan${n}.jpg`)));
  const page = doc.addPage([612, 792]);
  page.drawImage(jpg, { x: 0, y: 0, width: 612, height: 792 });
  page.drawText(`PLAINSCAN page ${n + 1}`, { x: 72, y: 700, size: 24, font });
}
fs.writeFileSync(path.join(dir, 'scanplain.pdf'), await doc.save());
console.log('scanplain.pdf', fs.statSync(path.join(dir, 'scanplain.pdf')).size);
