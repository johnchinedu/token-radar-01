// Meridian Launch Desk — Entrypoint for make.fun's token-radar-01 (Node 22, standard library only).
//
// Reads the sealed DefiLlama protocol universe from /input/snapshot.json (or --input <file|dir>),
// calibrates empirical MCap/TVL multiples from live-token peers in the same snapshot, ranks all
// eligible pre-token protocols (100% of the $50M watchlist floor + clean sub-$50M early discoveries),
// writes /output/board.json and /output/data.js, copies dashboard/ and screenshots/ into /output,
// and builds /output/dossier.json byte-for-byte with vendor/makefun-board.ts.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadarDataset, parseSnapshot, serializeDataScript, validateBoardGate } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

process.umask(0o022);

const REPO_ROOT = fileURLToPath(new URL('.', import.meta.url));
const DOSSIER_TEXT_MAX_BYTES = 65_536;
const DOSSIER_FILE_MAX_BYTES = 1_572_864;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN_IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function readFlag(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq !== undefined ? eq.slice(name.length + 3) : fallback;
}

function writeReadableFile(dest: string, content: string | Uint8Array): void {
  writeFileSync(dest, content, { mode: 0o644 });
  chmodSync(dest, 0o644);
}

function copyFlatDirectory(srcDir: string, destDir: string): string[] {
  if (!existsSync(srcDir)) return [];
  mkdirSync(destDir, { recursive: true, mode: 0o755 });
  const names = readdirSync(srcDir)
    .filter((name) => !name.startsWith('.'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const copied: string[] = [];
  for (const name of names) {
    const srcPath = join(srcDir, name);
    if (!statSync(srcPath).isFile()) continue;
    const dstPath = join(destDir, name);
    copyFileSync(srcPath, dstPath);
    chmodSync(dstPath, 0o644);
    copied.push(name);
  }
  return copied;
}

const inputArg = readFlag('input', '/input');
const inputPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputPath)) {
  process.stderr.write(`meridian-radar: missing snapshot at ${inputPath}\n`);
  process.exit(2);
}

const outputDir = readFlag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
if (!existsSync(outputDir)) {
  mkdirSync(outputDir, { recursive: true, mode: 0o755 });
}

const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
const { board, radar } = buildRadarDataset(snapshot);
const gateIssue = validateBoardGate(board, snapshot);
if (gateIssue !== null) {
  process.stderr.write(`meridian-radar: board failed gate invariant: ${gateIssue}\n`);
  process.exit(1);
}

writeReadableFile(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeReadableFile(join(outputDir, 'data.js'), serializeDataScript(radar));

const dashFiles = copyFlatDirectory(join(REPO_ROOT, 'dashboard'), join(outputDir, 'dashboard'));
const shotFiles = copyFlatDirectory(join(REPO_ROOT, 'screenshots'), join(outputDir, 'screenshots'));

if (shotFiles.length < 3 || shotFiles.length > 4) {
  process.stderr.write(`meridian-radar: expected 3..4 screenshots in screenshots/, found ${shotFiles.length}\n`);
  process.exit(1);
}
for (const s of shotFiles) {
  if (!PLAIN_IMAGE_NAME.test(s)) {
    process.stderr.write(`meridian-radar: invalid screenshot filename ${s}\n`);
    process.exit(1);
  }
}

const dossierBytes = buildDossier(outputDir, {
  text_max_bytes: DOSSIER_TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: DASHBOARD_CAPS,
});
if (dossierBytes.byteLength > DOSSIER_FILE_MAX_BYTES) {
  process.stderr.write(
    `meridian-radar: dossier.json is ${dossierBytes.byteLength} bytes, exceeding the 1.5 MiB (${DOSSIER_FILE_MAX_BYTES} B) gate cap\n`,
  );
  process.exit(1);
}
writeReadableFile(join(outputDir, 'dossier.json'), dossierBytes);

process.stdout.write(
  `meridian-radar: scored ${board.length} pre-token protocols (${radar.counts.watchlist_count} watchlist + ${radar.counts.early_count} early <$50M; ${radar.counts.live_total} live separated; ${radar.counts.excluded_pre_token} wrappers/CEX excluded)\n` +
    `meridian-radar: wrote board.json, data.js, dashboard/ (${dashFiles.length} files), screenshots/ (${shotFiles.length} images), dossier.json (${dossierBytes.byteLength} bytes)\n`,
);
