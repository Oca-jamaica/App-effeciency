// Builds the extension into dist/ (load that folder in chrome://extensions) and zips it.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: { panel: join(here, 'src/panel.ts'), planner: join(here, 'src/planner.ts'), background: join(here, 'src/background.ts') },
  outdir: out,
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  minify: true,
  legalComments: 'none',
});
cpSync(join(here, 'static'), out, { recursive: true });
writeFileSync(join(out, 'manifest.json'), readFileSync(join(here, 'manifest.json')));
const zip = join(here, 'planner-extension.zip');
rmSync(zip, { force: true });
try {
  execFileSync('zip', ['-qr', zip, '.'], { cwd: out });
  console.log(`built ${out} and ${zip}`);
} catch {
  console.log(`built ${out} (install "zip" to also make planner-extension.zip)`);
}
