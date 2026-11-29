// GravityWorks entrypoint (Node 22, standard library only).
//
// What it does: copies this repo's game/ (static files — game/index.html
// plus game/game.js, playable offline in a desktop browser) and
// screenshots/ (4 PNGs; the first by name is the cover) into the output
// directory, then asks the vendored make.fun helper to write
// dossier.json there — the summary the judge reads. Run locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// In the grader MAKEFUN_OUTPUT_DIR is unset and /output is used.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// Caps the scorer enforces (see the kit's reference/gate.json): at most 4
// screenshots of 256 KiB each, at most 993 files / 48 MiB under game/,
// and no path under game/ longer than 1000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalSummary(out, caps, err));
  process.exitCode = 1;
}

// A short, human-readable diagnosis for a refused entry: re-checks the
// things buildDossier enforces and lists what is actually wrong, so a
// local run tells you what to fix before you submit.
function refusalSummary(dir: string, caps: DossierCaps, err: Error): string {
  const lines: string[] = [`main.ts: no dossier.json written: ${err.message}`];
  const gameDir = join(dir, 'game');
  if (!existsSync(gameDir)) {
    lines.push('  - game/ is missing or not a directory (it holds the static game files)');
  } else {
    // Count every entry under game/ (files and folders) against the cap.
    let entries = 0;
    const stack = [gameDir];
    while (stack.length > 0) {
      const current = stack.pop()!;
      let children: string[] = [];
      try {
        children = readdirSync(current);
      } catch {
        lines.push(`  - ${current} cannot be read`);
        break;
      }
      for (const child of children) {
        entries++;
        const childPath = join(current, child);
        try {
          if (statSync(childPath).isDirectory()) stack.push(childPath);
        } catch {
          // A file that went away mid-check: the count above is a lower bound.
        }
      }
    }
    if (entries > caps.game_max_files) {
      lines.push(`  - game/ has ${entries} files and directories (max ${caps.game_max_files})`);
    }
  }
  if (!existsSync(join(gameDir, 'index.html'))) {
    lines.push('  - game/index.html is missing (the page a browser opens)');
  }
  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir)) {
    lines.push('  - screenshots/ is missing');
  } else {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    const maxShots = caps.screenshots?.max ?? 4;
    const maxBytes = caps.screenshots?.max_bytes ?? 262144;
    if (shots.length === 0) lines.push('  - screenshots/ holds no image');
    if (shots.length > maxShots) lines.push(`  - screenshots/ has ${shots.length} files (max ${maxShots})`);
    for (const name of shots) {
      let size = 0;
      try {
        size = statSync(join(shotsDir, name)).size;
      } catch {
        lines.push(`  - screenshots/${name} cannot be read`);
        continue;
      }
      if (size > maxBytes) lines.push(`  - screenshots/${name} is ${size} bytes (max ${maxBytes})`);
      if (!/\.png$/i.test(name) && !/\.jpe?g$/i.test(name)) {
        lines.push(`  - screenshots/${name} is not a PNG or JPEG`);
      }
    }
  }
  return lines.join('\n');
}
