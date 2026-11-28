// Planning à rebours d'une assiette de raclette.
// Toutes les heures sont en millisecondes (Date.now()), les durées en secondes.

export const DEFAULT_SETTINGS = {
  poelons: 8,
  rythme: 'cool', // 'cool' : on attend que tu relances ; 'gourmand' : on te propose la suivante tout de suite
  voix: true,
  auto: true, // calibrage automatique des temps de fonte
  tolerance: 15, // secondes autour de l'heure cible pour un « poêlon parfait »
  fromages: [
    { id: 'nature', name: 'Raclette nature', sec: 240 },
    { id: 'fume', name: 'Fromage fumé', sec: 270 },
    { id: 'poivre', name: 'Au poivre', sec: 240 },
    { id: 'chevre', name: 'Chèvre', sec: 180 },
  ],
  viandeSec: 180, // viande à chauffer sur la plaque
  retourner: true, // annonce à mi-cuisson pour retourner la viande
  patateLead: 60, // éplucher la patate X s avant la fin
  charcutLead: 30, // servir la charcuterie X s avant la fin
};

const S = 1000;

/**
 * Crée le planning d'une assiette.
 * Le moment où tout est prêt (target) est calé sur l'étape la plus longue,
 * qui démarre tout de suite ; les autres sont placées à rebours.
 */
export function createPlan({ now, fromage, viande = false, patate = true, charcut = true, settings }) {
  const steps = [
    { key: 'fromage', label: 'Pose ton fromage', short: 'Fromage', dur: fromage.sec, cooking: true },
  ];
  if (viande) steps.push({ key: 'viande', label: 'Mets ta viande sur la plaque', short: 'Viande', dur: settings.viandeSec, cooking: true });
  if (viande && settings.retourner !== false) steps.push({ key: 'retourne', label: 'Retourne ta viande', short: 'Retourner', dur: Math.round(settings.viandeSec / 2), cooking: false, half: 'viande' });
  if (patate) steps.push({ key: 'patate', label: 'Épluche ta patate', short: 'Patate', dur: settings.patateLead, cooking: false });
  if (charcut) steps.push({ key: 'charcut', label: 'Sers ta charcuterie', short: 'Charcuterie', dur: settings.charcutLead, cooking: false });

  const longest = Math.max(...steps.map((s) => s.dur));
  const plan = {
    fromageId: fromage.id,
    fromageName: fromage.name,
    viande,
    createdAt: now,
    base: now + longest * S,
    extra: 0, // secondes ajoutées avec « pas encore fondu »
    target: 0,
    steps: steps.map((s) => ({ ...s, at: 0, doneAt: null })),
    servedAt: null,
  };
  return recompute(plan, now);
}

/**
 * Recalcule l'heure cible et les heures des étapes.
 * - une cuisson posée en retard repousse l'heure cible ;
 * - une cuisson pas encore posée et en retard la repousse aussi (on reste honnête) ;
 * - une cuisson posée en avance l'avance ;
 * - les gestes d'assiette (patate, charcuterie) suivent toujours l'heure cible.
 */
export function recompute(plan, now) {
  let target = -Infinity;
  for (const s of plan.steps) {
    if (!s.cooking) continue;
    const candidate = s.doneAt != null ? s.doneAt + s.dur * S : Math.max(plan.base, now + s.dur * S);
    target = Math.max(target, candidate);
  }
  target += plan.extra * S;
  plan.target = target;
  for (const s of plan.steps) {
    if (s.doneAt == null) s.at = target - s.dur * S;
  }
  // « Retourne ta viande » : à mi-cuisson de la viande, à partir du moment où elle a été posée.
  for (const s of plan.steps) {
    if (!s.half || s.doneAt != null) continue;
    const base = plan.steps.find((x) => x.key === s.half);
    if (base) s.at = (base.doneAt != null ? base.doneAt : base.at) + (base.dur * S) / 2;
  }
  return plan;
}

export function stepStatus(step, now) {
  if (step.doneAt != null) return 'done';
  if (now >= step.at) return 'due';
  if (step.at - now <= 10 * S) return 'soon';
  return 'pending';
}

/** Étapes restantes, de la plus proche à la plus lointaine. */
export function pendingSteps(plan) {
  return plan.steps.filter((s) => s.doneAt == null).sort((a, b) => a.at - b.at);
}

/** Phase de l'assiette : 'steps' tant qu'il reste des gestes, 'cooking' en attente, 'ready' quand c'est prêt. */
export function phase(plan, now) {
  if (plan.servedAt != null) return 'served';
  if (now >= plan.target) return 'ready';
  return pendingSteps(plan).length ? 'steps' : 'cooking';
}

export function markStep(plan, key, now) {
  const s = plan.steps.find((x) => x.key === key);
  if (s && s.doneAt == null) {
    s.doneAt = now;
    s.lateBy = Math.max(0, Math.round((now - s.at) / S));
  }
  return recompute(plan, now);
}

/** « Pas encore fondu » : on rajoute du temps à cette assiette. */
export function extend(plan, sec, now) {
  plan.extra += sec;
  plan.extended = (plan.extended || 0) + sec;
  return recompute(plan, now);
}

/**
 * Le convive sort son poêlon.
 * delta > 0 : en retard, < 0 : en avance (en secondes).
 */
export function serve(plan, now, tolerance) {
  // Les gestes non faits sont considérés comme faits au service.
  for (const s of plan.steps) if (s.doneAt == null) s.doneAt = now;
  plan.servedAt = now;
  const delta = Math.round((now - plan.target) / S);
  return {
    delta,
    perfect: Math.abs(delta) <= tolerance,
    early: delta < -tolerance,
    burnt: delta > 60,
  };
}

/**
 * Calibrage automatique du temps de fonte d'un fromage.
 * On n'apprend que des signaux fiables : un service en avance (c'était prêt plus tôt)
 * ou un « pas encore fondu ». Un service en retard veut juste dire qu'on était distrait.
 */
export function calibrate(currentSec, plan) {
  const f = plan.steps.find((s) => s.key === 'fromage');
  if (!f || f.doneAt == null || plan.servedAt == null) return currentSec;
  const actual = (plan.servedAt - f.doneAt) / S;
  const servedEarly = plan.servedAt < plan.target - 15 * S;
  if (!servedEarly && !plan.extended) return currentSec;
  const next = 0.6 * currentSec + 0.4 * actual;
  return clamp(Math.round(next / 5) * 5, 60, 900);
}

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function fmt(sec) {
  const neg = sec < 0;
  sec = Math.abs(Math.round(sec));
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return (neg ? '-' : '') + m + ':' + String(r).padStart(2, '0');
}
