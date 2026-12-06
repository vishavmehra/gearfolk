// Renames one key inside the `extras` objects of GLB files, by rewriting only the JSON chunk.
// Geometry, textures and every other chunk are copied byte for byte.
//
//   node tools/assets/rename-extras.mjs <from> <to> <file-or-folder>...
//   node tools/assets/rename-extras.mjs --count <key> <file-or-folder>...     (counts the objects that carry <key>; changes nothing)
import fs from 'node:fs';
import path from 'node:path';

const JSON_CHUNK = 0x4e4f534a;
const MAGIC = 0x46546c67;

function* glbFiles(target) {
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) yield* glbFiles(path.join(target, entry.name));
  } else if (target.toLowerCase().endsWith('.glb')) {
    yield target;
  }
}

/** Renames `from` to `to` in every `extras` object under `node`, keeping key order. Returns how many objects changed. */
function renameIn(node, from, to) {
  let changed = 0;
  if (Array.isArray(node)) {
    for (const item of node) changed += renameIn(item, from, to);
    return changed;
  }
  if (node === null || typeof node !== 'object') return 0;
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (key === 'extras' && value !== null && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, from)) {
      if (Object.hasOwn(value, to)) throw new Error(`extras already has "${to}"`);
      const rebuilt = {};
      for (const k of Object.keys(value)) rebuilt[k === from ? to : k] = value[k];
      node[key] = rebuilt;
      changed++;
    }
    changed += renameIn(node[key], from, to);
  }
  return changed;
}

function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== MAGIC || buf.readUInt32LE(4) !== 2) throw new Error(`${file}: not a GLB 2.0 file`);
  const jsonLength = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== JSON_CHUNK) throw new Error(`${file}: first chunk is not JSON`);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));
  return { buf, json, jsonLength, rest: buf.subarray(20 + jsonLength) };
}

function rewrite(file, from, to) {
  const { json, rest } = readGlb(file);
  const changed = renameIn(json, from, to);
  if (changed === 0) return 0;
  let text = Buffer.from(JSON.stringify(json), 'utf8');
  const padded = Buffer.alloc(Math.ceil(text.length / 4) * 4, 0x20); // JSON chunks are padded with spaces
  text.copy(padded);
  text = padded;
  const header = Buffer.alloc(20);
  header.writeUInt32LE(MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + text.length + rest.length, 8);
  header.writeUInt32LE(text.length, 12);
  header.writeUInt32LE(JSON_CHUNK, 16);
  fs.writeFileSync(file, Buffer.concat([header, text, rest]));
  return changed;
}

function countKey(file, key) {
  let n = 0;
  (function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== 'object') return;
    for (const k of Object.keys(node)) {
      if (k === 'extras' && node[k] !== null && typeof node[k] === 'object' && Object.hasOwn(node[k], key)) n++;
      walk(node[k]);
    }
  })(readGlb(file).json);
  return n;
}

const args = process.argv.slice(2);
if (args[0] === '--count') {
  const [, key, ...targets] = args;
  let total = 0;
  for (const target of targets) for (const file of glbFiles(target)) total += countKey(file, key);
  console.log(`${total} extras objects carry "${key}"`);
} else {
  const [from, to, ...targets] = args;
  if (!from || !to || targets.length === 0) {
    console.error('usage: rename-extras.mjs <from> <to> <file-or-folder>...  |  --count <key> <file-or-folder>...');
    process.exit(2);
  }
  let files = 0;
  let objects = 0;
  for (const target of targets) {
    for (const file of glbFiles(target)) {
      const n = rewrite(file, from, to);
      if (n > 0) {
        files++;
        objects += n;
      }
    }
  }
  console.log(`${objects} extras objects renamed in ${files} files`);
}
