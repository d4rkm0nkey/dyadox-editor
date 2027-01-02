// Bundles the command line (npm run build:cli): dist-cli/dyadox.mjs, and dist-cli/mermaid.mjs next to it, which only
// docs with Mermaid blocks load (server/mermaid.mjs). dist-cli/meta.json lists what is in them, for the license texts.
import { build } from 'esbuild';
import fs from 'node:fs';

const common = { bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'warning', metafile: true };
const results = await Promise.all([
  build({
    ...common,
    entryPoints: ['server/cli.ts'],
    outfile: 'dist-cli/dyadox.mjs',
    external: ['./mermaid.mjs'],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  }),
  build({ ...common, entryPoints: ['server/mermaid.mjs'], outfile: 'dist-cli/mermaid.mjs', minify: true }),
]);
fs.writeFileSync('dist-cli/meta.json', JSON.stringify({ inputs: Object.assign({}, ...results.map((r) => r.metafile.inputs)) }));
