// Lanterndeep hand-in entrypoint.
// Run with Node 22 (standard library only, TypeScript types stripped natively).
//
// What it does, in order:
//   1. Copies the playable game/ tree next to this file into the output dir.
//   2. Copies screenshots/ alongside it when that folder exists.
//   3. Builds dossier.json with the vendored make.fun game library so the
//      judges see the same screenshots, caps and source outline we shipped.
//
// Output defaults to /output; set MAKEFUN_OUTPUT_DIR to redirect it locally,
// e.g. MAKEFUN_OUTPUT_DIR=out node main.ts
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function copyTree(name: string): boolean {
  const from = join(root, name);
  if (!existsSync(from)) return false;
  cpSync(from, join(outDir, name), { recursive: true });
  return true;
}

mkdirSync(outDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
console.log('Lanterndeep dossier written to', join(outDir, 'dossier.json'));
