// Bundles the Custom UI into static/ui/dist (Forge serves that folder).
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const src = new URL('../static/ui/src/', import.meta.url);
const out = new URL('../static/ui/dist/', import.meta.url);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: [new URL('main.js', src).pathname.replace(/^\/([A-Za-z]:)/, '$1')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  outfile: new URL('app.js', out).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  legalComments: 'none',
});
for (const f of ['index.html', 'app.css', 'icon.svg']) await cp(new URL(f, src), new URL(f, out));
console.log('UI built into static/ui/dist');
