// Plays the same fights in the website's engine (JavaScript) and the addon's (Lua) and compares them: DPS, and for every
// damage source the damage, hits, crits and misses, plus mana left, mana spent, echoes, swings and blocked casts.
//   node check-ret-engine.js          a quick run
//   node check-ret-engine.js full     more fights per setup
// A changed fight rule on the website has to be carried into RetSim/Sim.lua or Engine.lua by hand; this fails until it is.
const fs = require('fs'), path = require('path');
const { newLua } = require('./lua-host');
const { toLua } = require('./lua-ser');
const JS = require('./ret-js-engine');
const FIGHTS = process.argv[2] === 'full' ? 200 : 25;

const lua = newLua();
for (const f of ['Engine.lua', 'Sim.lua']) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'RetSim', f), 'utf8');
  if (src.includes(']=====]')) throw new Error(f + ' contains the long-bracket terminator used to load it');
  lua.run('return HOST.load([=====[' + src + ']=====], "@' + f + '")', '=load ' + f);
}
// one fight in Lua, written out as "key=value" lines with every digit (%.17g)
lua.run(`
function CHECK(v, ranks, modeKey, seed)
  local RS = RSX
  RS.applyTalents(v, ranks)
  if v.procDefs then v.procs = RS.procList(v.procDefs, v.procPPM) end
  local c = RS.derive(v)
  local r = RS.simulateOnce(c, RS.resolveMode(modeKey, v.wSpeed), seed)
  local out = { string.format('dps=%.17g', r.dps), string.format('mana=%.17g', r.mana), string.format('manaUsed=%.17g', r.manaUsed),
    'echoes=' .. r.echoes, 'swings=' .. r.swings, 'blocked=' .. r.blocked }
  local names = {}
  for k in pairs(r.S) do names[#names + 1] = k end
  table.sort(names)
  for _, k in ipairs(names) do local s = r.S[k]; out[#out + 1] = string.format('S|%s=%.17g|%d|%d|%d', k, s.dmg, s.n, s.crit, s.miss) end
  return table.concat(out, '\\n')
end`, '=check');

function jsFight(v0, ranks, modeKey, seed) {
  const v = JS.applyTalents(ranks, Object.assign({}, v0));
  if (v.procDefs) v.procs = JS.procList(v.procDefs, v.procPPM);
  const c = JS.derive(v);
  const r = JS.simulate(c, JS.resolveMode(modeKey, v.wSpeed), seed, false);
  const out = { dps: r.dps, mana: r.mana, manaUsed: r.manaUsed, echoes: r.echoes, swings: r.swings, blocked: r.blocked, S: r.S };
  return out;
}
function luaFight(v0, ranks, modeKey, seed) {
  const txt = lua.run('return CHECK(' + toLua(v0) + ', ' + toLua(ranks) + ', ' + JSON.stringify(modeKey) + ', ' + seed + ')', '=fight');
  const out = { S: {} };
  for (const line of txt.split('\n')) {
    if (line.startsWith('S|')) { const [name, rest] = line.slice(2).split('='); const p = rest.split('|'); out.S[name] = { dmg: +p[0], n: +p[1], crit: +p[2], miss: +p[3] }; }
    else { const [k, x] = line.split('='); out[k] = +x; }
  }
  return out;
}

