/*
 * IRONBUILT -> WarOrgan dataset converter (core).
 * Pure functions: works in the browser and in Node (globalThis.IronbuiltToWarOrgan).
 * Data comes from the IRONBUILT community datasets; faction look, colours, categories,
 * allies and file layout come from the old WarOrgan FactionInfoData.json ("style").
 *
 * Code under the MIT License. The validation rules are ported from WarOrgan.Data.BuildDataset
 * (https://github.com/PendulumPower/WarOrgan.Data.40k11e), used under this licence:
 *
 * MIT License - Copyright (c) 2026 zenchovey
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
 * and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all copies or substantial
 * portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
 * LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 * IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
 * WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * The game data this code converts is NOT covered by the MIT License. See NOTICE.md.
 */
(function (root) {
  'use strict';

  const DATASET_ID = '40k 11e Community';

  // Groups of the unit list, in order. WarOrgan puts units without any of these under "Other".
  // Keywords are case-sensitive and each one must exist in some unit.
  const CATEGORIES = [
    ['Epic Hero', 'Epic Heroes'], ['Character', 'Characters'], ['Battleline', 'Battleline'],
    ['Dedicated Transport', 'Dedicated Transports'], ['Infantry', 'Infantry'], ['Mounted', 'Mounted'],
    ['Beast', 'Beasts'], ['Swarm', 'Swarms'], ['Monster', 'Monsters'], ['Vehicle', 'Vehicles'],
    ['Fortification', 'Fortifications'],
  ];
  const CATEGORY_ALIASES = { beasts: 'Beast', swarms: 'Swarm', fortifications: 'Fortification' };
  // Same spelling everywhere for the keywords used as categories.
  const categoryKeyword = k => CATEGORY_ALIASES[lower(k)] || (CATEGORIES.find(([c]) => lower(c) === lower(k)) || [k])[0];

  // Extra costs printed in the official Munitorum Field Manual (v1.7) that the IRONBUILT data does not carry.
  // Only used while IRONBUILT has no cost of its own for that item.
  // item + cost: "per <item>" cost. model: models that carry the item, when IRONBUILT does not list it as gear.
  // extraModel + cost: models added on top of the unit size, at that cost each.
  // carries: weapon of that model that comes with the item. List texts name the weapon but not the item.
  const OFFICIAL_COSTS = [
    { unit: 'VICTRIX HONOUR GUARD', item: 'Banner of Macragge', cost: 15, model: /ancient/i, carries: 'Master-crafted Bolt Carbine' },
    { unit: 'THUNDERWOLF CAVALRY', item: 'Storm Shield', cost: 10 },
    { unit: 'WOLF GUARD TERMINATORS', item: 'Storm Shield', cost: 10 },
    { unit: 'DEATHWING TERMINATOR SQUAD', item: 'Chainfist', cost: 5 },
    { unit: 'IRONSTRIDER BALLISTARII', item: 'Twin cognis lascannon', cost: 5 },
    { unit: 'FIELD ORDNANCE BATTERY', item: 'Bombast field gun', cost: 10 },
    { unit: 'KRIEG HEAVY WEAPONS SQUAD', item: 'Krieg heavy flamer', cost: 5 },
    { unit: 'PURGATION SQUAD', item: 'Psycannon', cost: 5 },
    { unit: 'PATHFINDER TEAM', item: 'Ion rifle', cost: 5 },
    { unit: 'WOLF GUARD HEADTAKERS', extraModel: /hunting wol/i, cost: 10 },
  ];
  // ---------- small helpers ----------
  const lower = s => String(s ?? '').trim().toLowerCase();
  const upper = s => String(s ?? '').trim().toUpperCase();
  const uniq = arr => [...new Set(arr)];
  const clone = x => JSON.parse(JSON.stringify(x));
  const ciIncludes = (arr, v) => (arr || []).some(x => lower(x) === lower(v));
  const normName = s => lower(s).replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');
  const squash = s => lower(s).replace(/[^a-z0-9]/g, '');
  // how War Organ compares the names of an imported list text
  const textKey = s => lower(s).replace(/[^a-z0-9]+/g, ' ').trim();

  // ---------- names of the previous War Organ data ----------
  // Saved lists only store unit, model and gear names. Reusing the old spelling keeps those lists working.
  const tokens = s => normName(s).replace(/\bw\//g, ' with ').replace(/&/g, ' and ').replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/).filter(Boolean).map(w => w.replace(/'s$/, '').replace(/'/g, '').replace(/lves$/, 'lf').replace(/(.{2,}[^s])s$/, '$1'));
  const tokenKey = s => tokens(s).join(' ');
  function oldNames(style) {
    const units = style.Units || {};
    const exact = new Map(), loose = new Map();
    for (const name of Object.keys(units)) {
      exact.set(normName(name), name);
      const k = tokenKey(name);
      loose.set(k, loose.has(k) ? null : name);
    }
    const find = name => exact.get(normName(name)) || loose.get(tokenKey(name)) || null;
    return { id: name => find(name) || upper(name), unit: name => units[find(name)] || [] }; // list of variants, each [[model, [initial gear], { option: max }]]
  }
  // new model names -> old ones: same words first, then the closest name that contains (or is contained in) the new one
  function matchModels(names, old) {
    const pairs = [];
    const variant = s => /\sw\/|\swith\s|\(/i.test(s);
    names.forEach((n, i) => old.forEach((o, j) => {
      const a = tokens(n), b = tokens(o);
      if (normName(n) === normName(o)) pairs.push([0, i, j]);
      else if (a.join(' ') === b.join(' ')) pairs.push([0.5, i, j]);
      else if (names.length > 1 && variant(n) !== variant(o)) return;
      else if (a.length && b.length && (a.every(x => b.includes(x)) || b.every(x => a.includes(x)))) pairs.push([Math.abs(a.length - b.length) || 0.7, i, j]);
    }));
    pairs.sort((x, y) => x[0] - y[0]);
    const out = new Map(), used = new Set();
    let gap = 0;
    for (const [d, i, j] of pairs) if (!out.has(i) && !used.has(j)) { out.set(i, old[j]); used.add(j); gap += d > 0.5 ? d : 0; }
    return { out, gap };
  }
  // the same unit could have different model names in each old faction file: take the set that fits best
  const bestVariant = (names, sets) => sets.map(s => ({ set: s, ...matchModels(names, s.map(m => m[0])) })).reduce((a, b) => (b.out.size > a.out.size || (b.out.size === a.out.size && b.gap < a.gap) ? b : a), { set: [], out: new Map(), gap: 0 });
  // plain melee attacks were all called "close combat weapon"
  const BASIC_MELEE = /^(?!.*(power|lightning|thunder)).*(fists|kni(fe|ves)|hull|impact|feet|tracks|wheels|armature|relics of battle|close combat|combat weapons?)/i;

  function clean(text) {
    if (text == null) return '';
    return String(text)
      .replace(/\*\*\^\^(.+?)\^\^\*\*/g, (_, k) => k.toUpperCase())
      .replace(/\^\^\*\*(.+?)\*\*\^\^/g, (_, k) => k.toUpperCase())
      .replace(/\^\^(.+?)\^\^/g, (_, k) => k.toUpperCase())
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\r\n/g, '\n')
      .trim();
  }

  // ---------- names and keywords used inside rule texts ----------
  const plain = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2010-\u2015]/g, '-');
  const looseKey = s => tokens(plain(s)).join('');
  function oneTypo(a, b) { // up to two letters added, lost, changed or swapped
    if (Math.abs(a.length - b.length) > 2) return false;
    let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (prev2 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
      }
      prev2 = prev; prev = row;
    }
    return prev[b.length] <= 2;
  }
  // "ADEPTUS ASTARTES INFANTRY" -> [Adeptus Astartes, Infantry]; null when a word is left over
  function splitKeywords(phrase, find) {
    const words = String(phrase).trim().split(/\s+/).filter(Boolean), out = [];
    for (let i = 0; i < words.length;) {
      let n = words.length - i, hit = null;
      for (; n > 0 && !hit; n--) hit = find(words.slice(i, i + n).join(' '));
      if (!hit) return null;
      out.push(hit); i += n + 1;
    }
    return out.length ? out : null;
  }
  function unitIndex(ibUnits, names) {
    const byName = new Map(), keywords = new Map(), list = [];
    for (const u of ibUnits) {
      const id = names.id(String(u.name).trim());
      for (const k of [looseKey(u.name), looseKey(id)]) if (!byName.has(k)) byName.set(k, id);
      const kws = new Set((u.keywords || []).map(k => looseKey(String(k).replace(/^faction:\s*/i, ''))));
      kws.forEach(k => keywords.set(k, k));
      list.push({ id, kws });
    }
    const exact = name => byName.get(looseKey(name)) || null;
    // a unit, a unit with a typo, or every unit with those keywords ("IMPERIUM BATTLELINE INFANTRY")
    const resolve = name => {
      const hit = exact(name);
      if (hit) return [hit];
      const key = looseKey(name);
      const near = key.length >= 10 ? uniq([...byName].filter(([k]) => k[0] === key[0] && oneTypo(k, key)).map(([, id]) => id)) : [];
      if (near.length === 1) return near;
      const kws = splitKeywords(name, x => keywords.get(looseKey(x)));
      return kws ? uniq(list.filter(u => kws.every(k => u.kws.has(k))).map(u => u.id)) : [];
    };
    return { exact, resolve };
  }
  // Units a leader can join. The texts come as bullets, dashes, everything in one line or separated by commas.
  function leaderTargets(desc, units) {
    const names = [], rest = [], unknown = [];
    const add = item => {
      let name = item.replace(/[*^]/g, '').trim().replace(/[.,'’]+$/, '').trim();
      if (!name) return true;
      const inner = name.match(/^(.+?)\s*\(including (.+)\)$/i);
      if (inner) { [inner[1], ...inner[2].split(/\s*,\s*|\s+and\s+/i)].forEach(add); return true; }
      const hit = units.resolve(name);
      if (hit.length) { names.push(...hit); return true; }
      // "Legionaries You can attach this model to..."
      const words = name.split(/\s+/);
      for (let n = words.length - 1; n > 0; n--) {
        const id = units.exact(words.slice(0, n).join(' '));
        if (id && /^(You|This|If|Your)\b|\b(your army|cannot)\b/.test(words.slice(n).join(' '))) { names.push(id); rest.push(words.slice(n).join(' ')); return true; }
      }
      return false;
    };
    const intro = /^.*?\b(can|must) be attached to the following units?\s*:?/im.exec(desc);
    if (intro) {
      if (/must/i.test(intro[1])) rest.push(intro[0].trim());
      let inList = true;
      for (const raw of desc.slice(intro.index + intro[0].length).replace(/[■•▪]/g, '\n$&').split('\n')) {
        const line = raw.trim();
        if (!line || /^[.,;]$/.test(line)) continue;
        const bullet = line.match(/^(?:[■•▪]\s*|[-–]\s+)(.*)$/);
        if (bullet) { if (!add(bullet[1])) unknown.push(bullet[1].trim()); inList = false; continue; }
        if (inList) {
          inList = false;
          const parts = line.split(/\s*[,;]\s*/).filter(p => p.replace(/[.*^\s]/g, ''));
          if (parts.every(p => p.split(/\s+/).length <= 8)) { for (const p of parts) if (!add(p)) unknown.push(p); continue; }
        }
        rest.push(line.replace(/^\*+|\*+$/g, '').trim());
      }
    } else {
      const join = desc.match(/\bcan join one (.+?) units? from your army/i);
      if (join) for (const p of join[1].split(/\s*,\s*|\s+or\s+/i)) if (!add(p)) unknown.push(p);
      rest.push(desc);
    }
    return { names: uniq(names), rest: rest.filter(Boolean).join('\n').trim(), unknown };
  }

  // ---------- faction plan (old WarOrgan layout) ----------
  // ib: IRONBUILT faction key. sm: Space Marines chapter id ("Codex" = generic).
  const SM_BIG = ['Black Templars', 'Blood Angels', 'Dark Angels', 'Space Wolves', 'Deathwatch'];
  const SM_SMALL = ['Ultramarines', 'Imperial Fists', 'Iron Hands', 'Raven Guard', 'Salamanders', 'White Scars'];
  const FACTION_KEYWORD_ALIASES = { "t'au empire": 'Tau Empire', 't’au empire': 'Tau Empire' };

  function buildPlan(opts) {
    const sm = opts.useCodex ? 'Adeptus Astartes (Codex)' : 'Adeptus Astartes';
    const cu = opts.useCodex ? 'Adeptus Custodes (Codex)' : 'Adeptus Custodes';
    const simple = [
      ['Adepta Sororitas'], ['Adeptus Custodes', cu], ['Adeptus Mechanicus'], ['Aeldari'], ['Astra Militarum'],
      ['Chaos Daemons'], ['Chaos Knights'], ['Chaos Space Marines'], ['Death Guard'], ['Drukhari'],
      ["Emperor's Children"], ['Genestealer Cults'], ['Grey Knights'], ['Imperial Agents', 'Agents of the Imperium'],
      ['Imperial Knights'], ['Leagues of Votann'], ['Necrons'], ['Orks'], ['Tau Empire', "T'au Empire"],
      ['Thousand Sons'], ['Tyranids'], ['World Eaters'],
    ].map(([name, ib]) => ({ name, ib: ib || name, kind: 'simple' }));
    const marines = [
      { name: 'Space Marines', ib: sm, kind: 'sm', chapter: 'Codex' },
      ...SM_BIG.map(c => ({ name: c, ib: sm, kind: 'sm', chapter: c, big: true })),
      ...SM_SMALL.map(c => ({ name: c, ib: sm, kind: 'sm', chapter: c, big: false })),
    ];
    return [...simple, ...marines, { name: 'Adeptus Titanicus', kind: 'titans' }];
  }

  // ---------- logging ----------
  function makeLog() {
    const entries = [];
    return {
      entries,
      info: m => entries.push({ level: 'info', m }),
      warn: m => entries.push({ level: 'warn', m }),
      error: m => entries.push({ level: 'error', m }),
      count: l => entries.filter(e => e.level === l).length,
    };
  }

  // ---------- base sizes ----------
  function parseBase(text) {
    if (!text) return undefined;
    const t = String(text).trim();
    if (/hull/i.test(t)) return { Type: 2 };
    if (/large flying/i.test(t)) return { Type: 4 };
    if (/small flying|flying/i.test(t)) return { Type: 3 };
    const oval = t.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i);
    if (oval) return { Size: `${oval[1]}x${oval[2]}`, Type: 1 };
    const round = t.match(/(\d+(?:\.\d+)?)\s*mm/i);
    if (round) return { Size: round[1], Type: 0 };
    return { Type: 5, Description: t };
  }
  function baseFor(unit, modelName) {
    const detail = unit.baseSizeDetail || unit.legendsBaseSize;
    if (detail && typeof detail === 'string') {
      for (const part of detail.split('·')) {
        const m = part.match(/^\s*(.+?):\s*(.+)$/);
        if (m && normName(modelName).includes(normName(m[1]))) return parseBase(m[2]);
      }
      const first = detail.split('·')[0];
      if (!/:/.test(first)) return parseBase(first);
    }
    return parseBase(unit.baseSize || (typeof unit.legendsBaseSize === 'string' ? unit.legendsBaseSize : null));
  }

  // ---------- unit conversion ----------
  function convertUnit(u, ctx) {
    const { log, casing } = ctx;
    const unitName = String(u.name).trim();
    const id = ctx.names.id(unitName);
    const old = ctx.names.unit(unitName);
    const warnings = [];

    // keywords / faction keywords
    const kwRaw = (u.keywords || []).map(k => String(k).trim()).filter(Boolean);
    let factionKws = kwRaw.filter(k => /^faction:/i.test(k)).map(k => k.replace(/^faction:\s*/i, '').trim())
      .map(k => FACTION_KEYWORD_ALIASES[lower(k)] || k);
    let keywords = kwRaw.filter(k => !/^faction:/i.test(k));
    if (ctx.chapterKeyword) {
      factionKws = uniq([...factionKws, ctx.chapterKeyword]);
      keywords = keywords.filter(k => lower(k) !== lower(ctx.chapterKeyword));
    }
    keywords = uniq(keywords.map(categoryKeyword));
    factionKws = uniq(factionKws);

    // abilities
    const unitAbilities = [];
    const infos = [];
    let special = null;
    let flags = 0;
    let leaderListAbility = null;
    const invulByModel = {}; // model name fragment -> value
    let unitInvul = null;
    // Some saves belong to one model, or to a piece of gear that the model may not carry: those never go to the whole unit.
    const modelInvul = new Map(); // tokenKey(model name) -> value
    const gearInvul = []; // { gear, value }
    const givesInvul = /\binvulnerable save|\bInSv\b/i;
    const optionalInvul = m => (m.groups || []).some(g => (g.options || []).some(o => givesInvul.test(typeof o.ability === 'string' ? o.ability : JSON.stringify(o.ability || ''))));
    const leafModels = (function flat(ms) { return (ms || []).flatMap(m => (m.isGroup ? flat(m.models) : [m])); })(u.models);
    for (const c of u.coreRules || []) {
      if (!/^invulnerable save/i.test(c.name || '')) continue;
      const v = (String(c.value || '').match(/\d\+/) || [])[0];
      if (!v) continue;
      if (c.fromOption) { gearInvul.push({ gear: String(c.fromOption).trim(), value: v }); continue; }
      if (!c.model) { unitInvul = v; continue; }
      const own = leafModels.filter(m => tokenKey(m.name) === tokenKey(c.model));
      // A model that is always there and protects its whole unit (Serpent's Scale Platform).
      const sharesIt = (u.abilities || []).some(a => /models in (?:the bearer.s|this(?: model.s)?) unit have an? \d\+ invulnerable save/i.test(clean(a.desc)) && clean(a.desc).includes(v));
      if (sharesIt && own.some(m => m.min >= 1) && !own.some(optionalInvul)) { unitInvul = v; continue; }
      if (!own.length || own.some(optionalInvul)) gearInvul.push({ gear: String(c.model).trim(), value: v });
      else modelInvul.set(tokenKey(c.model), v);
    }
    for (const a of u.abilities || []) {
      const name = String(a.name || '').trim();
      const desc = clean(a.desc);
      if (!name) continue;
      if (/^invulnerable save/i.test(name)) {
        const v = (desc.match(/\d\+/) || name.match(/\d\+/) || [])[0];
        const who = (name.match(/\(([^)]+)\)/) || name.match(/:\s*(.+)$/) || [])[1];
        if (v && who && !/^\d\+$/.test(who)) invulByModel[normName(who)] = v;
        else if (v && !unitInvul) unitInvul = v;
        if (desc.replace(/\d\+\*?/, '').trim().length > 12) unitAbilities.push({ Title: name, Text: desc });
        continue;
      }
      if (/^leader$/i.test(name) || /^support$/i.test(name)) { leaderListAbility = { name, desc }; continue; }
      if (/^supreme commander/i.test(name)) { infos.push({ Title: 'SUPREME COMMANDER', Text: desc }); flags |= 2; continue; }
      if (/must be your warlord/i.test(desc)) flags |= 2;
      if (/cannot be (?:selected as )?your warlord/i.test(desc)) flags |= 1;
      unitAbilities.push({ Title: name, Text: desc });
    }
    const subByType = {};
    for (const s of u.subAbilities || []) {
      const type = String(s.type || '').trim();
      const entry = { Title: String(s.name || type || 'Ability').trim(), Text: clean(s.desc) };
      if (/^transport$/i.test(type)) infos.push({ Title: 'TRANSPORT', Text: entry.Text || entry.Title });
      else if (/^wargear$/i.test(type) || !type) unitAbilities.push(entry);
      else (subByType[type] ||= []).push(entry);
    }
    const types = Object.keys(subByType);
    if (types.length) {
      special = { Name: upper(types[0]), Sections: subByType[types[0]] };
      for (const t of types.slice(1)) unitAbilities.push(...subByType[t]);
    }

    // core abilities
    const isSupport = (u.coreRules || []).some(c => /^support$/i.test(c.name)) && !(u.coreRules || []).some(c => /^leader$/i.test(c.name));
    const coreAbilities = [];
    const gearCore = []; // { gear, ability }: only with a piece of optional gear, so never a fixed ability of the unit
    for (const c of u.coreRules || []) {
      const name = String(c.name || '').trim();
      if (!name || /^invulnerable save/i.test(name)) continue;
      if (ctx.armyRuleNames.has(lower(name))) continue;
      const value = c.value == null ? '' : String(c.value).trim();
      const ability = value ? `${name} ${value}` : name;
      if (c.fromOption) gearCore.push({ gear: String(c.fromOption).trim(), ability });
      else coreAbilities.push(ability);
    }
    if (leaderListAbility && !coreAbilities.some(c => /^(leader|support)$/i.test(c))) coreAbilities.push(isSupport ? 'Support' : 'Leader');

    // leader info
    let leaderInfo;
    if (leaderListAbility) {
      const { names, rest, unknown } = leaderTargets(leaderListAbility.desc, ctx.units);
      if (unknown.length) ctx.unknownLeads.push(`${ctx.rosterName}.${id}: ${unknown.join(', ')}`);
      leaderInfo = { UnitNames: names };
      if (isSupport) leaderInfo.LeaderType = 'Support';
      if (rest) leaderInfo.Description = rest;
      const refs = unitAbilities.filter(a => /while this model is leading|while this unit is leading|while leading a unit/i.test(a.Text)).map(a => ({ AbilityId: a.Title }));
      if (refs.length) leaderInfo.Abilities = refs;
    }

    // weapons registry
    const reg = { ranged: [], melee: [], byKey: new Map(), labels: new Map(), defs: new Map(), abilityTitles: new Set(unitAbilities.map(a => a.Title)) };
    const unitWords = new Set(tokens(unitName).concat('astarte'));
    const gearKey = s => {
      const all = tokens(String(s).replace(/^\s*\d+\s+/, ''));
      const own = all.filter(w => !unitWords.has(w));
      return (own.length ? own : all).join(' ');
    };
    const ids = new Map(), claimed = new Map(); // gear name -> id, and the other way round
    const claim = (name, hit) => { const k = lower(name); ids.set(k, hit.trim()); if (!claimed.has(lower(hit))) claimed.set(lower(hit), k); };
    const isFree = (hit, name) => !claimed.has(lower(hit)) || claimed.get(lower(hit)) === lower(name);
    const similar = (name, list) => {
      const exact = list.find(g => normName(g) === normName(name));
      if (exact) return exact;
      const c = list.filter(g => gearKey(g) === gearKey(name));
      return c.length === 1 ? c[0] : null;
    };
    let oldGear = [];
    function idFor(base) {
      const k = lower(base);
      if (ids.has(k)) return ids.get(k);
      let hit = similar(base, oldGear);
      if (!hit || !isFree(hit, base)) hit = casing[k] || k;
      claim(base, hit);
      return ids.get(k);
    }
    // War Organ drops a saved model when it carries gear with an unknown id, so gear that was only renamed keeps its id.
    const leavesOf = ms => (ms || []).flatMap(m => (m.isGroup ? leavesOf(m.models) : [m]));
    const oldVariant = bestVariant(leavesOf(u.models).map(m => m.name), old).set;
    (function matchGear() {
      oldGear = uniq(oldVariant.flatMap(m => m[1].concat(Object.keys(m[2]))));
      const baseNames = ws => weaponGroups(ws).map(g => g.base);
      const leaves = leavesOf(u.models).map(m => ({
        m,
        init: uniq((Array.isArray(m.default) ? baseNames(m.default) : []).concat((m.groups || []).flatMap(g => { const o = initialOption(g); return o ? baseNames(o.weapons) : []; }))),
        rest: (m.groups || []).flatMap(g => (g.options || []).flatMap(o => baseNames(o.weapons))),
      }));
      const everything = uniq(leaves.flatMap(l => l.init.concat(l.rest)));
      const closest = name => {
        const a = tokens(name);
        return oldVariant.map(o => { const b = tokens(o[0]); const common = a.filter(x => b.includes(x)).length; return { o, s: common * 2 - Math.max(a.length, b.length) }; }).sort((x, y) => y.s - x.s)[0];
      };
      const jobs = leaves.map(l => ({ ...l, old: (closest(l.m.name) || {}).o })).filter(l => l.old);
      for (const j of jobs) for (const n of j.init) { const hit = !ids.has(lower(n)) && similar(n, j.old[1]); if (hit && isFree(hit, n)) claim(n, hit); }
      const pending = j => ({
        now: j.init.filter(n => !ids.has(lower(n))),
        before: j.old[1].filter(g => !claimed.has(lower(g)) && !everything.some(n => normName(n) === normName(g))),
      });
      for (const j of jobs) {
        const { now, before } = pending(j);
        const ccw = before.find(g => /^close[- ]combat weapons?$/i.test(g)), basic = now.filter(n => BASIC_MELEE.test(n));
        if (ccw && basic.length === 1) claim(basic[0], ccw);
      }
      // renamed with extra words: "combat knife" -> "monomolecular combat knife"
      for (const j of jobs) for (const g of pending(j).before) {
        const words = tokens(g), longer = pending(j).now.filter(n => !similar(n, oldGear) && words.length > 1 && words.every(w => tokens(n).includes(w)));
        if (longer.length === 1) claim(longer[0], g);
      }
      for (const j of jobs) {
        const { now, before } = pending(j);
        const left = now.filter(n => !similar(n, oldGear));
        if (left.length === 1 && before.length === 1 && BASIC_MELEE.test(left[0]) === BASIC_MELEE.test(before[0])) claim(left[0], before[0]);
      }
    })();
    function registerWeaponGroup(baseName, profiles) {
      const sig = JSON.stringify(profiles.map(p => [p.name, p.Range, p.A, p.BS, p.WS, p.S, p.AP, p.D, p.Keywords]));
      const baseId = idFor(baseName);
      let n = 1, wid = baseId;
      while (reg.byKey.has(lower(wid)) && reg.byKey.get(lower(wid)) !== sig) { n++; wid = `${baseId} (${n})`; }
      if (!reg.byKey.has(lower(wid))) {
        reg.byKey.set(lower(wid), sig);
        reg.labels.set(wid, String(baseName).trim());
        for (const p of profiles) {
          const melee = /melee/i.test(p.type || '') || /^melee$/i.test(String(p.Range || '').trim());
          const kw = String(p.Keywords ?? '').trim();
          const w = {
            Id: wid,
            DisplayName: String(p.name).trim(),
            Flags: 'None',
            Stats: [
              { Id: 'Range', Value: String(p.Range ?? (melee ? 'Melee' : '-')).trim() || '-' },
              { Id: 'A', Value: String(p.A ?? '-').trim() || '-' },
              melee ? { Id: 'WS', Value: String(p.WS ?? p.BS ?? '-').trim() || '-' } : { Id: 'BS', Value: String(p.BS ?? p.WS ?? '-').trim() || '-' },
              { Id: 'S', Value: String(p.S ?? '-').trim() || '-' },
              { Id: 'AP', Value: String(p.AP ?? '-').trim() || '-' },
              { Id: 'D', Value: String(p.D ?? '-').trim() || '-' },
            ],
          };
          if (kw && kw !== '-') w.Keywords = upper(kw);
          (melee ? reg.melee : reg.ranged).push(w);
        }
      }
      return wid;
    }
    function weaponGroups(weapons) {
      const list = (weapons || []).filter(w => w && w.name);
      const baseOf = w => String(w.name).replace(/^➤\s*/, '').replace(/\s+[-–]\s+[^-–]+$/, '').trim();
      const counts = {};
      list.forEach(w => { const b = lower(baseOf(w)); counts[b] = (counts[b] || 0) + 1; });
      const groups = new Map();
      for (const w of list) {
        const multi = /^➤/.test(w.name) || counts[lower(baseOf(w))] > 1;
        const key = multi ? baseOf(w) : String(w.name).trim();
        if (!groups.has(lower(key))) groups.set(lower(key), { base: key, profiles: [] });
        groups.get(lower(key)).profiles.push(w);
      }
      return [...groups.values()];
    }
    const weaponItems = weapons => weaponGroups(weapons).map(g => registerWeaponGroup(g.base, g.profiles));
    function wargearKey(name, cost, abilityText) {
      let title = String(name).trim();
      let text = abilityText ? clean(abilityText) : '';
      const m = text.match(/^([^:]{2,60}):\s*([\s\S]+)$/);
      if (m) { title = m[1].trim(); text = m[2].trim(); }
      const key = idFor(title);
      if (!reg.defs.has(key)) {
        const def = { Key: key, DisplayName: title };
        if (text) {
          if (!reg.abilityTitles.has(title)) { unitAbilities.push({ Title: title, Text: text }); reg.abilityTitles.add(title); }
          def.GrantsAbilities = [title];
          def.TagName = title;
        }
        reg.defs.set(key, def);
      }
      if (cost) reg.defs.get(key).Cost = cost;
      return key;
    }
    function rawOptionItems(o) {
      const items = weaponItems(o.weapons);
      if (o.ability) items.push(wargearKey(o.name, 0, o.ability));
      else if (!items.length) items.push(wargearKey(o.name, 0, null));
      return uniq(items);
    }
    const costKeys = new Map(); // paid option -> { key, bundle }
    function optionItems(o) {
      const plan = costKeys.get(o);
      return plan && plan.bundle ? [plan.key] : rawOptionItems(o);
    }
    // gear fixed to a model: weapons plus items without a weapon profile (shields, banners...)
    const defaultItems = m => uniq([
      ...(Array.isArray(m.default) ? weaponItems(m.default) : []),
      ...(m.wargearAbilities || []).filter(a => a && a.name).map(a => wargearKey(a.name, 0, a.desc ? `${a.name}: ${a.desc}` : null)),
    ]);
    const setCost = (key, cost) => {
      if (!reg.defs.has(key)) reg.defs.set(key, { Key: key });
      reg.defs.get(key).Cost = cost;
    };
    function initialOption(g) {
      const opts = g.options || [];
      let o = opts.find(x => x.id === g.default);
      if (!o) {
        const rep = String(g.name || '').match(/^replace\s+(.+)$/i);
        if (rep) o = opts.find(x => normName(x.name) === normName(rep[1]));
      }
      if (!o && g.default !== 'none' && (g.min || 0) >= 1 && !g.toggle) o = opts[0];
      return o || null;
    }
    const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
    function groupOptions(g, modelMax) {
      const init = initialOption(g);
      const initItems = init ? optionItems(init) : [];
      const choices = [];
      for (const o of g.options || []) {
        if (init && o === init) continue;
        const items = optionItems(o);
        if (!items.length || (init && sameSet(items, initItems))) continue;
        if (!choices.some(c => sameSet(c.Items, items))) choices.push({ Items: items });
      }
      const unitMaxes = (g.options || []).map(o => o.unitMax).filter(x => x != null);
      let max;
      if (unitMaxes.length && unitMaxes.length === (g.options || []).length) max = Math.max(...unitMaxes);
      else if (!init && modelMax <= 1) max = Math.max(1, g.max || 1);
      const opt = choices.length ? { Options: choices } : null;
      if (opt) {
        if (init) opt.Replaces = initItems;
        if (max != null && max > 0) opt.Max = max;
      }
      return { initItems, option: opt };
    }

    // Extra costs. WarOrgan charges per item, IRONBUILT per option: the cost goes to an item that only
    // appears in options of that cost. When there is none, the whole option becomes one item.
    const official = OFFICIAL_COSTS.filter(c => c.unit === id);
    const isOfficial = key => official.some(c => c.item && lower(idFor(c.item)) === lower(key));
    const everyOption = [];
    (function planCosts() {
      const leaves = [];
      const collect = ms => { for (const m of ms || []) m.isGroup ? collect(m.models) : leaves.push(m); };
      collect(u.models);
      if (!leaves.some(m => (m.groups || []).some(g => (g.options || []).some(o => o.pts > 0)))) return;
      const free = new Set();
      for (const m of leaves) {
        defaultItems(m).forEach(i => free.add(i));
        for (const g of m.groups || []) {
          const init = initialOption(g);
          for (const o of (g.options || []).slice().sort((a, b) => (b === init) - (a === init))) {
            const items = rawOptionItems(o);
            everyOption.push({ o, items, cost: o.pts > 0 ? o.pts : 0 });
            if (!(o.pts > 0)) items.forEach(i => free.add(i));
          }
        }
      }
      const paid = everyOption.filter(p => p.cost);
      const usable = (k, cost) => (!free.has(k) || isOfficial(k)) && paid.every(p => !p.items.includes(k) || (p.cost === cost && !costKeys.has(p.o)));
      for (;;) {
        let best = null;
        for (const p of paid) if (!costKeys.has(p.o)) for (const k of p.items) if (usable(k, p.cost)) {
          const score = paid.filter(q => q.items.includes(k)).length + (isOfficial(k) ? 1000 : 0);
          if (!best || score > best.score) best = { k, cost: p.cost, score };
        }
        if (!best) break;
        for (const p of paid) if (p.items.includes(best.k)) costKeys.set(p.o, { key: best.k });
        setCost(best.k, best.cost);
      }
      for (const p of paid) if (!costKeys.has(p.o)) {
        const title = String(p.o.name).trim();
        let key = idFor(title), n = 1;
        const taken = k => reg.byKey.has(lower(k)) || (reg.defs.has(k) && reg.defs.get(k).Cost !== p.cost);
        while (taken(key)) key = `${idFor(title)} [${++n}]`;
        const weapons = p.items.filter(i => reg.byKey.has(lower(i)));
        const abilities = uniq(p.items.flatMap(i => (reg.defs.get(i) && reg.defs.get(i).GrantsAbilities) || []));
        const def = { Key: key, DisplayName: title, Cost: p.cost };
        if (weapons.length) def.GrantsWeapons = weapons;
        if (abilities.length) { def.GrantsAbilities = abilities; def.TagName = abilities[0]; }
        reg.defs.set(key, def);
        costKeys.set(p.o, { key, bundle: true });
      }
    })();
    function applyOfficialCosts() {
      const isLegends = / Legends$/.test(ctx.rosterName);
      for (const c of official) {
        if (c.extraModel) {
          const extra = compositions.filter(x => c.extraModel.test(x.ModelName));
          extra.forEach(x => { x.UpgradeCost = c.cost; });
          if (!extra.length && !isLegends) warnings.push(`coste oficial sin aplicar (${c.extraModel})`);
          continue;
        }
        const used = compositions.flatMap(x => x.Wargear.flatMap(w => w.InitialWargear.concat(w.Options.flatMap(o => o.Options.flatMap(i => i.Items)))));
        let key = used.find(k => lower(k) === lower(idFor(c.item)));
        if (!key && c.model) {
          const bearers = compositions.filter(x => c.model.test(x.ModelName));
          if (bearers.length) {
            key = wargearKey(c.item, 0, null);
            const title = [...reg.abilityTitles].find(t => lower(t) === lower(c.item));
            if (title) Object.assign(reg.defs.get(key), { GrantsAbilities: [title], TagName: title });
            const weapon = c.carries && idFor(c.carries);
            const own = weapon && reg.byKey.has(lower(weapon)) && bearers.every(b => b.Wargear.every(w => w.InitialWargear.includes(weapon) && !w.Options.length));
            let carried = key;
            if (own) {
              // one item for both: found by the texts that name only the weapon and by those that name the two.
              // The plain item stays known because saved lists carry it.
              setCost(key, c.cost);
              carried = `${weapon} and ${key}`;
              reg.defs.set(carried, { ...reg.defs.get(key), Key: carried, DisplayName: `${c.carries} and ${c.item}`, GrantsWeapons: [weapon] });
            }
            for (const b of bearers) for (const w of b.Wargear) w.InitialWargear = w.InitialWargear.filter(i => !own || i !== weapon).concat(carried);
          }
        }
        if (!key) { if (!isLegends) warnings.push(`coste oficial sin aplicar (${c.item})`); continue; }
        if (!(reg.defs.get(key) && reg.defs.get(key).Cost)) setCost(key, c.cost);
      }
    }
    function checkCosts() {
      for (const { o, cost } of everyOption) {
        const items = optionItems(o);
        const got = items.reduce((a, i) => a + ((reg.defs.get(i) && reg.defs.get(i).Cost) || 0), 0);
        if (got !== cost && !items.some(isOfficial)) log.error(`${ctx.rosterName}.${id}: '${o.name}' debería costar ${cost} y cuesta ${got}.`);
      }
    }

    // model compositions
    const compositions = [];
    const statlines = [];
    const statSig = new Map();
    const unitKwLower = new Set(keywords.map(lower).concat(factionKws.map(lower)));

    function statlineFor(model) {
      const s = model.stats || u.stats || {};
      let inv = unitInvul;
      for (const [who, v] of Object.entries(invulByModel)) if (normName(model.name).includes(who) || who.includes(normName(model.name))) inv = v;
      // a line that merges several loadouts only shows the save that all of them have
      const own = uniq((model.loadouts || [model.name]).map(n => modelInvul.get(tokenKey(n)) || null));
      if (own.length === 1 && own[0]) inv = own[0];
      else if (own.length > 1) for (const n of model.loadouts) if (modelInvul.has(tokenKey(n))) gearInvul.push({ gear: n, value: modelInvul.get(tokenKey(n)) });
      const stats = [
        { Id: 'M', Value: String(s.M ?? '-') }, { Id: 'T', Value: String(s.T ?? '-') },
        { Id: 'Sv', Value: String(s.SV ?? s.Sv ?? '-') }, { Id: 'W', Value: String(s.W ?? '-') },
        { Id: 'LD', Value: String(s.LD ?? s.Ld ?? '-') }, { Id: 'OC', Value: String(s.OC ?? '-') },
      ].map(x => ({ Id: x.Id, Value: x.Value.trim() || '-' }));
      if (inv) stats.push({ Id: 'InSv', Value: inv });
      const base = baseFor(u, model.name);
      const sig = JSON.stringify([stats, base]);
      if (!statSig.has(sig)) {
        let name = String(model.name).trim();
        if (statlines.some(x => x.StatName === name)) name = `${name} (${statlines.length + 1})`;
        const sl = { StatName: name, Stats: stats, Features: 'None' };
        if (base) sl.BaseInfo = base;
        statlines.push(sl);
        statSig.set(sig, name);
      }
      return statSig.get(sig);
    }
    function modelKeywords(model) {
      return uniq((model.keywords || []).filter(k => !/^faction:/i.test(k) && !unitKwLower.has(lower(k))).map(k => String(k).trim()));
    }
    function addComposition(name, model, min, max, initial, options) {
      let modelName = String(name).trim();
      if (compositions.some(c => c.ModelName === modelName)) modelName = `${modelName} (${compositions.length + 1})`;
      // drop options that collide (same Replaces, overlapping but different choices)
      const kept = [];
      for (const o of options) {
        const clash = kept.find(k => sameSet(k.Replaces || [], o.Replaces || []) && JSON.stringify(k) !== JSON.stringify(o));
        if (clash) {
          o.Options = o.Options.filter(c => !clash.Options.some(cc => sameSet(cc.Items, c.Items)));
          if (!o.Options.length) continue;
        }
        kept.push(o);
      }
      compositions.push({
        Limit: { Min: Math.max(0, min | 0), Max: Math.max(min | 0, max | 0) },
        ModelName: modelName,
        StatlineRef: statlineFor(model),
        Keywords: modelKeywords(model),
        Wargear: [{ InitialWargear: uniq(initial), Options: kept }],
      });
      const extra = (u.extraModels || []).find(x => x.modelId === model.id);
      if (extra) compositions[compositions.length - 1].UpgradeCost = extra.pts;
    }
    function convertLeaf(m, min, max) {
      const initial = defaultItems(m);
      const options = [];
      for (const g of m.groups || []) {
        const r = groupOptions(g, max);
        initial.push(...r.initItems);
        if (r.option) options.push(r.option);
      }
      addComposition(m.name, m, min ?? m.min, max ?? m.max, initial, options);
    }
    // IRONBUILT lists every loadout of a squad as its own model with a minimum of 0. War Organ expects one
    // model line with the real squad size and the loadouts as gear options (as its previous data did).
    const variantBase = s => String(s).replace(/\s+w\/.*$/i, '').replace(/\s+with\s+.*$/i, '').replace(/\s*\(.*$/, '').trim();
    const groupNoun = g => String(g.name || '').replace(/\([^)]*\)/g, ' ').replace(/^\s*\d+\s*(?:[-–]\s*\d+)?\s*/, '').trim();
    const optionSig = g => JSON.stringify((g.options || []).map(o => lower(o.name)).sort());
    function startAt(comp, n) { if (n > comp.Limit.Min) comp.Wargear[0].Models = Math.min(n, comp.Limit.Max); }

    const priceOf = i => (reg.defs.get(i) && reg.defs.get(i).Cost) || (official.find(c => c.item && lower(idFor(c.item)) === lower(i)) || {}).cost || 0;
    function mergeVariants(kids, name, min, max) {
      const itemsOf = k => uniq(defaultItems(k).concat(...(k.groups || []).map(g => groupOptions(g, max).initItems)));
      const top = Math.max(...kids.map(k => k.max || 0));
      const primary = kids.filter(k => (k.max || 0) === top).map((k, i) => ({ k, i, plain: lower(variantBase(k.name)) === lower(k.name), n: itemsOf(k).length, cost: itemsOf(k).reduce((a, i) => a + priceOf(i), 0) }))
        .sort((a, b) => (a.cost - b.cost) || (b.plain - a.plain) || (a.n - b.n) || (a.i - b.i))[0].k;
      const shared = new Set((primary.groups || []).filter(g => kids.every(k => (k.groups || []).some(x => x.name === g.name && optionSig(x) === optionSig(g)))).map(g => g.name));
      const initial = defaultItems(primary);
      const options = [], separate = [];
      for (const g of primary.groups || []) {
        const r = groupOptions(g, max);
        initial.push(...r.initItems);
        if (r.option) options.push(r.option);
      }
      const limitOf = k => {
        if (k.per && k.perMax) return { Max: k.perMax, PerXModels: k.per };
        return (k.max || 1) >= max ? {} : { Max: Math.max(1, k.max || 1) };
      };
      const own = [];
      for (const k of kids) {
        if (k === primary) continue;
        const results = (k.groups || []).filter(g => !shared.has(g.name)).map(g => ({ ...groupOptions(g, max), same: (primary.groups || []).some(x => x.name === g.name && optionSig(x) === optionSig(g)) }));
        const sharedItems = (k.groups || []).filter(g => shared.has(g.name)).flatMap(g => groupOptions(g, max).initItems);
        const kItems = uniq(defaultItems(k).concat(sharedItems, ...results.map(r => r.initItems)));
        const out = initial.filter(x => !kItems.includes(x));
        const inn = kItems.filter(x => !initial.includes(x));
        const opt = { ...limitOf(k), Options: inn.length ? [{ Items: inn }] : [] };
        if (out.length) opt.Replaces = out;
        for (const r of results) if (r.option && !r.same) {
          const keep = inn.filter(x => !r.initItems.includes(x));
          for (const c of r.option.Options) {
            const items = uniq(c.Items.concat(keep)).filter(x => out.includes(x) || !initial.includes(x));
            if (items.length && !opt.Options.some(x => sameSet(x.Items, items))) opt.Options.push({ Items: items });
          }
        }
        if (!opt.Options.length) { if (out.length) separate.push(k); continue; }
        // unlimited loadouts that swap the same gear exclude each other: one option with several choices
        const twin = opt.Max == null && own.find(o => o.Max == null && sameSet(o.Replaces || [], opt.Replaces || []));
        if (twin) twin.Options.push(...opt.Options.filter(c => !twin.Options.some(x => sameSet(x.Items, c.Items))));
        else own.push(opt);
      }
      addComposition(name, { ...primary, name, loadouts: kids.map(k => k.name) }, min, max, initial, options.concat(own));
      const comp = compositions[compositions.length - 1];
      for (const k of separate) convertLeaf(k, 0, Math.min(k.max ?? max, max));
      return comp;
    }
    function convertGroup(g) {
      const kids = [];
      const flat = ms => { for (const m of ms || []) m.isGroup ? flat(m.models) : kids.push(m); };
      flat(g.models);
      if (!kids.length) return;
      const sumMax = kids.reduce((a, k) => a + (k.max || 0), 0), sumMin = kids.reduce((a, k) => a + (k.min || 0), 0);
      let max = Math.min(g.max ?? sumMax, sumMax), min = Math.min(Math.max(g.min ?? sumMin, sumMin), max);
      const fixed = kids.filter(k => k.min > 0 && k.min === k.max);
      const free = kids.filter(k => !fixed.includes(k));
      for (const k of fixed) { convertLeaf(k); min -= k.min; max -= k.max; }
      min = Math.max(0, min); max = Math.max(0, max);
      if (!free.length) return;
      if (!max) { for (const k of free) convertLeaf(k); return; } // models added during the game
      // loadouts of the same model: same base name, profile and keywords
      const noun = groupNoun(g), nounTokens = tokens(noun);
      const sigOf = k => JSON.stringify([k.stats || u.stats || {}, modelKeywords(k).map(lower).sort(), baseFor(u, k.name)]);
      // some squads name their loadouts only by the gear ("Chainfist and combi-bolter")
      const bases = uniq(free.map(k => tokenKey(variantBase(k.name))));
      const byGear = bases.length > 2 && nounTokens.length && !/squad|member|loadout/i.test(noun)
        && uniq(free.map(sigOf)).length === 1 && !bases.some(b => b.split(' ').some(x => nounTokens.includes(x)));
      const classes = [];
      for (const k of free) {
        const base = byGear ? noun : variantBase(k.name);
        const sig = sigOf(k);
        const t = tokens(base);
        const cls = classes.find(c => c.sig === sig && (t.every(x => c.t.includes(x)) || c.t.every(x => t.includes(x))));
        if (cls) { cls.kids.push(k); if (t.length > cls.t.length) { cls.t = t; cls.base = base; } } else classes.push({ sig, t, base, kids: [k] });
      }
      const made = [];
      for (const c of classes) {
        const lo = c.kids.reduce((a, k) => a + (k.min || 0), 0), top = Math.max(...c.kids.map(k => k.max || 0));
        const hi = classes.length === 1 ? max : Math.min(max, top * 3 >= max ? top : c.kids.reduce((a, k) => a + (k.max || 0), 0));
        const stem = c.kids.find(k => c.kids.every(x => lower(x.name).startsWith(lower(k.name))));
        const name = stem ? stem.name : c.base;
        made.push(mergeVariants(c.kids, name, classes.length === 1 ? Math.max(min, lo) : lo, Math.max(hi, lo)));
      }
      // several kinds of models share the squad minimum: start with enough of the most common one
      const missing = min - made.reduce((a, c) => a + c.Limit.Min, 0);
      if (missing > 0) { const main = made.reduce((a, b) => (b.Limit.Max > a.Limit.Max ? b : a)); startAt(main, main.Limit.Min + missing); }
    }
    for (const m of u.models || []) m.isGroup ? convertGroup(m) : convertLeaf(m);
    if (!compositions.length) {
      addComposition(unitName, { name: unitName, stats: u.stats, keywords: u.keywords }, 1, 1, [], []);
      warnings.push('sin modelos; se crea uno genérico');
    }

    applyOfficialCosts();
    checkCosts();
    const renamed = bestVariant(compositions.map(c => c.ModelName), old).out;
    const previousNames = compositions.map((c, i) => renamed.get(i) || c.ModelName);
    // An imported list text only finds a model by its exact name (plurals aside). The old names are the ones the official app prints,
    // so they stay first; where IRONBUILT prints another one, the model is also there with that name, at 0 models.
    const printedName = s => tokenKey(String(s).replace(/\s+w\/.*$/i, '').replace(/\s*[([].*$/, ''));
    const printed = new Set(leavesOf(u.models).map(m => printedName(m.name)));
    const otherNames = compositions.map((c, i) => {
      const before = previousNames[i];
      if (printedName(c.ModelName) === tokenKey(before) || tokenKey(before) === tokenKey(c.ModelName) || !printed.has(tokenKey(c.ModelName))) return before;
      return /[^s]s$/.test(before) && c.Limit.Max > 1 && !/s$|\swith\s/i.test(c.ModelName) ? `${c.ModelName}s` : c.ModelName;
    });
    // gear that War Organ offered as one item ("cyclone missile launcher and storm bolter")
    const combos = oldGear.filter(g => / and /i.test(g) && !claimed.has(lower(g)));
    for (const c of compositions) for (const w of c.Wargear) for (const o of w.Options) for (const choice of o.Options) {
      if (choice.Items.length < 2) continue;
      const parts = choice.Items.map(gearKey).sort().join('|');
      const combo = combos.find(g => g.split(/ and /i).map(gearKey).sort().join('|') === parts);
      if (!combo) continue;
      if (!reg.defs.has(combo)) {
        const weapons = choice.Items.filter(i => reg.byKey.has(lower(i)));
        const def = { Key: combo, DisplayName: combo[0].toUpperCase() + combo.slice(1), GrantsWeapons: weapons };
        const abilities = uniq(choice.Items.flatMap(i => (reg.defs.get(i) && reg.defs.get(i).GrantsAbilities) || []));
        if (abilities.length) def.GrantsAbilities = abilities;
        const cost = choice.Items.reduce((a, i) => a + priceOf(i), 0);
        if (cost) def.Cost = cost;
        reg.defs.set(combo, def);
      }
      choice.Items = [combo];
    }
    // gear for the whole unit that IRONBUILT hangs from the sergeant: also offer it where War Organ had it
    compositions.forEach((c, i) => {
      const before = oldVariant.find(m => m[0] === previousNames[i]);
      if (!before || c.Wargear.length !== 1) return;
      const offered = new Set(c.Wargear[0].InitialWargear.concat(c.Wargear[0].Options.flatMap(o => o.Options.flatMap(x => x.Items))));
      for (const [item, max] of Object.entries(before[2])) {
        if (offered.has(item) || priceOf(item)) continue;
        const from = compositions.find(x => x !== c && x.Wargear[0].Options.some(o => !o.Replaces && o.Options.length === 1 && o.Options[0].Items.length === 1 && o.Options[0].Items[0] === item));
        if (!from) continue;
        c.Wargear[0].Options.push({ ...(max ? { Max: max } : {}), Options: [{ Items: [item] }] });
      }
    });
    compositions.forEach((c, i) => { if (previousNames.indexOf(previousNames[i]) === previousNames.lastIndexOf(previousNames[i])) c.ModelName = previousNames[i]; });
    const ownModels = compositions.slice();
    // a unit of one model has no model line in the texts
    if (ownModels.length > 1 || ownModels.some(c => c.Limit.Max > 1)) ownModels.forEach((c, i) => {
      // the official app prints "Vanguard Veteran" for the "Vanguard Veterans with Jump Packs"
      for (const name of [otherNames[i], c.ModelName.replace(/\s+with jump packs?$/i, '')]) {
        if (compositions.some(x => tokenKey(x.ModelName) === tokenKey(name))) continue;
        const copy = { ...clone(c), ModelName: name, Limit: { ...c.Limit, Min: 0 } };
        for (const w of copy.Wargear) delete w.Models;
        compositions.push(copy);
      }
    });

    // Gear keeps its old id for saved lists, but list texts use the IRONBUILT name: War Organ reads it from the label,
    // and from the granted weapons when the text has one line per profile ("Bolt Rifle - Saturation").
    (function labelGear() {
      const all = reg.ranged.concat(reg.melee), taken = new Set([...reg.byKey.keys()]), split = new Map(), counted = new Set();
      JSON.stringify(u.models || [], (k, v) => { if (v && v.__count > 1 && v.name) counted.add(textKey(v.name)); return v; });
      for (const [id, name] of reg.labels) {
        const profiles = all.filter(w => w.Id === id);
        const titles = uniq(profiles.map(w => w.DisplayName.replace(/^➤\s*/, '')));
        const amount = (id.match(/^\d+\s/) || [''])[0];
        const several = amount && counted.has(textKey(name));
        const label = several ? amount + name : name;
        const def = reg.defs.get(id) || { Key: id };
        if (titles.length > 1) {
          taken.delete(lower(id));
          const ids = new Map(titles.map(t => { let x = lower(t), n = 1; while (taken.has(x)) x = `${lower(t)} (${++n})`; taken.add(x); return [t, x]; }));
          for (const w of profiles) w.Id = ids.get(w.DisplayName.replace(/^➤\s*/, ''));
          split.set(id, [...ids.values()]);
          def.GrantsWeapons = uniq((def.GrantsWeapons || []).concat(id));
        }
        // The text says "2x Godhammer Lascannon". Carrying the single weapon twice matches it, and War Organ still shows
        // "2 Godhammer Lascannons". Only for fixed gear: optional gear would look unselected in lists saved before.
        const sets = compositions.flatMap(x => x.Wargear);
        const fixed = several && !priceOf(id) && !sets.some(w => w.Options.some(o => (o.Replaces || []).includes(id) || o.Options.some(x => x.Items.includes(id))));
        // Imported lists and lists saved before carry it once, and War Organ only shows the selected options when the saved
        // gear matches exactly: an option that is never shown (no detachment is called "-") makes that form match too.
        if (fixed) for (const w of sets) if (w.InitialWargear.includes(id)) {
          const extra = Array(parseInt(amount, 10) - 1).fill(id);
          w.InitialWargear.push(...extra);
          if (extra.length && w.Options.length) w.Options.push({ Replaces: [id, ...extra], Options: [{ Items: [id] }], RequiredDetachment: '-' });
        }
        if (titles.length < 2 && !fixed && (several || textKey(label) === textKey(id))) continue;
        if (!def.DisplayName) def.DisplayName = fixed ? name : label;
        reg.defs.set(id, def);
      }
      for (const d of reg.defs.values()) if (d.GrantsWeapons) d.GrantsWeapons = uniq(d.GrantsWeapons.flatMap(g => split.get(g) || [g]));
    })();

    // the save of a piece of gear stays readable even when IRONBUILT has no text for it
    for (const { gear, value } of gearInvul) {
      if (unitAbilities.some(a => givesInvul.test(a.Text) && a.Text.includes(value))) continue;
      const title = gear.split(/\s*,\s*|\s+and\s+/i).find(x => /shield|field/i.test(x)) || gear;
      const text = `The bearer has a ${value} invulnerable save.`;
      const known = unitAbilities.find(a => lower(a.Title) === lower(title));
      if (known) known.Text = [known.Text, text].filter(Boolean).join('\n');
      else unitAbilities.push({ Title: title, Text: text });
    }

    for (const { gear, ability } of gearCore) {
      if (unitAbilities.some(a => lower(a.Text).includes(lower(ability)))) continue;
      const text = `This unit has ${ability}.`;
      const known = unitAbilities.find(a => lower(a.Title) === lower(gear));
      if (known) known.Text = [known.Text, text].filter(Boolean).join('\n');
      else unitAbilities.push({ Title: gear, Text: text });
    }

    // points
    const points = convertPoints(u, ctx, ownModels.filter(c => c.UpgradeCost == null));

    const unit = {
      Id: id,
      Faction: (u.armyRules || []).join(', ') || undefined,
      Flags: flags,
      UnitComposition: { ModelCompositions: compositions, WargearDefinitions: [...reg.defs.values()] },
      UnitAbilities: unitAbilities,
      LeaderInfo: leaderInfo,
      Infos: infos,
      SpecialAbility: special || undefined,
      Keywords: keywords,
      CoreAbilities: uniq(coreAbilities),
      FactionKeywords: factionKws,
      StatLines: statlines,
      Weapons: [
        reg.ranged.length ? { Id: 'RANGED WEAPONS', DisplayName: 'Ranged Weapons', Weapons: reg.ranged } : null,
        reg.melee.length ? { Id: 'MELEE WEAPONS', DisplayName: 'Melee Weapons', Weapons: reg.melee } : null,
      ].filter(Boolean),
      Upgrades: [],
      Points: points,
    };
    if (u.enhancements === false && keywords.some(k => /^character$/i.test(k))) unit.Flags |= 4;
    for (const k of Object.keys(unit)) if (unit[k] === undefined) delete unit[k];
    if (warnings.length) log.warn(`${ctx.rosterName}.${id}: ${warnings.join('; ')}`);
    return unit;
  }

  function convertPoints(u, ctx, compositions) {
    const total = compositions.reduce((a, c) => [a[0] + c.Limit.Min, a[1] + c.Limit.Max], [0, 0]);
    const chapterPts = (ctx.allied && u.ptsAllied) || (ctx.chapterPoints && u.ptsByChapter && u.ptsByChapter[ctx.chapterPoints]);
    const tiers = (chapterPts && chapterPts.ptsTiers) || u.ptsTiers;
    let base = [];
    if (Array.isArray(tiers) && tiers.length) base = tiers.map(([n, c]) => ({ ModelCount: n, Cost: c }));
    else {
      const table = (chapterPts && chapterPts.ptsTable) || u.ptsTable || [];
      if (table.length) {
        base = table.map((t, i) => {
          const next = table[i + 1];
          let n = next ? next.minModels - 1 : Math.max(total[1], t.minModels);
          n = Math.max(n, total[0], 1);
          return { ModelCount: n, Cost: t.pts };
        });
      } else if (u.basePts != null) base = [{ ModelCount: Math.max(1, total[0]), Cost: u.basePts }];
    }
    base = base.filter(p => p.ModelCount > 0 && p.Cost >= 0);
    // de-duplicate ModelCount
    const seen = new Map();
    for (const p of base) if (!seen.has(p.ModelCount)) seen.set(p.ModelCount, p);
    base = [...seen.values()];
    if (!base.length) { ctx.log.warn(`${ctx.rosterName}.${upper(u.name)}: sin puntos, se pone 0`); base = [{ ModelCount: Math.max(1, total[0]), Cost: 0 }]; }

    const copies = (chapterPts || u).ptsCopies;
    if (Array.isArray(copies) && copies.length > 1) {
      const out = [];
      let prevTo = 0;
      for (const c of copies) {
        const unitCount = c.to != null ? c.to : prevTo + 1;
        for (const [n, cost] of c.t || []) out.push({ UnitCount: unitCount, ModelCount: n, Cost: cost });
        prevTo = c.to != null ? c.to : unitCount;
      }
      if (out.length && out.every(p => p.ModelCount > 0)) return out;
    }
    return base;
  }

  // ---------- detachments ----------
  function phaseOf(when) {
    const w = lower(when);
    if (/your opponent/.test(w) || /opponent['’]s/.test(w)) return 'opponent';
    if (/\byour\b/.test(w)) return 'friendly';
    return 'any';
  }
  function convertStratagem(s, detName) {
    const type = String(s.type || 'Stratagem').trim();
    const st = {
      Name: String(s.name).trim(),
      Category: `${upper(detName)} - ${upper(type)}`,
      CPCost: parseInt(s.cp, 10) || 0,
      Phase: phaseOf(s.when),
      When: clean(s.when) || 'Unknown',
      Target: clean(s.target) || undefined,
      Effect: clean(s.effect) || 'Unknown',
    };
    if (s.restrictions) st.Restrictions = clean(s.restrictions);
    if (st.Target === undefined) delete st.Target;
    return st;
  }
  function convertEnhancement(e, kwIndex, log, rosterName) {
    const desc = clean(e.desc);
    const enh = {
      Name: String(e.name).trim(),
      Description: desc,
      Cost: Number(e.pts) || 0,
      Features: e.upgrade ? 'Upgrade' : 'None',
      RequiredUnitNames: [], RequiredKeywords: [], RequiredOneOfKeywords: [], ExcludedKeywords: [], RequiredAbilities: [],
    };
    const m = desc.match(/^(.{1,120}?)\s+(?:model|unit)s?\s+only\b/i);
    if (m) {
      let phrase = m[1];
      phrase = phrase.replace(/\([^)]*\)/g, '').trim();
      const parts = phrase.split(/\s*(?:,|\bor\b|\/)\s*/i).map(p => p.trim()).filter(Boolean);
      const resolved = parts.map(p => kwIndex.get(lower(p)));
      if (resolved.length && resolved.every(Boolean)) {
        if (resolved.length === 1) enh.RequiredKeywords = [resolved[0]];
        else enh.RequiredOneOfKeywords = uniq(resolved);
      } else if (parts.length === 1) {
        // multi-word: try "FACTION KEYWORD" style -> require each known word group
        const words = parts[0].split(/\s+/);
        for (let cut = words.length - 1; cut > 0; cut--) {
          const a = kwIndex.get(lower(words.slice(0, cut).join(' '))), b = kwIndex.get(lower(words.slice(cut).join(' ')));
          if (a && b) { enh.RequiredKeywords = uniq([a, b]); break; }
        }
      }
    }
    if (!enh.RequiredKeywords.length && !enh.RequiredOneOfKeywords.length) restrictByText(enh, desc, kwIndex);
    const exc = /^[^.]*\bonly\b/i.test(desc) && desc.match(/^[^.]*\(excluding ([^)]+)\)/i);
    if (exc) enh.ExcludedKeywords = uniq(exc[1].split(/\s*(?:,|\bor\b|\band\b|\/)\s*/i).map(p => kwIndex.only(p.trim().replace(/\s+(?:models?|units?)$/i, ''))).filter(Boolean));
    return enh;
  }
  // Restrictions that are not one keyword or a list of them: unit names, "ADEPTUS ASTARTES INFANTRY/MOUNTED", "with Deep Strike".
  function restrictByText(enh, desc, kwIndex) {
    const text = desc.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    const withAbility = text.match(/^([^.]{1,120}?) (?:model|unit)s? with (?:the )?([^.]{3,30}?)(?: ability)? only\b/i);
    const ability = withAbility && kwIndex.coreAbilities.get(lower(withAbility[2]));
    const m = ability ? withAbility : text.match(/^([^.]{1,120}?) (?:model|unit)s? only\b/i) || text.match(/^([A-Z][A-Z' -]{3,60}) only\b/);
    if (!m) return;
    const phrase = m[1].replace(/^friendly /i, '').trim();
    const parts = phrase.split(/\s*(?:,|\bor\b|\/)\s*/i).filter(Boolean);
    const asUnits = parts.map(p => kwIndex.unit(p));
    if (parts.length && asUnits.every(Boolean)) enh.RequiredUnitNames = uniq(asUnits);
    else if (parts.length === 1) {
      const kws = splitKeywords(phrase, kwIndex.find);
      const short = !kws && kwIndex.unitEnding(phrase); // "PIONEERS" -> Hernkyn Pioneers
      if (short) enh.RequiredUnitNames = [short];
      // "ASTRA MILITARUM TITANIC CHARACTER": the detachment gives them that keyword, so no unit has it here
      if (!kws || !kwIndex.unitsWith(kws).length) return;
      enh.RequiredKeywords = uniq(kws);
    } else {
      const split = parts.map(p => splitKeywords(p, kwIndex.find));
      if (split.some(k => !k)) {
        // unit names and keywords together: every unit that fits
        const fits = parts.map(p => (kwIndex.unit(p) ? [kwIndex.unit(p)] : kwIndex.unitsWith(splitKeywords(p, kwIndex.find))));
        if (fits.every(f => f.length)) enh.RequiredUnitNames = uniq(fits.flat());
        return;
      }
      // "ADEPTUS ASTARTES INFANTRY/MOUNTED": the words next to the bar are the alternatives, the others are always required
      const first = split[0], last = split[split.length - 1];
      enh.RequiredOneOfKeywords = uniq([first[first.length - 1], ...split.slice(1, -1).flat(), last[0]]);
      enh.RequiredKeywords = uniq([...first.slice(0, -1), ...last.slice(1)]);
    }
    if (ability) enh.RequiredAbilities = [ability];
  }
  function convertDetachment(name, d, enhancements, kwIndex, log, rosterName) {
    const det = {
      Name: upper(name),
      Cost: Number(d.dp) || 1,
      Rule: { Title: upper(d.ruleName || name), Text: clean(d.rule) },
      Stratagems: (d.stratagems || []).map(s => convertStratagem(s, name)),
      Enhancements: enhancements.map(e => convertEnhancement(e, kwIndex, log, rosterName)),
      Effects: [],
    };
    const fds = [d.fd, d.fdAlt].filter(Boolean).map(upper);
    if (fds.length) det.ForceDispositions = uniq(fds);
    return det;
  }
  function armyRulesOf(detData) {
    const ar = detData && detData._armyRule;
    if (!ar) return [];
    let text = clean(ar.rule);
    for (const p of ar.parts || []) text += `\n\n${String(p.name).trim()}: ${clean(p.desc)}`;
    return [{ Title: upper(ar.name), Text: text.trim() }];
  }

  // ---------- version ----------
  // WarOrgan only compares the "minor" and "build" parts and build is an Int32, so:
  // build = YYMMDDHHm (UTC, m = tens of minutes). Several releases per day keep increasing.
  function versionBuild(now, minBuild) {
    const pad = n => String(n).padStart(2, '0');
    const b = Number(`${String(now.getUTCFullYear()).slice(2)}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(now.getUTCHours())}${Math.floor(now.getUTCMinutes() / 10)}`);
    return Math.max(b, minBuild || 0);
  }

  // ---------- README inside the ZIP (attribution and legal notice) ----------
  function buildReadme({ main, legends, titans, info }) {
    return `# Warhammer 40,000 11th Edition for War Organ (IRONBUILT community data)

Unofficial dataset, version ${info.Version}, generated ${info.PublishDate}.

## Attribution

This dataset is adapted from **the IRONBUILT community dataset**:
https://github.com/IRONBUILT-LLC/ironbuilt-data

- Main: ${main.id || 'wh40k-11e'} ${main.version || '?'} (rules revision ${main.rulesRevision || '?'}${main.rulesTitle ? ', ' + main.rulesTitle : ''})
${legends ? `- Legends: ${legends.version || '?'}\n` : ''}${titans ? `- Titans: ${titans.version || '?'}\n` : ''}
Credit belongs to the players who report and correct that data. Their contribution log:
https://github.com/IRONBUILT-LLC/ironbuilt-data/blob/main/contributions/CONTRIBUTIONS.md
IRONBUILT describes its datasets as built from BSData (https://github.com/BSData).

## Changes made

The data was modified automatically: converted to the War Organ dataset format; units split into the
previous War Organ faction files; names recased; wargear options, points, leaders and enhancement
restrictions restructured; loadouts of the same squad model merged into one entry with its real size;
leader references to missing units removed. A few extra wargear and model costs
missing from the IRONBUILT data follow the official Munitorum Field Manual v1.7. Faction names, colours,
categories, allies, unit, model and gear spellings, core ability texts and core stratagems come from the data previously shipped with
War Organ (1.2.21.0). Conversion errors are not IRONBUILT's responsibility.

## Licence

IRONBUILT offers the community's own contribution (compilation, structure, identifiers, corrections)
under Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0). Its LICENSE file marks
that licence as proposed and pending review. To the extent that this dataset adapts that contribution,
it is shared under the same licence: https://creativecommons.org/licenses/by-sa/4.0/
If you share or adapt it, keep this attribution, state your changes and use the same licence.
It is provided "as is", without warranties of any kind.

That licence does NOT cover any Games Workshop property, nor the material taken from War Organ.

## Intellectual property

Warhammer, Warhammer 40,000, Games Workshop, Citadel and all associated names, marks, logos, characters,
units, factions, rules and points values are trademarks and/or copyright of Games Workshop Limited, used
without permission and with no claim of ownership. Non-commercial fan project for personal use.

This dataset is not published, sponsored, licensed or endorsed by, or affiliated with, Games Workshop
Limited, IRONBUILT, IRONBUILT LLC, its contributors, BSData or War Organ.

## Aviso (resumen en español)

Dataset no oficial, sin ánimo de lucro y para uso personal, adaptado automáticamente de "the IRONBUILT
community dataset". La aportación de esa comunidad se comparte bajo CC BY-SA 4.0: si lo redistribuyes,
mantén esta atribución, indica tus cambios y usa la misma licencia. Esa licencia no cubre la propiedad
intelectual de Games Workshop. Sin relación ni respaldo de Games Workshop, IRONBUILT, BSData ni War Organ.
Se ofrece tal cual, sin garantías.
`;
  }

  // ---------- main ----------
  function convert(sources, style, options = {}) {
    const opts = { useCodex: true, includeLegends: true, ...options };
    const log = makeLog();
    const { main, legends, titans } = sources;
    if (!main || !main.factions) throw new Error('Falta el JSON principal de IRONBUILT (wh40k-11e.json).');
    const casing = style.WargearIdCasing || {};
    const names = oldNames(style);
    const plan = buildPlan(opts);
    const unknownLeads = [];
    const units = unitIndex([main, legends, titans].filter(Boolean).flatMap(s => {
      const used = new Set(plan.map(p => p.ib).concat('Adeptus Titanicus'));
      return Object.entries(s.factions || {}).filter(([k]) => used.has(k)).flatMap(([, F]) => (F.data && F.data.units) || F.units || F.titans || []);
    }), names);
    const rosters = []; // { file, roster }
    const styleFactions = new Map(style.Factions.map(f => [f.Name, f]));

    const allyRule = (factionName, allyKeyword) => {
      const f = styleFactions.get(factionName);
      return f && (f.Allies || []).find(a => a.FactionKeyword === allyKeyword);
    };
    const matchesRule = (unit, rule) => {
      const kws = unit.Keywords.concat(unit.FactionKeywords, [unit.Id]);
      const has = k => kws.some(x => lower(x) === lower(k));
      if (rule.AffectedUnitsFilter && !rule.AffectedUnitsFilter.some(n => lower(n) === lower(unit.Id))) return false;
      if (rule.AllKeywordFilter && !rule.AllKeywordFilter.every(has)) return false;
      if (rule.AnyKeywordFilter && !rule.AnyKeywordFilter.some(has)) return false;
      if (rule.ExcludeKeywordFilter && rule.ExcludeKeywordFilter.some(has)) return false;
      return true;
    };

    function keywordIndex(ibUnits, archived = []) {
      const idx = new Map();
      for (const u of ibUnits) for (const k of u.keywords || []) {
        const kk = String(k).replace(/^faction:\s*/i, '').trim();
        if (!idx.has(lower(kk))) idx.set(lower(kk), FACTION_KEYWORD_ALIASES[lower(kk)] || kk);
      }
      const loose = new Map([...idx].map(([k, v]) => [looseKey(k), v]));
      const byName = new Map(ibUnits.map(u => [looseKey(u.name), names.id(String(u.name).trim())]));
      idx.find = k => loose.get(looseKey(k)) || null;
      idx.unit = n => byName.get(looseKey(n)) || null;
      const every = ibUnits.concat(archived).map(u => ({ id: names.id(String(u.name).trim()), kws: new Set((u.keywords || []).map(x => looseKey(String(x).replace(/^faction:\s*/i, '')))) }));
      idx.unitsWith = kws => (kws ? uniq(every.filter(u => kws.every(k => u.kws.has(looseKey(k)))).map(u => u.id)) : []);
      idx.unitEnding = n => { const hits = uniq([...byName].filter(([k]) => k.endsWith(looseKey(n))).map(([, id]) => id)); return hits.length === 1 ? hits[0] : null; };
      // one keyword that stands for the whole phrase: "KROOT SHAPER" is every unit with the keyword Shaper
      idx.only = phrase => {
        const hit = idx.find(phrase), kws = !hit && splitKeywords(phrase, idx.find);
        return hit || (kws && kws.find(k => idx.unitsWith([k]).length === idx.unitsWith(kws).length)) || null;
      };
      idx.coreAbilities = new Map(ibUnits.flatMap(u => u.coreRules || []).map(c => [lower(c.name), String(c.name).trim()]));
      return idx;
    }
    function convertUnits(ibUnits, rosterName, extra = {}) {
      const out = [];
      const armyRuleNames = new Set(extra.armyRuleNames || []);
      for (const u of ibUnits) {
        try {
          const unit = convertUnit(u, { ...extra, log, casing, names, units, unknownLeads, rosterName, armyRuleNames });
          let id = unit.Id, n = 1;
          while (out.some(x => x.Id === id)) { n++; id = `${unit.Id} (${n})`; }
          if (id !== unit.Id) log.warn(`${rosterName}: unidad duplicada '${unit.Id}' renombrada a '${id}'.`);
          unit.Id = id;
          out.push(unit);
          // "INVADER ATV" / "Invader ATVs": saved lists need the old name and list texts the new one, so both exist
          const printed = upper(u.name);
          if (textKey(printed) !== textKey(unit.Id) && tokenKey(printed) === tokenKey(unit.Id) && !ibUnits.some(x => x !== u && names.id(String(x.name).trim()) === printed)) {
            out.push({ ...clone(unit), Id: printed });
            log.info(`${rosterName}: '${unit.Id}' también como '${printed}'.`);
          }
        } catch (err) {
          log.error(`${rosterName}.${upper(u && u.name)}: no se pudo convertir (${err.message}).`);
        }
      }
      return out;
    }
    function detachmentsFor(ibFaction, filter, rosterName) {
      const F = main.factions[ibFaction];
      const kwIndex = keywordIndex(F.data.units || [], legendsUnits(ibFaction));
      const out = [];
      for (const [name, d] of Object.entries(F.detData || {})) {
        if (name.startsWith('_') || !d || typeof d !== 'object') continue;
        if (filter && !filter(d)) continue;
        const enh = (F.data.enhancements || []).filter(e => lower(e.detachment) === lower(name));
        out.push(convertDetachment(name, d, enh, kwIndex, log, rosterName));
      }
      return out;
    }
    // IRONBUILT keeps some units in the main catalogue after they move to Legends and marks them with `legends: true`
    // (Uriel Ventris, Tactical Squad, Burna Boyz...). They go to the "X Legends" roster, never to the normal one.
    const currentUnits = (ibFaction) => (main.factions[ibFaction].data.units || []).filter(u => !u.legends);
    const legendsUnits = (ibFaction) => {
      if (!opts.includeLegends) return [];
      const archive = (legends && legends.factions && legends.factions[ibFaction] && legends.factions[ibFaction].units) || [];
      const known = new Set(archive.map(u => textKey(u.name)));
      const moved = (main.factions[ibFaction].data.units || []).filter(u => u.legends && !known.has(textKey(u.name))).map(u => {
        const t = u.legendsPoints && u.legendsPoints.t; // [[from this many models, points], ...]
        return Array.isArray(t) && t.length ? { ...u, ptsTiers: null, ptsCopies: null, ptsByChapter: null, ptsTable: t.map(([minModels, pts]) => ({ minModels, pts })) } : u;
      });
      // legendsPoints.c: price by copy, same shape as ptsCopies. legendsScopedPoints.additive: models paid on top of the unit size.
      return archive.map(u => {
        const c = u.legendsPoints && u.legendsPoints.c, extra = u.legendsScopedPoints && u.legendsScopedPoints.additive;
        return { ...u, ...(Array.isArray(c) && c.length && !u.ptsCopies ? { ptsCopies: c } : {}), ...(Array.isArray(extra) && extra.length ? { extraModels: extra } : {}) };
      }).concat(moved);
    };
    const push = (file, roster) => {
      if (!roster.Units.length) { log.warn(`${file}: sin unidades, no se incluye.`); return; }
      rosters.push({ file, roster });
    };

    for (const p of plan) {
      if (p.kind === 'simple') {
        const F = main.factions[p.ib];
        if (!F) { log.error(`IRONBUILT no tiene la facción '${p.ib}'.`); continue; }
        const armyRules = armyRulesOf(F.detData);
        const arNames = armyRules.map(a => lower(a.Title));
        const units = convertUnits(currentUnits(p.ib), p.name, { armyRuleNames: arNames });
        const roster = { Name: p.name, Units: units, Detachments: detachmentsFor(p.ib, null, p.name), ArmyRules: armyRules };
        push(`${p.name}.json`, roster);
        if (p.name === 'Imperial Agents') push('Imperial Agents Allies.json', { Name: p.name, Units: convertUnits(currentUnits(p.ib), 'Imperial Agents Allies', { armyRuleNames: arNames, allied: true }), Detachments: [], ArmyRules: [] });
        const lu = legendsUnits(p.ib);
        if (lu.length) push(`${p.name} Legends.json`, { Name: p.name, Units: convertUnits(lu, `${p.name} Legends`, { armyRuleNames: arNames }), Detachments: [], ArmyRules: [] });
      } else if (p.kind === 'sm') {
        const F = main.factions[p.ib];
        if (!F) { log.error(`IRONBUILT no tiene la facción '${p.ib}'.`); continue; }
        const armyRules = armyRulesOf(F.detData);
        const arNames = armyRules.map(a => lower(a.Title));
        const isCodex = p.chapter === 'Codex';
        const own = currentUnits(p.ib).filter(u => squash(u.chapter || 'Codex') === squash(p.chapter));
        const ownUnits = convertUnits(own, p.name, { armyRuleNames: arNames, chapterKeyword: isCodex ? null : p.chapter, chapterPoints: isCodex ? null : p.chapter });
        let units = ownUnits;
        let dets = detachmentsFor(p.ib, d => squash(d.chapter || 'Codex') === squash(p.chapter), p.name);
        if (p.big) {
          const rule = allyRule(p.name, 'Adeptus Astartes') || {};
          const includeRules = rule.UnitIncludeRules && rule.UnitIncludeRules.length ? rule.UnitIncludeRules : [{}];
          const ownIds = new Set(ownUnits.map(u => u.Id));
          const generic = currentUnits(p.ib).filter(u => squash(u.chapter || 'Codex') === 'codex');
          const genUnits = convertUnits(generic, p.name, { armyRuleNames: arNames, chapterPoints: p.chapter })
            .filter(u => !ownIds.has(u.Id));
          const copies = [];
          for (const u of genUnits) {
            const r = includeRules.find(rr => matchesRule(u, rr));
            if (!r) continue;
            if (r.AddedKeywords) u.Keywords = uniq(u.Keywords.concat(r.AddedKeywords));
            if (r.RemovedKeywords) u.Keywords = u.Keywords.filter(k => !ciIncludes(r.RemovedKeywords, k));
            copies.push(u);
          }
          units = ownUnits.concat(copies);
          dets = detachmentsFor(p.ib, d => squash(d.chapter || 'Codex') === 'codex', p.name).concat(dets);
        }
        push(`${p.name}.json`, { Name: p.name, Units: units, Detachments: dets, ArmyRules: armyRules });
        const lu = legendsUnits(p.ib).filter(u => squash(u.chapter || 'Codex') === squash(p.chapter));
        if (lu.length) push(`${p.name} Legends.json`, { Name: p.name, Units: convertUnits(lu, `${p.name} Legends`, { armyRuleNames: arNames, chapterKeyword: isCodex ? null : p.chapter }), Detachments: [], ArmyRules: [] });
      } else if (p.kind === 'titans') {
        const T = titans && titans.factions && titans.factions['Adeptus Titanicus'];
        if (!T) { log.warn('No hay datos de titanes; se omite Adeptus Titanicus.'); continue; }
        const armyRules = armyRulesOf(T.detData);
        const tu = (T.data && T.data.units) || T.titans || [];
        const units = convertUnits(tu, p.name, { armyRuleNames: armyRules.map(a => lower(a.Title)) });
        for (const u of units) if (!u.FactionKeywords.some(k => lower(k) === 'adeptus titanicus')) u.FactionKeywords.push('Adeptus Titanicus');
        push(`${p.name}.json`, { Name: p.name, Units: units, Detachments: [], ArmyRules: armyRules });
      }
    }

    // ----- definition (old look) -----
    const presentRosterFiles = new Set(rosters.map(r => r.file.replace(/\.json$/, '')));
    const factions = clone(style.Factions).filter(f => {
      if (presentRosterFiles.has(f.Name)) return true;
      log.warn(`Facción '${f.Name}' sin datos en IRONBUILT: se quita del dataset.`);
      return false;
    });
    const allDetNames = new Set(rosters.flatMap(r => r.roster.Detachments.map(d => d.Name)));
    const rosterNameFor = kw => (factions.find(f => lower(f.FactionKeyword) === lower(kw)) || factions.find(f => lower(f.Name) === lower(kw)) || { Name: kw }).Name;
    for (const f of factions) {
      if (!f.Allies) continue;
      f.Allies = f.Allies.filter(a => {
        if (!presentRosterFiles.has(rosterNameFor(a.FactionKeyword))) { log.warn(`${f.Name}: aliado '${a.FactionKeyword}' sin roster, se quita.`); return false; }
        if (a.AllowedDetachments) {
          const fuzzy = s => lower(s).split(/[^a-z0-9]+/).filter(Boolean).map(w => w.replace(/s$/, '')).join(' ');
          a.AllowedDetachments = a.AllowedDetachments.map(d => allDetNames.has(d) ? d : ([...allDetNames].find(x => fuzzy(x) === fuzzy(d)) || d));
          const ok = a.AllowedDetachments.filter(d => allDetNames.has(d));
          const gone = a.AllowedDetachments.filter(d => !allDetNames.has(d));
          if (gone.length) log.warn(`${f.Name}: el aliado '${a.FactionKeyword}' pedía destacamentos que ya no existen (${gone.join(', ')}).`);
          if (!ok.length) { log.warn(`${f.Name}: se quita el aliado '${a.FactionKeyword}' (ninguno de sus destacamentos existe).`); return false; }
          a.AllowedDetachments = ok;
        }
        return true;
      });
      // empty-object include rules are "remaining units" markers: keep them as {}.
    }
    // A unit id is shown only once per list, from the first ally that has it. The chapters without their own copy of the
    // Codex units must look there first: Imperial Agents Legends has an old Damned Legionnaires that hid the current one.
    const codexFirst = a => (a.IsIncludedInPrimaryRoster && lower(a.FactionKeyword) === 'adeptus astartes' ? 0 : 1);
    for (const f of factions) if (f.Allies) f.Allies.sort((a, b) => codexFirst(a) - codexFirst(b));
    // Deathwatch Support (Space Marines codex) lets any chapter take one Deathwatch KILL TEAM unit and one
    // Deathwatch CHARACTER. War Organ can show allies only with a detachment (AllowedDetachments), not count them.
    // Tested in War Organ 3.1:
    // - units that keep the ADEPTUS ASTARTES keyword are not shown as allies of a chapter, hence ReplaceFactionKeywords;
    // - a unit id is shown only once per list, from the first ally that has it, so this ally goes first
    //   (otherwise the Imperial Agents Legends copies hide Fortis, Indomitor, Spectrus and the Terminators);
    // - the Deathwatch characters stay out: Watch Master and Artemis already come with the Imperial Agents allies,
    //   and taking them here would hide them there when the detachment is not selected.
    const dwSupport = [...allDetNames].find(d => lower(d) === 'deathwatch support');
    const dwRoster = rosters.find(r => r.roster.Name === 'Deathwatch');
    if (dwSupport && dwRoster) {
      const dwIds = dwRoster.roster.Units
        .filter(u => u.FactionKeywords.some(k => lower(k) === 'deathwatch') && u.Keywords.some(k => lower(k) === 'kill team') && !u.Keywords.some(k => lower(k) === 'character'))
        .map(u => u.Id);
      for (const f of factions) {
        const marines = lower(f.FactionKeyword) === 'adeptus astartes' || (f.Allies || []).some(a => a.IsIncludedInPrimaryRoster && lower(a.FactionKeyword) === 'adeptus astartes');
        if (f.Name === 'Deathwatch' || !marines) continue;
        f.Allies = f.Allies || [];
        if (f.Allies.some(a => lower(a.FactionKeyword) === 'deathwatch')) continue;
        if (!dwIds.length) continue;
        const ally = { FactionKeyword: 'Deathwatch', AllowedDetachments: [dwSupport], UnitIncludeRules: [{ AffectedUnitsFilter: dwIds, ReplaceFactionKeywords: ['Deathwatch'] }] };
        f.Allies.unshift(ally); // first: see the note above about unit ids shown once
      }
    } else log.warn('No se encuentra el destacamento Deathwatch Support o la facción Deathwatch: no se añaden sus aliados.');
    // make sure every unit is obtainable with its faction keywords
    for (const { file, roster } of rosters) {
      const f = factions.find(x => x.Name === roster.Name);
      if (!f) continue;
      const kws = [f.FactionKeyword, ...(f.AdditionalFactionKeywords || []), ...roster.Detachments.flatMap(d => d.AdditionalFactionKeywords || [])];
      for (const u of roster.Units) if (!u.FactionKeywords.some(k => kws.includes(k))) {
        const hit = u.FactionKeywords.map(k => kws.find(x => lower(x) === lower(k))).find(Boolean);
        u.FactionKeywords = uniq(u.FactionKeywords.concat(hit || f.FactionKeyword));
      }
    }
    // leader references: keep only names that exist somewhere in the dataset
    const allIds = new Set(rosters.flatMap(r => r.roster.Units.map(u => u.Id)));
    let droppedLeads = 0;
    for (const { roster } of rosters) for (const u of roster.Units) if (u.LeaderInfo) {
      const before = u.LeaderInfo.UnitNames.length;
      u.LeaderInfo.UnitNames = u.LeaderInfo.UnitNames.filter(n => allIds.has(n));
      droppedLeads += before - u.LeaderInfo.UnitNames.length;
      if (!u.LeaderInfo.UnitNames.length && !u.LeaderInfo.AttachableByKeyword) delete u.LeaderInfo;
    }
    if (unknownLeads.length) log.warn(`Líderes con nombres de unidad sin reconocer (${unknownLeads.length}): ${unknownLeads.join('; ')}`);
    const noTargets = rosters.flatMap(({ roster }) => roster.Units.filter(u => u.CoreAbilities.some(c => /^(leader|support)$/i.test(c)) && !u.LeaderInfo).map(u => `${roster.Name}.${u.Id}`));
    if (noTargets.length) log.warn(`Líderes sin unidades a las que unirse (${noTargets.length}): ${noTargets.join(', ')}`);
    if (droppedLeads) log.info(`Se han quitado ${droppedLeads} referencias de líder a unidades que no existen en el dataset.`);

    const sizeNames = { 1000: 'Incursion', 2000: 'Strike Force', 3000: 'Onslaught' };
    const definition = {
      Features: 'All',
      Factions: factions,
      CoreAbilities: clone(style.CoreAbilities || []),
      WeaponAbilities: clone(style.WeaponAbilities || []),
      CoreStratagems: clone(style.CoreStratagems || []),
      BattleSizeDefinitions: (style.BattleSizeDefinitions || []).map(b => ({ Name: b.Name || sizeNames[b.PointsTotal] || `${b.PointsTotal} points`, PointsTotal: b.PointsTotal, DetachmentPoints: b.DetachmentPoints | 0, EnhancementLimit: b.EnhancementLimit | 0, UnitLimit: b.UnitLimit | 0 })),
      CategoryKeywords: CATEGORIES.filter(([k]) => rosters.some(r => r.roster.Units.some(u => u.Keywords.includes(k)))).map(([Keyword, CategoryDisplayName]) => ({ Keyword, CategoryDisplayName })),
    };

    const now = opts.now || new Date();
    const build = versionBuild(now, opts.minBuild);
    const info = { Id: DATASET_ID, Version: `1.3.${build}.0`, DataSetFormatVersion: 1, PublishDate: now.toISOString() };
    const readme = buildReadme({ main, legends: opts.includeLegends ? legends : null, titans, info });
    const result = { info, definition, rosters, readme, log };
    validate(result);
    return result;
  }

  // ---------- validation (port of WarOrgan.Data.BuildDataset rules) ----------
  function validate(res) {
    const { definition, rosters, log } = res;
    const err = m => log.error(m), warn = m => log.warn(m);
    const uniqCheck = (vals, ctx, ci) => { const seen = new Set(); for (const v of vals) { const k = ci ? lower(v) : v; if (seen.has(k)) err(`${ctx}: duplicado "${v}".`); seen.add(k); } };
    uniqCheck(definition.Factions.map(f => f.Name), 'Nombres de facción', true);
    uniqCheck(definition.Factions.map(f => f.FactionKeyword), 'Keywords de facción', true);
    uniqCheck(rosters.map(r => r.file), 'Ficheros de roster', true);
    for (const f of definition.Factions) {
      if (!/^#[0-9a-fA-F]{6}$/.test(f.MainColor) || !/^#[0-9a-fA-F]{6}$/.test(f.DarkColor)) err(`${f.Name}: color no válido.`);
      const main = rosters.filter(r => r.file === `${f.Name}.json`);
      if (main.length !== 1) err(`${f.Name}: debe haber exactamente un roster principal (hay ${main.length}).`);
      const kws = new Set([f.FactionKeyword, ...(f.AdditionalFactionKeywords || [])]);
      for (const r of rosters.filter(r => r.roster.Name === f.Name)) {
        for (const d of r.roster.Detachments) for (const k of d.AdditionalFactionKeywords || []) kws.add(k);
        for (const u of r.roster.Units) if (!u.FactionKeywords.some(k => kws.has(k))) err(`${r.roster.Name}.${u.Id}: unidad inalcanzable con las keywords de la facción.`);
      }
    }
    // categories: without them every unit ends up under "Other"
    const catKws = definition.CategoryKeywords.map(c => c.Keyword);
    for (const k of ['Epic Hero', 'Character', 'Battleline', 'Infantry', 'Vehicle']) if (!catKws.includes(k)) err(`Falta la categoría '${k}'.`);
    uniqCheck(catKws, 'Categorías', true);
    const uncategorised = rosters.flatMap(r => r.roster.Units.filter(u => !u.Keywords.some(k => catKws.includes(k))).map(u => `${r.roster.Name}.${u.Id}`));
    if (uncategorised.length) (uncategorised.length > 50 ? err : log.info)(`Unidades en "Other" (${uncategorised.length}): ${uncategorised.slice(0, 10).join(', ')}`);
    for (const r of rosters) if (!definition.Factions.some(f => f.Name === r.roster.Name)) err(`Roster '${r.roster.Name}' no registrado en la definición.`);
    const fileNames = new Set(rosters.map(r => r.file.replace(/\.json$/, '')));
    const detNames = new Set(rosters.flatMap(r => r.roster.Detachments.map(d => d.Name)));
    const rosterNameFor = kw => (definition.Factions.find(f => lower(f.FactionKeyword) === lower(kw)) || definition.Factions.find(f => lower(f.Name) === lower(kw)) || { Name: kw }).Name;
    for (const a of definition.Factions.flatMap(f => f.Allies || [])) {
      if (!fileNames.has(rosterNameFor(a.FactionKeyword))) err(`Aliado desconocido '${a.FactionKeyword}'.`);
      for (const d of a.AllowedDetachments || []) if (!detNames.has(d)) err(`Destacamento de aliado desconocido '${d}'.`);
    }
    const coreRx = definition.CoreAbilities.map(a => new RegExp(a.Regex, 'i'));
    const weapRx = definition.WeaponAbilities.map(a => { try { return new RegExp(a.Regex, 'i'); } catch { return null; } }).filter(Boolean);
    const allIds = new Set(rosters.flatMap(r => r.roster.Units.map(u => u.Id)));
    const missingCore = new Map(), missingWeap = new Map();
    const small = [];
    for (const { roster } of rosters) {
      uniqCheck(roster.Units.map(u => u.Id), `${roster.Name} unidades`);
      for (const u of roster.Units) {
        const ctx = `${roster.Name}.${u.Id}`;
        // points
        if (!u.Points.length) err(`${ctx}: sin puntos.`);
        if (u.Points.some(p => p.Cost < 0 || p.ModelCount <= 0 || (p.UnitCount != null && p.UnitCount <= 0))) err(`${ctx}: puntos no válidos.`);
        if (u.Points.some(p => p.UnitCount != null) && u.Points.some(p => p.UnitCount == null)) err(`${ctx}: UnitCount mezclado.`);
        const mc = u.UnitComposition.ModelCompositions;
        uniqCheck(mc.map(m => m.ModelName), `${ctx} modelos`);
        if (!mc.length) err(`${ctx}: sin modelos.`);
        const inSize = mc.filter(m => m.UpgradeCost == null);
        const start = inSize.reduce((a, m) => a + Math.max(m.Limit.Min, m.Wargear[0].Models || 0), 0);
        const smallest = Math.min(...u.Points.map(p => p.ModelCount));
        if (start < 1 || (start === 1 && smallest > 1 && inSize.length > 1)) small.push(`${ctx} (${start}/${smallest})`);
        for (const m of mc) {
          if (m.Limit && (m.Limit.Min < 0 || m.Limit.Max < m.Limit.Min)) err(`${ctx}.${m.ModelName}: límites no válidos.`);
          for (const k of m.Keywords) if (ciIncludes(u.Keywords, k)) err(`${ctx}.${m.ModelName}: keyword de modelo repetida '${k}'.`);
          if (m.Wargear.length > 1 && m.Wargear.some(w => w.Options.length)) err(`${ctx}.${m.ModelName}: varios sets de equipo.`);
        }
        // statlines
        if (!u.StatLines.length) err(`${ctx}: sin perfiles.`);
        uniqCheck(u.StatLines.map(s => s.StatName), `${ctx} perfiles`);
        const matched = new Set();
        for (const m of mc) { const s = u.StatLines.find(x => x.StatName === m.StatlineRef); if (!s) err(`${ctx}.${m.ModelName}: StatlineRef desconocido.`); else matched.add(s); }
        for (const s of u.StatLines) { if (!matched.has(s)) err(`${ctx}: perfil sin usar '${s.StatName}'.`); if (s.Stats.some(x => !String(x.Value || '').trim())) err(`${ctx}: estadística vacía.`); }
        // weapons & wargear
        uniqCheck(u.Weapons.map(w => w.Id), `${ctx} sets de armas`);
        const weapons = u.Weapons.flatMap(w => w.Weapons);
        const weaponIds = new Set(weapons.map(w => w.Id));
        const defs = u.UnitComposition.WargearDefinitions;
        uniqCheck(defs.map(d => d.Key), `${ctx} definiciones de equipo`);
        const known = new Set([...weaponIds, ...defs.map(d => d.Key)]);
        const abilityTitles = new Set(u.UnitAbilities.concat(u.Infos, (u.SpecialAbility && u.SpecialAbility.Sections) || []).map(a => a.Title));
        for (const d of defs) {
          for (const g of d.GrantsWeapons || []) if (!weaponIds.has(g)) err(`${ctx}: '${d.Key}' da un arma desconocida '${g}'.`);
          for (const g of d.GrantsAbilities || []) if (!abilityTitles.has(g)) err(`${ctx}: '${d.Key}' da una habilidad desconocida '${g}'.`);
        }
        const selectable = new Set();
        for (const m of mc) for (const w of m.Wargear) {
          for (const i of w.InitialWargear) { selectable.add(i); if (!known.has(i)) err(`${ctx}.${m.ModelName}: equipo inicial desconocido '${i}'.`); }
          for (const o of w.Options) {
            if (!o.Options.length || o.Max <= 0 || o.PerXModels <= 0) err(`${ctx}: opción de equipo vacía o no válida.`);
            for (const i of o.Replaces || []) if (!known.has(i)) err(`${ctx}.${m.ModelName}: reemplaza algo desconocido '${i}'.`);
            const seen = new Set();
            for (const c of o.Options) {
              if (!c.Items.length) err(`${ctx}.${m.ModelName}: elección vacía.`);
              for (const i of c.Items) { selectable.add(i); if (!known.has(i)) err(`${ctx}.${m.ModelName}: equipo desconocido '${i}'.`); }
              const key = [...c.Items].sort().join('\u001f');
              if (seen.has(key)) err(`${ctx}.${m.ModelName}: elecciones duplicadas.`);
              seen.add(key);
            }
          }
          // CheckForMatchingOptions
          for (let i = 0; i < w.Options.length; i++) for (let j = i + 1; j < w.Options.length; j++) {
            const a = w.Options[i], b = w.Options[j];
            if (!a.Replaces) continue;
            const sameRep = JSON.stringify([...(a.Replaces || [])].sort()) === JSON.stringify([...(b.Replaces || [])].sort());
            if (!sameRep || JSON.stringify(a) === JSON.stringify(b)) continue;
            if (a.Options.some(c => b.Options.some(cc => JSON.stringify([...c.Items].sort()) === JSON.stringify([...cc.Items].sort())))) err(`${ctx}: opciones de equipo que se solapan.`);
          }
        }
        for (const d of defs) if (selectable.has(d.Key)) for (const g of d.GrantsWeapons || []) selectable.add(g);
        for (const w of weapons) if (w.Flags !== 'NeverFilter' && !selectable.has(w.Id)) err(`${ctx}: arma no seleccionable '${w.Id}'.`);
        for (const w of weapons) if (!w.Id || w.Id !== w.Id.trim()) err(`${ctx}: id de arma no válido.`);
        // leader
        if (u.LeaderInfo) {
          for (const n of u.LeaderInfo.UnitNames) if (!allIds.has(n)) err(`${ctx}: líder de unidad desconocida '${n}'.`);
          for (const a of u.LeaderInfo.Abilities || []) if (!abilityTitles.has(a.AbilityId)) err(`${ctx}: habilidad de líder desconocida '${a.AbilityId}'.`);
        }
        // reg abilities (warnings: the app only uses them for pop-up descriptions)
        for (const c of u.CoreAbilities) if (!coreRx.some(r => r.test(c))) missingCore.set(c, (missingCore.get(c) || 0) + 1);
        for (const w of weapons) for (const k of String(w.Keywords || '').split(',').map(s => s.trim()).filter(Boolean)) if (!weapRx.some(r => r.test(k.replace(/^\[|\]$/g, '')))) missingWeap.set(k, (missingWeap.get(k) || 0) + 1);
      }
    }
    if (small.length) warn(`Unidades que empiezan con menos miniaturas de las mínimas (${small.length}): ${small.slice(0, 20).join(', ')}`);
    if (missingCore.size) warn(`Habilidades básicas sin descripción (${missingCore.size}): ${[...missingCore.keys()].slice(0, 25).join(', ')}${missingCore.size > 25 ? '…' : ''}`);
    if (missingWeap.size) warn(`Habilidades de arma sin descripción (${missingWeap.size}): ${[...missingWeap.keys()].slice(0, 25).join(', ')}${missingWeap.size > 25 ? '…' : ''}`);
    res.missing = { core: [...missingCore.keys()], weapon: [...missingWeap.keys()] };
    log.info(`Validados ${rosters.length} rosters y ${rosters.reduce((a, r) => a + r.roster.Units.length, 0)} unidades.`);
  }

  // ---------- output files ----------
  function toFiles(res) {
    const enc = obj => JSON.stringify(obj, null, 2);
    const files = [
      { name: 'DataSetInfo.json', text: enc(res.info) },
      { name: 'DataSetDefinition.json', text: enc(res.definition) },
      ...res.rosters.map(r => ({ name: r.file, text: enc(r.roster) })),
      { name: 'README.md', text: res.readme },
    ];
    return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  // ---------- zip writer (deflate via CompressionStream when available) ----------
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    const cs = new CompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(cs);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function makeZip(files) {
    const te = new TextEncoder();
    const chunks = [], central = [];
    let offset = 0;
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = te.encode(f.name);
      const data = typeof f.text === 'string' ? te.encode(f.text) : f.bytes;
      const crc = crc32(data);
      const comp = await deflateRaw(data);
      const method = comp && comp.length < data.length ? 8 : 0;
      const body = method === 8 ? comp : data;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, method, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true); local.setUint32(18, body.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      chunks.push(new Uint8Array(local.buffer), name, body);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, method, true); cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, body.length, true); cen.setUint32(24, data.length, true);
      cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + body.length;
    }
    const cenSize = central.reduce((a, c) => a + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  root.IronbuiltToWarOrgan = { convert, validate, toFiles, makeZip, versionBuild, DATASET_ID, _internal: { clean, parseBase, convertUnit, buildPlan } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
