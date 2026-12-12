// Parse and link every source module without running it, so a typo or a
// missing export fails CI even in browser-only code that no unit test imports.
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import vm from 'node:vm';

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else if (p.endsWith('.js')) yield p;
  }
}

const cache = new Map();
async function load(file) {
  file = resolve(file);
  if (!cache.has(file)) cache.set(file, new vm.SourceTextModule(await readFile(file, 'utf8'), { identifier: file }));
  return cache.get(file);
}
const linker = (spec, ref) => {
  if (/^https?:/.test(spec)) return new vm.SyntheticModule(['AutoModel', 'AutoProcessor', 'RawImage', 'env'], () => {}); // CDN import in the worker
  return load(resolve(dirname(ref.identifier), spec));
};

let bad = 0;
for await (const f of walk('src')) {
  try { const m = await load(f); if (m.status === 'unlinked') await m.link(linker); }
  catch (e) { bad++; console.error(`${f}: ${e.message}`); }
}
try { new vm.Script(await readFile('sw.js', 'utf8'), { filename: 'sw.js' }); } catch (e) { bad++; console.error(`sw.js: ${e.message}`); }
if (bad) process.exit(1);
console.log('all sources parse and link');
