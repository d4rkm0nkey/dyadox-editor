// Copyright notices and license texts of the third-party packages in a build. All dependencies are bundled, so the npm
// package has no `dependencies` that would bring their own license files along: every build folder gets the texts of
// exactly the packages it contains, as THIRD-PARTY-LICENSES.txt.
//
//   Vite builds: plugin thirdPartyLicenses() in the vite configs
//   Command line: `tsx scripts/thirdParty.ts <metafile of esbuild> <folder>` (npm run build:cli)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';

export const LICENSE_FILE = 'THIRD-PARTY-LICENSES.txt';
const LICENSE_NAME = /^(licen[sc]e|copying|notice|ofl|third_party_notices)([.-].*)?$/i;

/** Folder of the package a module belongs to; null for our own code and virtual modules. */
export function packageDir(module: string): string | null {
  const file = module.replace(/^\0/, '').split('?')[0]!.replace(/\\/g, '/');
  const m = /^(.*\/node_modules\/|node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(file);
  return m ? m[1]! + m[2]! : null;
}

interface Manifest { name: string; version: string; license?: string; homepage?: string; repository?: string | { url?: string } }

/** The text for all packages behind these modules, sorted by name. Fails if a package has no license text. */
export function licensesText(modules: Iterable<string>): string {
  const packages = new Map<string, string>();
  for (const dir of new Set([...modules].map(packageDir))) {
    if (!dir || !fs.existsSync(path.join(dir, 'package.json'))) continue;
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as Manifest;
    const files = fs.readdirSync(dir).filter((f) => LICENSE_NAME.test(f)).sort();
    if (!files.length) throw new Error(`${pkg.name}@${pkg.version} is part of the build but has no license file (${pkg.license})`);
    const source = pkg.homepage ?? (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url);
    const texts = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim());
    packages.set(`${pkg.name}@${pkg.version}`, [`${pkg.name} ${pkg.version} (${pkg.license})`, ...(source ? [source] : []), '', texts.join('\n\n')].join('\n'));
  }
  const parts = [...packages].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, text]) => text);
  return `Third-party software in this build of Dyadox\n\n${parts.map((p) => `${'='.repeat(80)}\n${p}\n`).join('\n')}`;
}

/** Vite plugin: writes the file next to the bundle. */
export function thirdPartyLicenses(): Plugin {
  return {
    name: 'dyadox-third-party-licenses',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: LICENSE_FILE, source: licensesText(this.getModuleIds()) });
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [metafile, folder] = process.argv.slice(2);
  const meta = JSON.parse(fs.readFileSync(metafile!, 'utf8')) as { inputs: Record<string, unknown> };
  fs.writeFileSync(path.join(folder!, LICENSE_FILE), licensesText(Object.keys(meta.inputs)));
  fs.rmSync(metafile!);
}
