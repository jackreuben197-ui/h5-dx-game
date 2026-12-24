// Run after importing original Spine pages. No skeleton or atlas edits.
import sharp from 'sharp';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../src/assets/style1/resources/spine/prop/', import.meta.url));
const check = process.argv.includes('--check');
const targets = {
  expressionBaseballOther: 1536, expressionBaseballReceiver: 1536, expressionBaseballSender: 1536,
  expressionBeer: 1024, expressionBeerScreen: 1024, expressionBox: 1024, expressionBoxScreen: 1024,
  expressionFish: 1024, expressionFishScreenReceiver: 1024, expressionFishScreenSender: 1024, expressionFishWave: 1024,
};
let pages = 0, resized = 0;
for (const [folder, limit] of Object.entries(targets)) {
  const dir = join(root, folder);
  const files = await readdir(dir);
  const seen = new Set();
  for (const file of files.filter(f => f.endsWith('.atlas'))) {
    const atlas = await readFile(join(dir, file), 'utf8');
    for (const [, name, w, h] of atlas.matchAll(/^([^\r\n]+\.png)[ \t]*\r?\nsize:[ \t]*(\d+),[ \t]*(\d+)/gm)) {
      assert(files.includes(name), file + ': unknown page ' + name);
      seen.add(name);
      const path = join(dir, name);
      const source = sharp(await readFile(path));
      const { width, height } = await source.metadata();
      const scale = Math.min(1, limit / Math.max(+w, +h));
      const target = [+w * scale, +h * scale];
      pages++;
      if (width === target[0] && height === target[1]) continue;
      assert(!check, path + ': unexpected texture size');
      assert.deepEqual([width, height], [+w, +h], path + ': import the original page first');
      const { data, info } = await source.resize({ width: limit, height: limit, fit: 'inside', kernel: 'lanczos3' })
        .png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
      assert.deepEqual([info.width, info.height], target);
      await writeFile(path, data);
      resized++;
    }
  }
  assert.deepEqual(seen, new Set(files.filter(f => f.endsWith('.png'))), folder);
}
console.log({ pages, resized });