// setups: the page's defaults with one thing changed at a time, the way gear, buffs and settings change them on the page
const D = JS.defaults();
const P = JS.PRESETS;
const with_ = o => Object.assign({}, D, o);
const SETUPS = [
  ['defaults, raid talents', D, P.raid],
  ['defaults, Unsealed Wrath talents', D, P.ws],
  ['defaults, shock talents', D, P.shock],
  ['no talents', D, {}],
  ['geared: slow weapon', with_({ str: 300, apGear: 180, sp: 60, crit: 12, hit: 6, exp: 2, int: 120, mana: 3400, wMin: 187, wMax: 281, wSpeed: 3.8 }), P.ws],
  ['geared: fast weapon, Blade of Hanna, haste', with_({ str: 240, apGear: 90, sp: 260, holyOnly: 40, crit: 9, hit: 4, int: 210, mana: 4800, wMin: 96, wMax: 145, wSpeed: 2.0, hanna: true, haste: 3, judgeMult: 1.04 }), P.ws],
  ['medium weapon', with_({ str: 260, apGear: 60, wMin: 131, wMax: 197, wSpeed: 3.2, crit: 8 }), P.ws],
  ['no buffs or debuffs', with_({ kings: false, might: false, battleShout: false, lotp: false, wfTotem: false, soe: false, goa: false, motw: false, arcInt: false, moonkin: false, bow: false, manaSpring: false, sunder: false, faerieFire: false, cor: false, jow: false }), P.ws],
  ['every extra: chili, sapper, tide, Arthas, Elements, external Crusader', with_({ chili: true, sapper: true, manaTide: true, arthas: true, coe: true, jotcExt: true, opener: false, sp: 180 }), P.ws],
  ['undead target, three targets, swap first', with_({ undead: true, targets: 3, swapFirst: true }), P.ws],
  ['dwarf, no opener, no Hammer of Wrath', with_({ race: 'dwarf', str: 107, int: 69, crit: 3.79, mana: 2267, opener: false, useHoW: false }), P.raid],
  ['undead player, long fight, no potions', with_({ race: 'undead', str: 104, int: 68, crit: 3.89, mana: 2252, fight: 420, potions: false, runes: false }), P.raid],
  ['short fight, high armor, low mana', with_({ fight: 45, bossArmor: 5200, mana: 900, mp5: 0, consMinPct: 80 }), P.ws],
  // "Chance on hit" effects of items, as the page hands them to the fight (PROCS on the page)
  ['procs: Strength buff, and a fire hit that burns on', with_({ procDefs: [{ n: 'Destiny', ppm: 1.2, buff: { str: 200, dur: 12 }, tx: '+200 Strength' }, { n: 'Taran Icebreaker', ppm: 2, dd: [270, 330, 'fire'], dot: [25, 2, 4, 'fire'] }], coe: true, wSpeed: 3.6 }), P.ws],
  ['procs: haste and Attack Power, armor off, physical hit with execute', with_({ procDefs: [{ n: 'Ragehammer', ppm: 1.5, buff: { ap: 102, haste: 6, dur: 15 }, tx: 'x' }, { n: 'Sunderer', ppm: 2, armor: [300, 20], tx: 'x' }, { n: 'Doomsaw', ppm: 1, dd: [373, 523, 'phys'], exec: [25, 1.5] }], haste: 2 }), P.ws],
  ['procs: one of several outcomes, spell casts, Judgement mana, an extra attack, no set rate', with_({ procDefs: [{ n: 'Shahram', ppm: 3, alt: [{ w: 3, s: 'Flames', dd: [90, 160, 'fire'], aoe: 99, nc: true }, { w: 3, s: 'Will', buff: { all: 50, dur: 20 }, tx: 'x' }, { w: 1, s: 'Blessing', mana: 200 }, { w: 3 }] }, { n: 'Emblem', pct: 10, on: 'cast', buff: { sp: 35, dur: 10 }, tx: 'x' }, { n: 'Soulforge', ppm: 2, on: 'white wf cast', buff: { sp: 65, dur: 10 }, tx: 'x' }, { n: 'Eternal Justice', pct: 20, on: 'judge', mana: 100 }, { n: 'Hand of Justice', pct: 4, on: 'white wf hs', extra: true }, { n: 'Caer Darrow', pct: 100, on: 'white wf hs', dd: [22, 33, 'frost'] }, { n: 'Unknown rate', dd: [100, 152, 'nature'] }], undead: true, procPPM: 1.3, mana: 1500 }), P.ws],
  ['on-use effects and a combat potion: crit until a crit, hits counted, stacks, mana, shared cooldown', with_({ procDefs: [{ n: 'Analyzer', use: { cd: 60, g: 't', lock: 20 }, buff: { crit: 5, dur: 20, tillCrit: true }, tx: 'x' }, { n: 'Delivery Bot', use: { cd: 45, g: 't', lock: 20 }, after: [6, 8], afterDur: 20, dd: [467, 467, 'fire'] }, { n: 'Talisman', use: { cd: 60, g: 't', lock: 20 }, buff: { dur: 20 }, stack: { sp: 40, max: 5 }, tx: 'x' }, { n: 'Burst', use: { cd: 40, g: 'm', lock: 10 }, buff: { cost: 150, dur: 10 }, tx: 'x' }, { n: 'Sigil', use: { cd: 30, need: 400 }, mana: 400 }, { n: 'Eye', use: { cd: 50 }, buff: { spellHit: 7, agi: 33, dur: 20 }, tx: 'x' }, { n: 'Helm', use: { cd: 35 }, dd: [286, 376, 'fire'], dot: [33, 2, 4, 'fire'] }, { n: 'Pathcarver', use: { cd: 70 }, dd: [607, 607, 'physical'] }], combatPot: 'frenzy', potions: false, undead: true, mana: 1800 }), P.ws],
  ['Libram of Fervor, raid talents: white hits keep the Judgement up', with_({ jotcLibram: 33, sp: 120 }), P.raid],
  ['Libram of Fervor with another paladin\x27s Judgement: no bonus', with_({ jotcLibram: 33, jotcExt: true, opener: false }), P.ws],
  ['another paladin\x27s Judgement with their Libram of Fervor: 33 more', with_({ jotcExt: true, jotcExtFervor: true, opener: false, sp: 90 }), P.ws],
  ['a weapon oil whose hit takes spell damage, part of it Holy-only (Shadow Oil)', with_({ procDefs: [{ n: 'Shadow Oil', pct: 15, icd: 10, on: 'white wf hs soc', dd: [63, 72, 'shadow'], spc: 0.56 }], sp: 190, holyOnly: 40 }), P.ws],
  ['a spellblasting potion alone', with_({ combatPot: 'spellblast', potions: false, fight: 200 }), P.shock],
  ['procs: bleed, shadow dot, delayed hit, crit buff, three targets', with_({ procDefs: [{ n: 'Gatorbite Axe', ppm: 2, dot: [30, 1, 7, 'bleed'] }, { n: 'Frightskull Shaft', ppm: 3, dot: [15, 2, 7, 'shadow'] }, { n: 'Sul', ppm: 2, dd: [95, 223, 'shadow'], late: [159, 5, 'shadow'] }, { n: 'Darkspear', ppm: 1, pct: 5, icd: 60, buff: { crit: 4, dur: 20 }, tx: 'x' }, { n: 'Barovian', ppm: 1.9, dot: [49, 1, 5, 'shadow'], sure: true }, { n: 'Needler', ppm: 3, dd: [75, 75, 'phys'] }, { n: 'Flame Wrath', ppm: 1, dd: [133, 175, 'fire'], aoe: 99 }, { n: 'Thunderstrike', ppm: 1, dd: [150, 250, 'nature'], aoe: 3, chain: 0.7 }], targets: 3, hanna: true }), P.raid],
];
const MODES = ['auto', 'socSor', 'sorSoc', 'sorFury', 'socOnly', 'sorOnly', 'shock'];

