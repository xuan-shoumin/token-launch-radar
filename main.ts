// Token Launch Radar — Node 22 entrypoint, standard library only.
// Reads the sealed snapshot, joins reviewed research, computes the board, copies the offline
// dashboard/screenshots and writes the official byte-exact dossier last.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot, type Guide } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT = dirname(fileURLToPath(import.meta.url));
const STARTED_AT = Date.now();
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const equals = process.argv.find(a => a.startsWith(`--${name}=`));
  return equals === undefined ? fallback : equals.slice(name.length + 3);
}

function readGuides(path: string): Guide[] {
  const text = readFileSync(path, 'utf8');
  const guides = text.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line) as Guide);
  if (guides.length === 0) throw new Error(`research: no guides in ${path}`);
  return guides;
}

function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) throw new Error(`missing required directory: ${from}`);
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    for (const entry of readdirSync(join(from, rel), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const source = join(from, rel, entry.name);
      const destination = join(to, rel, entry.name);
      if (entry.isDirectory()) {
        stack.push(rel === '' ? entry.name : `${rel}/${entry.name}`);
      } else if (entry.isFile()) {
        if (!IMAGE_NAME.test(entry.name)) throw new Error(`invalid dashboard file name: ${rel}/${entry.name}`);
        mkdirSync(dirname(destination), { recursive: true });
        copyFileSync(source, destination);
        copied.push(rel === '' ? entry.name : `${rel}/${entry.name}`);
      } else {
        throw new Error(`dashboard contains a non-regular entry: ${source}`);
      }
    }
  }
  return copied.sort();
}

const inputArg = resolve(arg('input', '/input'));
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}; pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = resolve(arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output'));
const protectedDirs = ['data','dashboard','screenshots','vendor','lib','official','research','scripts','tests','.git'].map(dir => resolve(ROOT,dir));
if (out === resolve(sep) || out === ROOT || ROOT.startsWith(`${out}${sep}`) || protectedDirs.some(dir => out === dir || out.startsWith(`${dir}${sep}`))) {
  process.stderr.write(`token radar: refusing unsafe output directory ${out}\n`);
  process.exit(2);
}

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const guides = readGuides(join(ROOT, 'data', 'farm-guides.jsonl'));
const referencePath = join(ROOT, 'data', 'reference-protocols.jsonl');
const references = existsSync(referencePath) ? readGuides(referencePath) : [];
const { board, radar } = buildRadar(snapshot, guides, references);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: model produced a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

// /output is a root-owned mount point in the grader: remove only its children, never the root.
mkdirSync(out, { recursive: true });
for (const entry of readdirSync(out)) rmSync(join(out, entry), { recursive: true, force: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board }, null, 2)}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));
const dashboardFiles = copyTree(join(ROOT, 'dashboard'), join(out, 'dashboard'));
const shots = copyTree(join(ROOT, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) throw new Error(`screenshots: expected 3 or 4 images, found ${shots.length}`);
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) throw new Error(`screenshots: invalid name ${name}`);
  const file = join(out, 'screenshots', name);
  const size = statSync(file).size;
  if (size > SCREENSHOT_CAPS.max_bytes) throw new Error(`screenshots/${name}: ${size} bytes exceeds cap`);
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: DASHBOARD_CAPS,
}));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} snapshot protocols; ${snapshot.watchlist.length} watchlist; ` +
  `${board.length} board rows (${radar.counts.watchlist_covered} watchlist + ${radar.counts.non_watchlist_rows} non-watchlist); ` +
  `${references.length} infrastructure references; ${radar.counts.total_supported} total supported\n` +
  `token radar: ${dashboardFiles.length} dashboard files; ${shots.length} screenshots; output ${out}\n` +
  `token radar: elapsed ${Date.now() - STARTED_AT} ms; max RSS ${process.resourceUsage().maxRSS} KiB\n`,
);
