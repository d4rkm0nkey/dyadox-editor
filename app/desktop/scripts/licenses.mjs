// License texts of the Rust packages in the desktop app, for the packages of the system (deb.files in tauri.conf.json).
// Those of the web part come from scripts/thirdParty.ts. Called by build.mjs; fails if a package has no text.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LICENSE_NAME = /^(licen[sc]e|copying|notice|copyright|unlicense)([.-].*)?$/i;

// For packages that name their license but bring no text along
const MIT = (who) => `Copyright (c) ${who}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const BSD3 = (who) => `Copyright (c) ${who}

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim();
const textsIn = (pkg) => {
  const dir = path.dirname(pkg.manifest_path);
  return fs.readdirSync(dir).filter((f) => LICENSE_NAME.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => read(path.join(dir, f)));
};

/** Writes the texts of all packages the app is built from (not those that only run while building) to `out`. */
export function writeLicenses(manifest, out, target) {
  const args = ['metadata', '--locked', '--format-version', '1', '--manifest-path', manifest];
  // Without a target (one binary for two processors) the packages of all systems, which is more than needed but never less
  if (target) args.push('--filter-platform', target);
  const meta = JSON.parse(execFileSync('cargo', args, { encoding: 'utf8', maxBuffer: 1 << 28 }));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const packages = new Map(meta.packages.map((p) => [p.id, p]));
  const used = new Set();
  const queue = [meta.resolve.root];
  while (queue.length) {
    const id = queue.pop();
    if (used.has(id)) continue;
    used.add(id);
    for (const dep of nodes.get(id).deps) {
      const runs = dep.dep_kinds.some((k) => k.kind === null) && !packages.get(dep.pkg).targets.every((t) => t.kind.includes('proc-macro'));
      if (runs) queue.push(dep.pkg);
    }
  }
  const list = [...used].map((id) => packages.get(id)).filter((p) => p.source).sort((a, b) => (`${a.name} ${a.version}` < `${b.name} ${b.version}` ? -1 : 1));
  const mpl = list.filter((p) => p.license === 'MPL-2.0').flatMap(textsIn)[0];
  const parts = list.map((pkg) => {
    let texts = textsIn(pkg);
    if (!texts.length) {
      const who = pkg.authors.join(', ') || `the authors of ${pkg.name}`;
      if (/\bMIT\b/.test(pkg.license)) texts = [MIT(who)];
      else if (pkg.license === 'BSD-3-Clause') texts = [BSD3(who)];
      else if (pkg.license === 'MPL-2.0' && mpl) texts = [mpl];
      else throw new Error(`${pkg.name} ${pkg.version} is part of the app but has no license file (${pkg.license})`);
    }
    return `${'='.repeat(80)}\n${pkg.name} ${pkg.version} (${pkg.license})\nSource: https://crates.io/crates/${pkg.name}/${pkg.version}\n\n${texts.join('\n\n')}\n`;
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `Rust packages in this build of Dyadox\n\n${parts.join('\n')}`);
  return list.length;
}