let fights = 0, bad = 0; const problems = [];
const same = (a, b) => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
for (const [name, v, ranks] of SETUPS) {
  for (const mode of MODES) {
    for (let j = 0; j < FIGHTS; j++) {
      const seed = 1337 * 7919 + j * 104729 + MODES.indexOf(mode) * 17;
      const a = jsFight(v, ranks, mode, seed), b = luaFight(v, ranks, mode, seed);
      fights++;
      const diffs = [];
      for (const k of ['dps', 'mana', 'manaUsed', 'echoes', 'swings', 'blocked']) if (!same(a[k], b[k])) diffs.push(k + ' ' + a[k] + ' / ' + b[k]);
      const keys = new Set(Object.keys(a.S).concat(Object.keys(b.S)));
      for (const k of keys) {
        const x = a.S[k], y = b.S[k];
        if (!x || !y) { diffs.push(k + ' only in ' + (x ? 'website' : 'addon')); continue; }
        if (!same(x.dmg, y.dmg) || x.n !== y.n || x.crit !== y.crit || x.miss !== y.miss) diffs.push(k + ' ' + [x.dmg, x.n, x.crit, x.miss].join(',') + ' / ' + [y.dmg, y.n, y.crit, y.miss].join(','));
      }
      if (diffs.length) { bad++; if (problems.length < 8) problems.push(name + ' | ' + mode + ' | seed ' + seed + ': ' + diffs.slice(0, 3).join('; ')); }
    }
  }
}
console.log('website engine: ' + path.relative(process.cwd(), JS.file));
console.log(fights + ' fights compared (' + SETUPS.length + ' setups x ' + MODES.length + ' rotations x ' + FIGHTS + ' seeds): ' + (bad ? bad + ' DIFFER' : 'all identical'));
for (const p of problems) console.log('  ' + p);
console.log(lua.limits());
process.exit(bad ? 1 : 0);
