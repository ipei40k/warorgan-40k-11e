// Converts a list exported as text by the official Warhammer 40,000 app into a War Organ list (ArmyList, .worg),
// using the units, models and wargear of this dataset. Runs in the browser and in Node; no dependencies.
//
//   const datos = cargarDatos(definicion, rosters);   // DataSetDefinition.json and { 'Space Marines': {...}, ... }
//   const { lista, avisos } = importar(texto, datos, { id, ahora });
//
// The list format is WarOrgan.Model.UserData.ArmyList (zenchovey/WarOrgan.Data). War Organ picks up a .worg file
// left in Lists/<dataset id>/ and adds it to its own index, so nothing else needs writing.

export const DATASET_ID = '40k 11e Community';

// ---------- names ----------

const norm = s => String(s ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u2018\u2019\u02bc`´]/g, "'").replace(/[\u2010-\u2015]/g, '-')
  .toLowerCase().replace(/\s+/g, ' ').trim();

const singularWord = w => {
  if (w.length <= 3 || !w.endsWith('s') || w.endsWith('ss') || w.endsWith('us') || w.endsWith('is')) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
};
const singular = s => norm(s).split(' ').map(singularWord).join(' ');
const sinNumero = s => norm(s).replace(/^\d+\s*x?\s+/, '');
const tokens = s => new Set(singular(s).split(/[\s,()]+/).filter(Boolean));
const contiene = (a, b) => [...b].every(t => a.has(t));

// ---------- text parsing ----------

const RE_UNIDAD = /^(.+?)\s*\((\d[\d.,]*)\s*(?:pts|points?)\)\s*$/i;
const RE_CANTIDAD = /^(\d+)\s*x\s+(.+)$/i;
const RE_TAMANO = /^(combat patrol|incursion|strike force|onslaught)\b/i;
const numero = s => parseInt(String(s).replace(/[.,\s]/g, ''), 10);

function esCabeceraSeccion(l) {
  if (/^attached unit\s*\d*$/i.test(l)) return true;
  return /[A-Z]/.test(l) && l === l.toUpperCase() && !RE_UNIDAD.test(l) && !/\d+\s*x\s/i.test(l);
}

export function leerTexto(texto) {
  const lineas = String(texto).replace(/\r/g, '').split('\n').map(l => l.replace(/\t/g, '    ').replace(/\s+$/, ''));
  const r = { nombre: '', cabecera: [], unidades: [], fin: '' };
  let i = 0;
  while (i < lineas.length && !lineas[i].trim()) i++;
  if (i < lineas.length) {
    const m = RE_UNIDAD.exec(lineas[i].trim());
    r.nombre = (m ? m[1] : lineas[i]).trim();
    i++;
  }
  // Header: everything up to the first section title or unit line.
  for (; i < lineas.length; i++) {
    const l = lineas[i].trim();
    if (!l) continue;
    if (RE_TAMANO.test(l)) { r.cabecera.push(l); i++; break; }
    if (esCabeceraSeccion(l) || (RE_UNIDAD.test(l) && !/detachment points?\)/i.test(l))) break;
    r.cabecera.push(l);
  }
  // Units. The official app nests with bullets (• then ◦); IRONBUILT's text bullets only the first item of each
  // level and indents the rest to the same column. So the level comes from the column where the text starts.
  let bloque = 0, unidad = null;
  const cerrar = () => { if (unidad) unidad.lineas = arbol(unidad.items); };
  for (; i < lineas.length; i++) {
    const cruda = lineas[i];
    const l = cruda.trim();
    if (!l) continue;
    if (/^exported with/i.test(l)) { r.fin = l; continue; }
    const sangria = cruda.length - cruda.trimStart().length;
    const vineta = /^[•◦▪➤►\-*]\s*/.exec(l);
    if (!vineta && sangria === 0) {
      if (/^attached unit\s*\d*$/i.test(l)) { bloque = r.unidades.length + 1000; continue; }
      if (esCabeceraSeccion(l)) { bloque = 0; continue; }
      const m = RE_UNIDAD.exec(l);
      if (m) {
        cerrar();
        unidad = { nombre: m[1].trim(), puntos: numero(m[2]), bloque, items: [], lineas: [], adjunta: null, jefe: false, mejora: null };
        r.unidades.push(unidad);
      }
      continue;
    }
    if (!unidad) continue;
    const contenido = l.slice(vineta ? vineta[0].length : 0).trim();
    let m;
    if ((m = /^attached as:\s*(.+)$/i.exec(contenido))) { unidad.adjunta = /bodyguard/i.test(m[1]) ? 'guardia' : 'lider'; continue; }
    if (/^warlord$/i.test(contenido)) { unidad.jefe = true; continue; }
    if ((m = /^enhancements?:\s*(.+)$/i.exec(contenido))) { unidad.mejora = m[1].trim(); continue; }
    m = RE_CANTIDAD.exec(contenido);
    unidad.items.push({ col: sangria + (vineta ? vineta[0].length : 0), perfil: !!vineta && /^[➤►]/.test(vineta[0]), cantidad: m ? +m[1] : 1, nombre: (m ? m[2] : contenido).trim() });
  }
  cerrar();
  return r;
}

function arbol(items) {
  const visibles = items.filter(x => !x.perfil);
  if (!visibles.length) return [];
  const min = Math.min(...visibles.map(x => x.col));
  const out = [];
  let padre = null;
  for (const x of items) {
    if (!x.perfil && x.col === min) { padre = { cantidad: x.cantidad, nombre: x.nombre, hijos: [] }; out.push(padre); }
    else if (padre && !x.perfil) padre.hijos.push({ cantidad: x.cantidad, nombre: x.nombre });
    // Weapon profile lines (➤ Plasma pistol - standard) repeat a weapon already listed: skip them.
  }
  return out;
}

// ---------- dataset ----------

export function cargarDatos(definicion, rosters) {
  const faccionPorNombre = new Map(), faccionPorClave = new Map();
  for (const f of definicion.Factions || []) {
    faccionPorNombre.set(norm(f.Name), f);
    if (!faccionPorClave.has(norm(f.FactionKeyword))) faccionPorClave.set(norm(f.FactionKeyword), f);
  }
  const rosterPorNombre = new Map(Object.entries(rosters).map(([k, v]) => [norm(k), v]));
  const tamanos = definicion.BattleSizeDefinitions || [];
  return { definicion, rosters: rosterPorNombre, faccionPorNombre, faccionPorClave, tamanos };
}

function rosterDeClave(datos, clave) {
  const f = datos.faccionPorClave.get(norm(clave));
  return [f ? f.Name : clave];
}

// Rosters a faction can take units from, in War Organ's order: its own, its primary allies, then the other allies.
function rostersDeFaccion(datos, faccion) {
  const nombres = [faccion.Name];
  const aliados = faccion.Allies || [];
  for (const a of aliados.filter(a => a.IsIncludedInPrimaryRoster)) nombres.push(...rosterDeClave(datos, a.FactionKeyword));
  for (const a of aliados.filter(a => !a.IsIncludedInPrimaryRoster)) nombres.push(...rosterDeClave(datos, a.FactionKeyword));
  const r = [];
  for (const n of nombres) {
    for (const [nombre, legends] of [[n, false], [n + ' Legends', true]]) {
      const roster = datos.rosters.get(norm(nombre));
      if (roster && !r.some(x => x.roster === roster)) r.push({ roster, legends });
    }
  }
  return r;
}

// ---------- conversion ----------

function buscarFaccion(datos, cabecera, avisos) {
  const candidatas = [];
  for (const l of cabecera.slice(0, 3)) {
    let t = l.replace(/^adeptus astartes\s*\((.+)\)$/i, '$1');
    t = t.replace(/^t'?\u2019?au empire$/i, 'Tau Empire');
    const f = datos.faccionPorNombre.get(norm(t)) || datos.faccionPorNombre.get(norm(t.replace(/[’']/g, '')));
    if (f) candidatas.push(f);
  }
  // The second line is the chapter or sub-faction when there is one (Space Marines / Ultramarines).
  if (candidatas.length) return candidatas[candidatas.length - 1];
  avisos.push(`No reconozco la facción (${cabecera.slice(0, 2).join(' / ')}).`);
  return null;
}

function buscarDestacamentos(rosters, cabecera) {
  const todos = new Map();
  for (const { roster } of rosters) for (const d of roster.Detachments || []) if (!todos.has(norm(d.Name))) todos.set(norm(d.Name), d);
  const encontrados = [];
  let linea = null;
  for (const l of cabecera) {
    const limpia = l.replace(/\(\s*\d+\s*detachment points?\s*\)/i, '').trim();
    const partes = limpia.split(/,\s*(?:and\s+)?|\s+and\s+/i).map(s => s.trim()).filter(Boolean);
    const ds = partes.map(p => todos.get(norm(p))).filter(Boolean);
    if (ds.length && ds.length === partes.length) { encontrados.push(...ds); linea = l; break; }
  }
  return { destacamentos: encontrados, linea };
}

function buscarUnidad(rosters, nombre) {
  const n = norm(nombre), s = singular(nombre);
  for (const pasada of [u => norm(u.Id) === n || norm(u.DisplayName) === n, u => singular(u.Id) === s || singular(u.DisplayName) === s]) {
    for (const { roster, legends } of rosters) {
      const u = (roster.Units || []).find(pasada);
      if (u) return { unidad: u, legends };
    }
  }
  return null;
}

function buscarModelo(comp, nombre) {
  const ms = comp.ModelCompositions || [];
  if (!ms.length) return null;
  const s = singular(nombre), t = tokens(nombre);
  let m = ms.find(x => singular(x.ModelName) === s)
    || ms.find(x => contiene(tokens(x.ModelName), t))
    || ms.find(x => contiene(t, tokens(x.ModelName)));
  if (!m) {
    // "Agent w/ plasma pistol" → "Inquisitorial Agents": the model sharing the most words.
    let mejor = 0;
    for (const x of ms) {
      const comunes = [...tokens(x.ModelName)].filter(w => w.length > 2 && t.has(w)).length;
      if (comunes > mejor || (comunes === mejor && comunes && m && m.Limit && m.Limit.Min === 0)) { mejor = comunes; m = x; }
    }
    if (!mejor) return null;
  }
  // Our dataset keeps other spellings of a model as an extra entry at 0 models; prefer the real entry.
  if (m.Limit && m.Limit.Min === 0) {
    const tm = tokens(m.ModelName);
    const reales = ms.filter(x => x !== m && (!x.Limit || x.Limit.Min > 0) && contiene(tokens(x.ModelName), tm))
      .sort((a, b) => tokens(a.ModelName).size - tokens(b.ModelName).size);
    if (reales.length) m = reales[0];
  }
  return m;
}

// Every wargear key a model can carry, with the names it may appear under in the app's text.
function clavesDeModelo(comp, modelo) {
  const defs = new Map((comp.WargearDefinitions || []).map(d => [d.Key, d]));
  const claves = new Map();
  const anadir = k => {
    if (claves.has(k)) return;
    const d = defs.get(k) || {};
    const nombres = new Set();
    for (const v of [k, d.DisplayName, d.TagName, ...(d.GrantsWeapons || [])]) if (v) for (const x of variantes(v)) nombres.add(x);
    // A key granting two weapons ("auto boltstorm gauntlets and fragstorm grenade launcher") answers to each one.
    for (const parte of norm(k).split(/\s+and\s+/)) if (parte !== norm(k)) for (const x of variantes(parte)) nombres.add(x);
    const lider = /^(\d+)\s/.exec(norm(k));
    claves.set(k, { nombres, multiplo: lider ? +lider[1] : 1 });
  };
  for (const w of modelo.Wargear || []) {
    for (const k of w.InitialWargear || []) anadir(k);
    for (const o of w.Options || []) for (const c of o.Options || []) for (const k of c.Items || []) anadir(k);
  }
  return claves;
}

// The forms a wargear name can take: with or without a weapon profile (" - strike"), a leading count ("2 "),
// plurals and hyphens ("special-issue" / "special issue").
function variantes(nombre) {
  const out = new Set();
  const n = norm(nombre).replace(/^[➤►]\s*/, '');
  for (const a of [n, n.replace(/\s+-\s+.*$/, '')]) {
    for (const b of [a, sinNumero(a)]) {
      for (const c of [b, b.replace(/-/g, ' ').replace(/\s+/g, ' ')]) { out.add(c); out.add(singular(c)); }
    }
  }
  return out;
}

function claveDe(claves, nombre) {
  const vs = variantes(nombre);
  for (const k of claves.keys()) if (vs.has(norm(k))) return k;
  for (const [k, info] of claves) if ([...vs].some(v => info.nombres.has(v))) return k;
  return null;
}

// Turns "N models carrying these weapons (totals)" into War Organ's per-model wargear groups.
function gruposDeEquipo(comp, modelo, cantidad, armas, avisos, contexto) {
  const claves = clavesDeModelo(comp, modelo);
  const totales = new Map();
  for (const a of armas) {
    const k = claveDe(claves, a.nombre);
    if (!k) { avisos.push(`${contexto}: no encuentro el equipo «${a.nombre}»; se deja el equipo inicial.`); continue; }
    totales.set(k, Math.max(totales.get(k) || 0, a.cantidad));
  }
  if (!totales.size) {
    const inicial = (modelo.Wargear || []).flatMap(w => w.InitialWargear || []);
    return [{ ModelCount: cantidad, ModelName: modelo.ModelName, Wargear: [...inicial] }];
  }
  const base = [], especiales = [];
  for (const [k, total] of totales) {
    const porModelo = total / (cantidad * claves.get(k).multiplo);
    // Fixed gear may be repeated in the dataset ("2 godhammer lascannons" twice): save it exactly like that, or War Organ
    // does not recognise the model's gear and unticks its options.
    const deSerie = Math.max(0, ...(modelo.Wargear || []).map(w => (w.InitialWargear || []).filter(x => x === k).length));
    if (porModelo >= 1) for (let i = 0; i < Math.max(1, Math.round(porModelo), deSerie); i++) base.push(k);
    else especiales.push({ k, n: Math.max(1, Math.round(total / claves.get(k).multiplo)) });
  }
  // The text only gives totals, so each piece of wargear carried by fewer models than the group goes to its own
  // models; the rest keep the wargear every model has. When the totals overlap (one model with two extras),
  // the extra goes on a model already split off.
  const grupos = [];
  let resto = cantidad;
  especiales.sort((a, b) => b.n - a.n);
  for (const e of especiales) {
    if (resto >= e.n) {
      grupos.push({ ModelCount: e.n, ModelName: modelo.ModelName, Wargear: [...base, e.k] });
      resto -= e.n;
      continue;
    }
    let falta = e.n;
    for (const g of grupos) {
      if (!falta) break;
      if (g.Wargear.includes(e.k)) continue;
      const n = Math.min(falta, g.ModelCount);
      if (n < g.ModelCount) grupos.push({ ...g, ModelCount: g.ModelCount - n, Wargear: [...g.Wargear] });
      g.ModelCount = n; g.Wargear.push(e.k); falta -= n;
    }
    if (falta) avisos.push(`${contexto}: hay más «${e.k}» que miniaturas; revísalo en War Organ.`);
  }
  if (resto > 0) grupos.unshift({ ModelCount: resto, ModelName: modelo.ModelName, Wargear: base });
  return grupos;
}

function composicion(unidad, u, avisos) {
  const comp = unidad.UnitComposition || { ModelCompositions: [] };
  const contexto = u.nombre;
  const reales = (comp.ModelCompositions || []).filter(m => !m.Limit || m.Limit.Min > 0);
  const conHijos = u.lineas.filter(l => l.hijos.length);
  const todasLasClaves = new Map();
  for (const m of comp.ModelCompositions || []) for (const [k, v] of clavesDeModelo(comp, m)) todasLasClaves.set(k, v);
  // A line is a model if it has the name of one; otherwise it is wargear, unless it has wargear under it.
  const nombreDeModelo = l => (comp.ModelCompositions || []).some(m => singular(m.ModelName) === singular(l.nombre));
  const esModelo = l => nombreDeModelo(l) || (!claveDe(todasLasClaves, l.nombre) && (l.hijos.length > 0 || (reales.length > 1 && !!buscarModelo(comp, l.nombre))));
  // IRONBUILT's text also lists the enhancement among the wargear; War Organ adds its weapon by itself.
  const lineas = u.lineas.filter(l => !u.mejora || norm(l.nombre) !== norm(u.mejora));
  for (const l of lineas) l.hijos = l.hijos.filter(h => !u.mejora || norm(h.nombre) !== norm(u.mejora));
  const modelos = lineas.filter(esModelo);
  const sueltas = lineas.filter(l => !esModelo(l));
  const out = [];
  if (!modelos.length) {
    // One-model unit: every line is its wargear.
    const m = reales[0] || (comp.ModelCompositions || [])[0];
    if (!m) { avisos.push(`${contexto}: la unidad no tiene miniaturas en los datos.`); return out; }
    out.push(...gruposDeEquipo(comp, m, 1, sueltas, avisos, contexto));
    return out;
  }
  for (const l of modelos) {
    const m = buscarModelo(comp, l.nombre);
    if (!m) { avisos.push(`${contexto}: no encuentro la miniatura «${l.nombre}».`); continue; }
    out.push(...gruposDeEquipo(comp, m, l.cantidad, l.hijos, avisos, contexto));
  }
  // Wargear listed for the whole unit (a Tome-skull, a banner…): give it to the first models that can take it.
  for (const s of sueltas) {
    let puesto = false;
    for (const g of out) {
      const m = (comp.ModelCompositions || []).find(x => x.ModelName === g.ModelName);
      const k = m && claveDe(clavesDeModelo(comp, m), s.nombre);
      if (k) {
        if (g.ModelCount > 1) { out.splice(out.indexOf(g) + 1, 0, { ...g, ModelCount: g.ModelCount - 1, Wargear: [...g.Wargear] }); g.ModelCount = 1; }
        g.Wargear.push(k); puesto = true; break;
      }
    }
    if (!puesto) avisos.push(`${contexto}: no sé a qué miniatura dar «${s.nombre}»; se ha omitido.`);
  }
  if (!out.length && conHijos.length === 0) avisos.push(`${contexto}: sin miniaturas reconocidas.`);
  return out;
}

function buscarMejora(destacamentos, nombre) {
  const n = norm(nombre);
  for (const d of destacamentos) for (const e of d.Enhancements || []) if (norm(e.Name) === n) return e.Name;
  return null;
}

export function importar(texto, datos, { id, ahora } = {}) {
  const avisos = [];
  const leido = leerTexto(texto);
  if (!leido.unidades.length) throw new Error('No encuentro ninguna unidad en el texto. Copia la lista entera desde la app de Warhammer 40,000.');
  const faccion = buscarFaccion(datos, leido.cabecera, avisos);
  if (!faccion) throw new Error(avisos.join(' '));
  const rosters = rostersDeFaccion(datos, faccion);
  const { destacamentos, linea } = buscarDestacamentos(rosters, leido.cabecera);
  if (!destacamentos.length) avisos.push('No reconozco el destacamento; elígelo en War Organ.');

  let maxPuntos = 2000;
  const tamano = leido.cabecera.find(l => RE_TAMANO.test(l));
  if (tamano) {
    const m = /\((\d[\d.,]*)\s*points?\)/i.exec(tamano);
    const def = datos.tamanos.find(t => norm(tamano).startsWith(norm(t.Name)));
    maxPuntos = m ? numero(m[1]) : def ? def.PointsTotal : maxPuntos;
  }
  // The line between the detachments and the battle size is the force disposition (Take and Hold…).
  const iDet = linea === null ? -1 : leido.cabecera.indexOf(linea);
  const disposicion = iDet < 0 ? null : leido.cabecera.find((l, i) => i > iDet && l !== tamano) || null;

  const units = [];
  let legends = false;
  const bloques = new Map();
  leido.unidades.forEach((u, i) => {
    const hallada = buscarUnidad(rosters, u.nombre);
    if (!hallada) { avisos.push(`No encuentro la unidad «${u.nombre}» en esta facción; se ha omitido.`); return; }
    if (hallada.legends) legends = true;
    const ref = {
      InstanceId: units.length + 1,
      AttachedToInstanceId: 0,
      Id: hallada.unidad.Id,
      EnhancementId: null,
      Upgrades: [],
      UnitCompositionRef: composicion(hallada.unidad, u, avisos),
      Notes: { CustomName: '', Text: '' },
      IsWarlord: u.jefe,
      AttachedUnitName: null,
      AttachedUnitNameType: 0,
    };
    if (u.mejora) {
      ref.EnhancementId = buscarMejora(destacamentos, u.mejora);
      if (!ref.EnhancementId) avisos.push(`${u.nombre}: no encuentro la mejora «${u.mejora}»; añádela en War Organ.`);
    }
    units.push(ref);
    if (u.bloque && u.adjunta) {
      const b = bloques.get(u.bloque) || { guardia: null, lideres: [] };
      if (u.adjunta === 'guardia') b.guardia = ref; else b.lideres.push(ref);
      bloques.set(u.bloque, b);
    }
  });
  for (const b of bloques.values()) if (b.guardia) for (const l of b.lideres) l.AttachedToInstanceId = b.guardia.InstanceId;

  const fecha = (ahora || new Date()).toISOString().replace('Z', '0000Z');
  const lista = {
    Id: id,
    Name: leido.nombre || 'Lista importada',
    MaxPoints: maxPuntos,
    Faction: faccion.Name,
    Disposition: disposicion,
    Units: units,
    IsLegendsEnabled: legends,
    LastModified: fecha,
    FactionColors: 0,
    CreatedWithDataSetId: DATASET_ID,
    Detachments: destacamentos.map(d => d.Name),
    CustomFactionColors: { Setup: 0, Text: '', Primary: '', Secondary: '', Highlight: '', SectionBorder: '' },
    Detachment: null,
  };
  return { lista, avisos, leido };
}
