import fontkit from '@pdf-lib/fontkit';
import fs from 'node:fs';
for (const p of process.argv.slice(2)) {
  try {
    const f = fontkit.create(fs.readFileSync(p));
    const run = f.layout('Hello office');
    const g = f.glyphForCodePoint(72);
    console.log(p.split('/').pop(), 'ok glyphs', f.numGlyphs, 'H adv', g.advanceWidth, 'bbox', JSON.stringify(g.bbox), 'run', run.glyphs.map(x => x.id).join(','));
    const sub = f.createSubset(); for (const gl of run.glyphs) sub.includeGlyph(gl);
    const chunks = []; const s = sub.encodeStream(); s.on('data', c => chunks.push(c)); await new Promise(r => s.on('end', r));
    const bytes = Buffer.concat(chunks); fs.writeFileSync(p + '.sub.ttf', bytes);
    const re = fontkit.create(bytes); console.log('   subset ok glyphs', re.numGlyphs, 'g1 adv', re.getGlyph(1).advanceWidth, 'path', re.getGlyph(1).path.commands.length);
  } catch (e) { console.log(p.split('/').pop(), 'FAIL', e.message); }
}
