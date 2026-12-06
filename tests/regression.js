// Runs the forum fixture through the real page scripts (with a stub DOM) and grades each result.
// Usage: node tests/regression.js [dir-with-app]   (defaults to the repository root)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const sets = [['learning set (forum-cases.js)', require('./forum-cases.js')], ['held-out set (forum-cases-heldout.js)', require('./forum-cases-heldout.js')]];

function load() {
  const els = {};
  const el = id => els[id] || (els[id] = {id, value: 'unknown', innerHTML: '', textContent: '', classList: {add() {}, remove() {}, toggle() {}}, addEventListener() {}});
  const ctx = vm.createContext({document: {getElementById: el, createElement: () => ({click() {}})}, console, setTimeout, URL, Blob: function () {}, fetch: async () => { throw new Error('offline'); }});
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  for (const s of scripts) vm.runInContext(fs.readFileSync(path.join(dir, s), 'utf8'), ctx, {filename: s});
  return {ctx, el};
}

const strip = h => h.replace(/<[^>]+>/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

function run(c) {
  const {ctx, el} = load();
  el('error').value = c.text;
  for (const k of ['desktop', 'gateway', 'auth', 'pattern']) el(k).value = (c.ctx && c.ctx[k]) || 'unknown';
  vm.runInContext('analyze()', ctx);
  const h = el('result').innerHTML;
  const title = strip((h.match(/<h2>(.*?)<\/h2>/) || [])[1] || '');
  let layer = strip((h.match(/<small>Probable layer<\/small>(.*?)<\/div>/) || [])[1] || '');
  if (layer === 'Unknown') layer = '';
  const others = [...((h.split('Other signals in the text')[1] || '').matchAll(/<li>[^<]*\(([^)]*(?:\([^)]*\))?[^)]*)\)<\/li>/g))].map(m => strip(m[1]));
  const unknown = !layer || /no confident|unknown until|read the underlying/i.test(title + ' ' + layer) || /no specific cause was recognised/i.test(h);
  return {title, layer, others, unknown, text: strip(h)};
}

function grade(c, r) {
  const e = c.expect;
  if ((e.misleadAny || []).some(l => l === r.layer || r.others.includes(l))) return 'misleading';
  if ((e.misleadTop || []).includes(r.layer)) return 'misleading';
  if (e.full.includes(r.layer)) return (!e.say || e.say.test(r.text)) && !(e.not && e.not.test(r.text)) ? 'full' : 'partial';
  if ((e.partial || []).includes(r.layer)) return 'partial';
  if (r.unknown) return 'none';
  return 'misleading';
}

let failed = false;
for (const [name, cases] of sets) {
  const tally = {full: 0, partial: 0, none: 0, misleading: 0};
  console.log(`\n== ${name} ==`);
  for (const c of cases) {
    const r = run(c), g = grade(c, r);
    tally[g]++;
    console.log(`${c.id.padEnd(8)} ${g.padEnd(10)} ${r.title} [${r.layer || '-'}]${r.others.length ? ' + ' + r.others.join('; ') : ''}`);
  }
  console.log(`${cases.length} cases: ${tally.full} full, ${tally.partial} partial, ${tally.none} none, ${tally.misleading} misleading` +
    ` (at least partly right: ${tally.full + tally.partial}/${cases.length})`);
  if (tally.misleading > 0) failed = true;
}
if (failed && process.env.NO_MISLEADING) process.exitCode = 1;
