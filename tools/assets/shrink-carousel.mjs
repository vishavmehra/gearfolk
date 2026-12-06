// Shrinks the Carousel's own GLBs in place (P0.14): dedup identical accessors and textures, prune unused data. Lossless: no quantization, no
// meshopt or Draco (their wasm decoders are unconfirmed in the Reddit webview). Node names and extras are checked before and after, so the SOCKET_
// and gf keys survive. Re-runnable: a second run changes nothing. Run: node tools/assets/shrink-carousel.mjs
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune } from '@gltf-transform/functions';
import { readdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dir = join(root, 'src/client/public/assets/models/tockton/carousel');
// carousel_base.glb is left as it is: lane L9 owns it (socket empties) and tests/l9/glb.test.ts pins its size to within 5%. The budget passes without it.
const SKIP = new Set(['carousel_base.glb']);
const io = new NodeIO();
const signature = (doc) =>
  JSON.stringify(doc.getRoot().listNodes().map((n) => [n.getName(), n.getExtras()]));

for (const name of (await readdir(dir)).filter((f) => f.endsWith('.glb') && !SKIP.has(f)).sort()) {
  const file = join(dir, name);
  const doc = await io.read(file);
  const before = signature(doc);
  await doc.transform(dedup(), prune({ keepLeaves: true }));
  if (signature(doc) !== before) throw new Error(`${name}: node names or extras changed; not written`);
  await io.write(file, doc);
  console.log(`${name}: ${(await stat(file)).size} bytes`);
}
