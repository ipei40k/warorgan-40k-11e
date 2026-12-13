/*
 * Automatic build: checks IRONBUILT's manifest and, only if something changed, downloads the
 * datasets, verifies them, converts them and writes dist/<ZIP>. Run by .github/workflows/dataset.yml.
 * Nothing is written to dist/ unless every check passes, so a broken dataset is never published.
 * Needs Node 22 and no dependencies. Set FORCE=true to rebuild even if nothing changed.
 */
import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import process from 'node:process';
import './converter.js';

const { convert, toFiles, makeZip } = globalThis.IronbuiltToWarOrgan;

const RAW = 'https://raw.githubusercontent.com/IRONBUILT-LLC/ironbuilt-data/main/';
const ZIP_NAME = 'WarOrgan-40k-11th-IRONBUILT.zip'; // fixed: the WarOrgan data source URL depends on it
const STATE = 'state/last-build.json';
const IDS = { main: 'wh40k-11e', legends: 'wh40k-11e-legends', titans: 'wh40k-11e-titans' };
const MIN_UNITS_RATIO = 0.8; // stop if the new dataset lost more than 20% of the units

const enc = new TextEncoder();

async function sha256(data) {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  const h = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function download(url) {
  let last;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (err) {
      last = err;
      if (attempt < 4) await new Promise(r => setTimeout(r, attempt * 3000));
    }
  }
  throw new Error(`No se pudo descargar ${url}: ${last.message}`);
}
const text = bytes => new TextDecoder().decode(bytes);

async function output(values) {
  for (const [k, v] of Object.entries(values)) console.log(`${k}=${v}`);
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${String(v).replace(/[\r\n]+/g, ' ')}\n`).join(''));
  }
}

async function readState() {
  try { return JSON.parse(await readFile(STATE, 'utf8')); } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

async function run() {
  const state = await readState();
  const manifest = JSON.parse(text(await download(RAW + 'manifest.json')));
  const entries = {};
  for (const [key, id] of Object.entries(IDS)) {
    const e = (manifest.datasets || []).find(d => d.id === id);
    if (!e || !e.sha256) throw new Error(`El manifest de IRONBUILT no incluye '${id}' con su sha256.`);
    if (!/^https:\/\/(raw\.githubusercontent\.com|cdn\.jsdelivr\.net\/gh)\/IRONBUILT-LLC\/ironbuilt-data[@/]/.test(e.url)) throw new Error(`URL inesperada para '${id}': ${e.url}`);
    entries[key] = e;
  }

  // Rebuild when IRONBUILT's data changes, and also when this converter or the style data change.
  const styleText = await readFile('data/warorgan-style.json', 'utf8');
  const converterText = await readFile('src/converter.js', 'utf8');
  const fingerprint = await sha256(JSON.stringify([Object.values(entries).map(e => [e.id, e.sha256]), await sha256(styleText), await sha256(converterText)]));
  if (fingerprint === state.fingerprint && process.env.FORCE !== 'true') {
    console.log(`Sin cambios: IRONBUILT sigue en ${entries.main.version}.`);
    await output({ changed: false });
    return;
  }

  // Legal check: keep copies of IRONBUILT's terms and credits, and stop if the licence changed.
  const [licence, notice, credits] = await Promise.all(['LICENSE', 'NOTICE', 'contributions/CONTRIBUTIONS.md'].map(f => download(RAW + f)));
  if (!/CC BY-SA 4\.0/i.test(text(licence))) throw new Error('La licencia de IRONBUILT ya no menciona CC BY-SA 4.0. Revísala antes de seguir publicando.');

  const sources = {};
  for (const [key, e] of Object.entries(entries)) {
    console.log(`Descargando ${e.id} ${e.version}`);
    const bytes = await download(e.url);
    if ((await sha256(bytes)) !== e.sha256.toLowerCase()) throw new Error(`El sha256 de ${e.id} no coincide con el manifest.`);
    sources[key] = JSON.parse(text(bytes));
  }

  const res = convert(sources, JSON.parse(styleText), { minBuild: (state.build || 0) + 1 });
  for (const e of res.log.entries) console.log(`[${e.level}] ${e.m}`);
  const errors = res.log.entries.filter(e => e.level === 'error');
  if (errors.length) throw new Error(`${errors.length} errores de validación; no se publica. Primero: ${errors[0].m}`);

  const units = res.rosters.reduce((a, r) => a + r.roster.Units.length, 0);
  const factions = res.definition.Factions.length;
  if (process.env.FORCE !== 'true') {
    if (state.factions && factions < state.factions) throw new Error(`Faltan facciones: antes ${state.factions}, ahora ${factions}. No se publica.`);
    if (state.units && units < state.units * MIN_UNITS_RATIO) throw new Error(`Faltan unidades: antes ${state.units}, ahora ${units}. No se publica.`);
  }

  const zip = new Uint8Array(await (await makeZip(toFiles(res))).arrayBuffer());
  const version = res.info.Version;
  const notes = [
    `Dataset no oficial de Warhammer 40,000 11ª edición para War Organ, versión \`${version}\`.`,
    '',
    `- Origen: [the IRONBUILT community dataset](https://github.com/IRONBUILT-LLC/ironbuilt-data), versión \`${entries.main.version}\``,
    `- Legends: \`${entries.legends.version}\` · Titanes: \`${entries.titans.version}\``,
    `- ${factions} facciones, ${units} unidades`,
    '',
    `**Instalar:** en War Organ, *Data Sets → Import from file*, y elige \`${ZIP_NAME}\` sin descomprimir.`,
    '',
    'Datos adaptados (convertidos de formato y reorganizados) y compartidos bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) en lo que respecta a la aportación de la comunidad de IRONBUILT. [Créditos de sus colaboradores](https://github.com/IRONBUILT-LLC/ironbuilt-data/blob/main/contributions/CONTRIBUTIONS.md).',
    '',
    'Warhammer 40,000 es propiedad de Games Workshop Limited. Proyecto de fans sin relación ni respaldo de Games Workshop, IRONBUILT, BSData ni War Organ. Consulta `NOTICE.md`.',
    '',
  ].join('\n');

  await mkdir('dist', { recursive: true });
  await mkdir('state', { recursive: true });
  await mkdir('upstream', { recursive: true });
  await writeFile(`dist/${ZIP_NAME}`, zip);
  await writeFile('dist/release-notes.md', notes);
  await writeFile('upstream/LICENSE', licence);
  await writeFile('upstream/NOTICE', notice);
  await writeFile('upstream/CONTRIBUTIONS.md', credits);
  await writeFile(STATE, JSON.stringify({
    fingerprint, version, build: Number(version.split('.')[2]), published: res.info.PublishDate, factions, units,
    ironbuilt: Object.fromEntries(Object.values(entries).map(e => [e.id, e.version])),
  }, null, 2) + '\n');
  await output({ changed: true, tag: `v${version}`, version, source: entries.main.version, zip: `dist/${ZIP_NAME}` });
}

try {
  await run();
} catch (err) {
  console.error(`::error::${String(err.message).replace(/[\r\n]+/g, ' ')}`);
  console.error(err.stack);
  process.exitCode = 1;
}
