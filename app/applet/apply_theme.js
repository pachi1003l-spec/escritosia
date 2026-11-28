import fs from 'node:fs';
import path from 'node:path';

const files = ['index.html'];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (/\.(tsx?|css|html)$/.test(entry.name)) files.push(p);
  }
}
walk('src');

let changed = 0;
for (const file of files) {
  const orig = fs.readFileSync(file, 'utf8');
  let next = orig
    .replaceAll('#FAF9F6', '#F2E9D8')
    .replaceAll('#F6F4EF', '#E8DCC6')
    .replaceAll('#F3F1EC', '#E8DCC6')
    .replaceAll('#F4F1EA', '#E8DCC6')
    .replaceAll('#F1EFEA', '#E8DCC6')
    .replaceAll('#F7F5F0', '#E8DCC6')
    .replaceAll('#EFECE5', '#E8DCC6')
    .replaceAll('#E5E1D8', '#D6C8AF')
    .replaceAll('#D8D3C8', '#C9B99C')
    .replace(/\bbg-white\b/g, 'bg-[#FAF4E8]');

  if (next !== orig) {
    fs.writeFileSync(file, next, 'utf8');
    changed++;
    console.log('Updated:', file);
  }
}
console.log('Total files updated:', changed);
