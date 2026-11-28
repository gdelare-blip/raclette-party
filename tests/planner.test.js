import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, createPlan, markStep, serve, calibrate, phase, pendingSteps, extend, recompute } from '../js/planner.js';
import { newPlayer, onServe, bilan } from '../js/game.js';

const S = 1000;
const T0 = 1_000_000_000;
const settings = DEFAULT_SETTINGS;
const nature = settings.fromages[0]; // 240 s

test("tout est prêt en même temps : planning à rebours", () => {
  const p = createPlan({ now: T0, fromage: nature, viande: true, settings });
  assert.equal(p.target, T0 + 240 * S);
  const at = Object.fromEntries(p.steps.map((s) => [s.key, (s.at - T0) / S]));
  assert.deepEqual(at, { fromage: 0, viande: 60, retourne: 150, patate: 180, charcut: 210 });
  assert.deepEqual(pendingSteps(p).map((s) => s.key), ['fromage', 'viande', 'retourne', 'patate', 'charcut']);
});

test("la viande plus longue que le fromage cale le départ", () => {
  const p = createPlan({ now: T0, fromage: settings.fromages[3], viande: true, settings: { ...settings, viandeSec: 300 } });
  assert.equal(p.target, T0 + 300 * S);
  assert.equal((p.steps.find((s) => s.key === 'fromage').at - T0) / S, 120);
});

test("fromage posé en retard : tout le reste est décalé", () => {
  const p = createPlan({ now: T0, fromage: nature, viande: true, settings });
  markStep(p, 'fromage', T0 + 20 * S);
  assert.equal(p.target, T0 + 260 * S);
  assert.equal((p.steps.find((s) => s.key === 'charcut').at - T0) / S, 230);
});

test("cuisson oubliée : l'heure cible recule en direct", () => {
  const p = createPlan({ now: T0, fromage: nature, viande: true, settings });
  markStep(p, 'fromage', T0);
  recompute(p, T0 + 100 * S); // la viande devait être posée à +60 s
  assert.equal(p.target, T0 + 280 * S);
});

test("phases et service parfait", () => {
  const p = createPlan({ now: T0, fromage: nature, settings });
  assert.equal(phase(p, T0), 'steps');
  markStep(p, 'fromage', T0);
  markStep(p, 'patate', T0 + 180 * S);
  markStep(p, 'charcut', T0 + 210 * S);
  assert.equal(phase(p, T0 + 220 * S), 'cooking');
  assert.equal(phase(p, T0 + 240 * S), 'ready');
  const r = serve(p, T0 + 245 * S, 15);
  assert.equal(r.perfect, true);
  assert.equal(r.delta, 5);
});

test("calibrage : servi en avance → temps raccourci, en retard → inchangé", () => {
  const p = createPlan({ now: T0, fromage: nature, settings });
  markStep(p, 'fromage', T0);
  serve(p, T0 + 180 * S, 15);
  assert.equal(calibrate(240, p), 215);

  const q = createPlan({ now: T0, fromage: nature, settings });
  markStep(q, 'fromage', T0);
  serve(q, T0 + 400 * S, 15);
  assert.equal(calibrate(240, q), 240);
});

test("pas encore fondu : on rallonge et on apprend", () => {
  const p = createPlan({ now: T0, fromage: nature, settings });
  markStep(p, 'fromage', T0);
  extend(p, 30, T0 + 240 * S);
  assert.equal(p.target, T0 + 270 * S);
  serve(p, T0 + 270 * S, 15);
  assert.equal(calibrate(240, p), 250);
});

test("jeu : points, combo, badges, synchro et bilan", () => {
  const table = { players: [newPlayer({ id: 'a', name: 'Greg' }), newPlayer({ id: 'b', name: 'Léa' })], serves: [] };
  const [a, b] = table.players;
  let t = T0;
  for (let i = 0; i < 3; i++) {
    const p = createPlan({ now: t, fromage: settings.fromages[i], settings });
    markStep(p, 'fromage', t);
    const r = serve(p, p.target, 15);
    onServe(table, a, r, p, p.target);
    t = p.target + 600 * S;
  }
  assert.equal(a.combo, 3);
  assert.ok(a.badges.includes('premier'));
  assert.ok(a.badges.includes('gratine'));
  assert.ok(a.badges.includes('tour'));
  assert.equal(a.points, 180);

  const p = createPlan({ now: t, fromage: nature, settings });
  const r = serve(p, p.target + 120 * S, 15);
  const ev = onServe(table, b, r, p, p.target + 120 * S);
  assert.equal(r.burnt, true);
  assert.equal(b.cremes, 1);
  assert.equal(ev.some((e) => e.type === 'synchro'), false);

  const p2 = createPlan({ now: t, fromage: nature, settings });
  const ev2 = onServe(table, a, serve(p2, p.target + 140 * S, 15), p2, p.target + 140 * S);
  assert.equal(ev2.some((e) => e.type === 'synchro'), true);
  assert.ok(b.badges.includes('synchro'));

  const bl = bilan(a, table);
  assert.equal(bl.rank, 1);
  assert.equal(bl.poelons, 4);
  assert.equal(bl.title, 'le Maître du gratiné');
});

test("retourne ta viande : à mi-cuisson, même si la viande est posée en retard ou en avance", () => {
  const p = createPlan({ now: T0, fromage: nature, viande: true, settings });
  const r = () => (p.steps.find((s) => s.key === 'retourne').at - T0) / S;
  assert.equal(r(), 150);
  markStep(p, 'fromage', T0);
  markStep(p, 'viande', T0 + 80 * S); // 20 s de retard
  assert.equal(r(), 170);
  const q = createPlan({ now: T0, fromage: nature, viande: true, settings });
  markStep(q, 'viande', T0 + 10 * S); // en avance
  assert.equal((q.steps.find((s) => s.key === 'retourne').at - T0) / S, 100);
  const sans = createPlan({ now: T0, fromage: nature, viande: true, settings: { ...settings, retourner: false } });
  assert.equal(sans.steps.some((s) => s.key === 'retourne'), false);
});
