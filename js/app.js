import {
  DEFAULT_SETTINGS, createPlan, recompute, stepStatus, pendingSteps, phase,
  markStep, extend, serve, calibrate, clamp, fmt,
} from './planner.js';
import { newPlayer, onServe, ranking, bilan, shareText, BADGES } from './game.js';
import { speak, beep, unlockAudio } from './voice.js';

const STORE_KEY = 'raclette-party-v1';
const COLORS = ['#FFC93C', '#F49A6B', '#9ACD7C', '#7FB2E5', '#B99AE0', '#F2A3C2', '#6FCFC0', '#E7D3B0'];
const S = 1000;

// ---------------------------------------------------------------- État

function freshTable() {
  return { players: [], serves: [], firstServeDone: false, synchroAt: null, startedAt: null, endedAt: null };
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY));
    if (raw && raw.settings && raw.table) {
      raw.settings = { ...structuredClone(DEFAULT_SETTINGS), ...raw.settings };
      return raw;
    }
  } catch { /* stockage indisponible ou abîmé */ }
  return { view: 'setup', settings: structuredClone(DEFAULT_SETTINGS), table: freshTable() };
}

const state = load();
let modal = null; // { type: 'launch', playerId, sel } | { type: 'end' } | { type: 'reset' }
let draftColor = null;
const announced = new Set();

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ view: state.view, settings: state.settings, table: state.table }));
  } catch { /* plein ou privé : on continue sans */ }
}

// ---------------------------------------------------------------- Utilitaires

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hhmm = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const player = (id) => state.table.players.find((p) => p.id === id);
const fromage = (id) => state.settings.fromages.find((f) => f.id === id) || state.settings.fromages[0];
const fromageNames = () => Object.fromEntries(state.settings.fromages.map((f) => [f.id, f.name]));
const activePlans = () => state.table.players.filter((p) => p.plan && p.plan.servedAt == null);
const freePoelons = () => state.settings.poelons - activePlans().length;
const initial = (name) => esc((name.trim()[0] || '?').toUpperCase());

function nextColor() {
  const used = state.table.players.map((p) => p.color);
  return COLORS.find((c) => !used.includes(c)) || COLORS[state.table.players.length % COLORS.length];
}

function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function announce(text, kind) {
  beep(kind);
  if (state.settings.voix) speak(text);
}

const ICON = {
  voice: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  mute: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M17 9l4 6M21 9l-4 6"/></svg>',
  gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>',
  people: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M3 19c0-3 2-5 5-5s5 2 5 5M13 19c0-3 1-5 3-5s5 2 5 5"/></svg>',
  back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
};

// ---------------------------------------------------------------- Vues

function viewSetup() {
  const t = state.table;
  const started = !!t.startedAt;
  draftColor = draftColor && !t.players.some((p) => p.color === draftColor) ? draftColor : nextColor();
  const s = state.settings;
  return `
  <div class="page">
    <div class="hero">
      <h1>On se fait une raclette ?</h1>
      <span style="font-weight:700">Ajoute les convives, pose la tablette au milieu de la table : elle s'occupe du timing pour que fromage, viande, patate et charcuterie arrivent ensemble dans l'assiette.</span>
    </div>

    <section class="card" aria-labelledby="h-tablee">
      <h2 id="h-tablee">Autour de la table</h2>
      ${t.players.length ? t.players.map((p) => `
        <div class="player-line">
          <span class="avatar" style="background:${p.color}">${initial(p.name)}</span>
          <strong class="grow">${esc(p.name)}</strong>
          <button class="btn" data-act="remove-player" data-id="${p.id}" ${p.plan && p.plan.servedAt == null ? 'disabled' : ''} aria-label="Retirer ${esc(p.name)}">Retirer</button>
        </div>`).join('') : '<span class="muted">Personne pour l’instant.</span>'}
      <form class="field" data-form="add-player" autocomplete="off">
        <label for="pname">Ajouter un convive</label>
        <div class="row">
          <input id="pname" class="input grow" maxlength="20" placeholder="Prénom" required>
          <button class="btn btn-dark" type="submit">Ajouter</button>
        </div>
        <div class="swatches" role="group" aria-label="Couleur de son poêlon">
          ${COLORS.map((c) => `<button type="button" class="swatch" style="background:${c}" data-act="pick-color" data-color="${c}" aria-pressed="${c === draftColor}" aria-label="Couleur ${c}"></button>`).join('')}
        </div>
        <span class="small muted">Astuce : une pince de la même couleur sur le manche du poêlon, et chacun reconnaît le sien.</span>
      </form>
    </section>

    <section class="card" aria-labelledby="h-app">
      <h2 id="h-app">L'appareil</h2>
      <div class="time-line">
        <div class="name"><strong>Nombre de poêlons</strong></div>
        <button class="step-btn" data-act="poelons" data-d="-1" aria-label="Un poêlon de moins">−</button>
        <span class="val">${s.poelons}</span>
        <button class="step-btn plus" data-act="poelons" data-d="1" aria-label="Un poêlon de plus">+</button>
      </div>
      <div class="field">
        <span style="font-weight:800;font-size:14px">Rythme</span>
        <div class="seg">
          <button data-act="rythme" data-v="cool" aria-pressed="${s.rythme === 'cool'}">Cool<br><span class="small">on relance quand on veut</span></button>
          <button data-act="rythme" data-v="gourmand" aria-pressed="${s.rythme === 'gourmand'}">Gourmand<br><span class="small">la suivante fond pendant qu'on mange</span></button>
        </div>
      </div>
      <button class="btn btn-ghost" data-act="goto" data-v="reglages">Régler les temps de cuisson</button>
    </section>
  </div>
  <div class="sticky-bottom">
    <button class="btn btn-big btn-primary" data-act="start" ${t.players.length ? '' : 'disabled'}>${started ? 'Retour à la table' : "Allumer l'appareil"}</button>
  </div>`;
}

function timeLine(label, hint, act, id, sec) {
  return `
  <div class="time-line">
    <div class="name"><strong>${label}</strong>${hint ? `<span class="small muted">${hint}</span>` : ''}</div>
    <button class="step-btn" data-act="${act}" data-id="${id}" data-d="-15" aria-label="${label} : moins 15 secondes">−</button>
    <span class="val">${fmt(sec)}</span>
    <button class="step-btn plus" data-act="${act}" data-id="${id}" data-d="15" aria-label="${label} : plus 15 secondes">+</button>
  </div>`;
}

function viewReglages() {
  const s = state.settings;
  return `
  <div class="page">
    <div class="row">
      <button class="btn btn-icon" data-act="goto" data-v="${state.table.startedAt && state.prevView === 'table' ? 'table' : 'setup'}" aria-label="Retour">${ICON.back}</button>
      <h1 class="grow" style="font-size:28px">Réglage des temps</h1>
    </div>

    <section class="card" style="background:var(--vert-clair)">
      <div class="opt">
        <div class="grow"><strong>Calibrage automatique</strong><span class="small">Si tu sors ton poêlon en avance, ou si tu demandes « pas encore fondu », l'appli ajuste le temps de ce fromage.</span></div>
        <button class="toggle" role="switch" aria-checked="${s.auto}" data-act="toggle" data-k="auto" aria-label="Calibrage automatique"></button>
      </div>
      <div class="opt">
        <div class="grow"><strong>Annonces à voix haute</strong><span class="small">« Greg, pose ton fromage ! »</span></div>
        <button class="toggle" role="switch" aria-checked="${s.voix}" data-act="toggle" data-k="voix" aria-label="Annonces à voix haute"></button>
      </div>
    </section>

    <section class="card">
      <h2>Dans le poêlon</h2>
      ${s.fromages.map((f) => `
        <div class="time-line">
          <div class="name">
            <label class="sr-only" for="fn-${f.id}">Nom du fromage</label>
            <input id="fn-${f.id}" class="input" style="min-height:44px;font-size:15px;padding:0 10px" value="${esc(f.name)}" maxlength="24" data-input="fromage-name" data-id="${f.id}">
          </div>
          <button class="step-btn" data-act="fromage-time" data-id="${f.id}" data-d="-15" aria-label="${esc(f.name)} : moins 15 secondes">−</button>
          <span class="val">${fmt(f.sec)}</span>
          <button class="step-btn plus" data-act="fromage-time" data-id="${f.id}" data-d="15" aria-label="${esc(f.name)} : plus 15 secondes">+</button>
          <button class="step-btn" data-act="fromage-remove" data-id="${f.id}" ${s.fromages.length < 2 ? 'disabled' : ''} aria-label="Supprimer ${esc(f.name)}">×</button>
        </div>`).join('')}
      <button class="btn" data-act="fromage-add">+ Ajouter un fromage</button>
    </section>

    <section class="card">
      <h2>Sur la plaque</h2>
      ${timeLine('Viande à chauffer', 'saucisse, viande des Grisons…', 'time', 'viandeSec', s.viandeSec)}
      <div class="opt">
        <div class="grow"><strong>Annonce « retourne ta viande »</strong><span class="small muted">à mi-cuisson, soit au bout de ${fmt(Math.round(s.viandeSec / 2))}</span></div>
        <button class="toggle" role="switch" aria-checked="${s.retourner !== false}" data-act="toggle" data-k="retourner" aria-label="Annonce pour retourner la viande"></button>
      </div>
    </section>

    <section class="card">
      <h2>Dans l'assiette</h2>
      ${timeLine('Éplucher la patate', 'combien de temps avant la fin du poêlon', 'time', 'patateLead', s.patateLead)}
      ${timeLine('Servir la charcuterie', 'combien de temps avant la fin du poêlon', 'time', 'charcutLead', s.charcutLead)}
    </section>

    <section class="card">
      <h2>Le jeu</h2>
      ${timeLine('Tolérance « poêlon parfait »', 'écart accepté autour du moment idéal', 'time', 'tolerance', s.tolerance)}
    </section>

    <button class="btn btn-ghost" data-act="defaults">Revenir aux temps conseillés</button>
  </div>`;
}

function cardFor(p, now) {
  const head = `
    <div class="who">
      <span class="avatar" style="background:${p.color}">${initial(p.name)}</span>
      <strong>${esc(p.name)}</strong>
      <span class="pts">${p.points} pts${p.combo >= 2 ? ` · combo x${p.combo}` : ''}</span>
    </div>`;
  const plan = p.plan && p.plan.servedAt == null ? p.plan : null;

  if (!plan) {
    const last = p.last ? `${esc(fromage(p.last.fromageId).name)}${p.last.viande ? ' + viande' : ''}` : '';
    return `
    <article class="pcard" aria-label="${esc(p.name)}">
      ${head}
      <span class="big-time" style="font-size:30px">${p.poelons ? 'On remet ça ?' : 'À toi de jouer'}</span>
      <span class="muted" style="color:var(--bord)">${p.poelons} poêlon${p.poelons > 1 ? 's' : ''} ce soir</span>
      <div class="actions">
        ${p.last ? `<button class="btn btn-cheese btn-stack" data-act="relaunch" data-id="${p.id}" ${freePoelons() < 1 ? 'disabled' : ''}><span>Pareil</span><span class="small">${last}</span></button>` : ''}
        <button class="btn btn-primary" data-act="open-launch" data-id="${p.id}" ${freePoelons() < 1 ? 'disabled' : ''}>${p.last ? 'Autre chose' : 'Lancer mon assiette'}</button>
      </div>
      ${freePoelons() < 1 ? '<span class="small" style="color:var(--fromage)">Plus de poêlon libre pour l’instant.</span>' : ''}
    </article>`;
  }

  recompute(plan, now);
  const ph = phase(plan, now);
  const left = (plan.target - now) / S;
  const total = (plan.target - plan.createdAt) / S;
  const pct = clamp(100 - (left / total) * 100, 0, 100);
  const chips = [...plan.steps].sort((a, b) => a.at - b.at).map((s) => {
    const st = stepStatus(s, now);
    return `<button class="chip ${st === 'done' ? 'done' : st === 'due' ? 'due' : ''}" data-act="mark" data-id="${p.id}" data-k="${s.key}" ${st === 'done' ? 'disabled' : ''} aria-label="${s.short}${st === 'done' ? ' : fait' : ' : marquer comme fait'}">${s.short}${st !== 'done' ? ' ' + fmt(Math.max(0, (s.at - now) / S)) : ''}</button>`;
  }).join('');
  const poelonLabel = `Poêlon ${plan.poelon} · ${esc(plan.fromageName)}`;

  if (ph === 'ready') {
    const late = Math.round((now - plan.target) / S);
    return `
    <article class="pcard is-ready" aria-label="${esc(p.name)} : c'est prêt">
      ${head}
      <span class="target">${poelonLabel}</span>
      <span class="big-time">C'est prêt !</span>
      <strong>${late > 30 ? 'Vite, ça commence à gratiner fort' : 'Fromage, viande, patate, charcut : à table'}</strong>
      <div class="actions">
        <button class="btn btn-light btn-stack" data-act="extend" data-id="${p.id}"><span>+30 s</span><span class="small">pas encore fondu</span></button>
        <button class="btn btn-dark" data-act="serve" data-id="${p.id}">Servi !</button>
      </div>
    </article>`;
  }

  const next = pendingSteps(plan)[0];
  let nextBlock;
  if (next) {
    const st = stepStatus(next, now);
    const inSec = (next.at - now) / S;
    nextBlock = `
      <button class="next-step ${st === 'due' ? 'due' : ''}" data-act="mark" data-id="${p.id}" data-k="${next.key}" style="border:none;text-align:left">
        <span class="small" style="font-weight:800">${st === 'due' ? 'Maintenant' : 'Dans ' + fmt(inSec)}</span>
        <strong>${next.label}</strong>
        <span class="small" style="font-weight:700">Touche quand c'est fait</span>
      </button>`;
  } else {
    nextBlock = `<div class="next-step" style="background:var(--creme-2)"><strong>Ça fond…</strong><span class="small" style="font-weight:700">Assiette prête, il n'y a plus qu'à attendre</span></div>`;
  }

  return `
  <article class="pcard is-active" aria-label="${esc(p.name)}">
    ${head}
    <span class="target">${poelonLabel}</span>
    <div class="row" style="align-items:flex-end;justify-content:space-between">
      <span class="big-time">${fmt(left)}</span>
      <span class="small" style="font-weight:800">tout prêt à ${hhmm(plan.target)}</span>
    </div>
    <div class="bar" role="progressbar" aria-label="Avancement" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>
    ${nextBlock}
    <div class="steps">${chips}</div>
    <div class="row" style="justify-content:space-between">
      <button class="link" data-act="cancel" data-id="${p.id}">Annuler</button>
      ${!next ? `<button class="link" data-act="serve" data-id="${p.id}">Prêt plus tôt ? Servi</button>` : ''}
    </div>
  </article>`;
}

function todoList(now) {
  const items = [];
  for (const p of state.table.players) {
    const plan = p.plan;
    if (!plan || plan.servedAt != null) continue;
    if (now >= plan.target) {
      items.push({ at: plan.target, text: `${esc(p.name)}, sors ton poêlon`, cls: 'due', when: 'Maintenant' });
      continue;
    }
    for (const s of pendingSteps(plan)) {
      const st = stepStatus(s, now);
      items.push({ at: s.at, text: `${esc(p.name)}, ${s.label.toLowerCase()}`, cls: st === 'due' ? 'due' : st === 'soon' ? 'soon' : '', when: st === 'due' ? 'Maintenant' : 'Dans ' + fmt((s.at - now) / S) });
    }
  }
  items.sort((a, b) => a.at - b.at);
  return items.slice(0, 6);
}

function tableTop(now) {
  return `
        <h1>La tablée</h1>
        <span class="pill">${freePoelons()} / ${state.settings.poelons} poêlons libres</span>
        <span class="pill">${hhmm(now)}</span>
        <button class="btn btn-icon" data-act="toggle" data-k="voix" aria-pressed="${state.settings.voix}" aria-label="${state.settings.voix ? 'Couper les annonces' : 'Activer les annonces'}">${state.settings.voix ? ICON.voice : ICON.mute}</button>
        <button class="btn btn-icon" data-act="goto" data-v="setup" aria-label="Convives et appareil">${ICON.people}</button>
        <button class="btn btn-icon" data-act="goto" data-v="reglages" aria-label="Réglage des temps">${ICON.gear}</button>
        <button class="btn" data-act="end">Fin de la raclette</button>`;
}

function tableSide(now) {
  const t = state.table;
  const todo = todoList(now);
  const rank = ranking(t).slice(0, 5);
  return `
      <h2 style="font-size:22px">À faire maintenant</h2>
      ${todo.length ? todo.map((i) => `<div class="todo ${i.cls}"><strong>${i.text}</strong><span class="small" style="font-weight:700">${i.when}</span></div>`).join('') : '<span class="muted">Rien en cours. Lancez une assiette !</span>'}
      ${t.synchroAt ? '' : `<div class="todo" style="background:var(--vert-clair)"><strong>Défi de tablée : la synchro</strong><span class="small" style="font-weight:700">Toute la tablée servie dans la même minute : +100 pts chacun</span></div>`}
      <div class="rank">
        <span class="small muted" style="text-transform:uppercase;letter-spacing:.05em;font-weight:800">Le classement fondant</span>
        ${rank.map((p, i) => `<span>${i + 1}. ${esc(p.name)} · ${p.points} pts</span>`).join('')}
      </div>`;
}

function viewTable() {
  const now = Date.now();
  return `
  <div class="table-view">
    <div class="table-main">
      <div class="topbar" data-part="top">${tableTop(now)}</div>
      <div class="players">${state.table.players.map((p) => `<div data-part="card-${p.id}">${cardFor(p, now)}</div>`).join('')}</div>
    </div>
    <aside class="table-side" aria-label="À faire maintenant" data-part="side">${tableSide(now)}</aside>
  </div>`;
}

// Mise à jour fine : on ne remplace que les morceaux qui ont changé
// (les animations et le focus des autres morceaux ne sont pas perturbés).
function updateTable() {
  const now = Date.now();
  const parts = { top: tableTop(now), side: tableSide(now) };
  for (const p of state.table.players) parts['card-' + p.id] = cardFor(p, now);
  for (const [k, html] of Object.entries(parts)) {
    const el = app.querySelector(`[data-part="${k}"]`);
    if (!el) { render(); return; }
    if (el._html !== html) {
      const fk = el.contains(document.activeElement) ? focusKey(document.activeElement) : null;
      el.innerHTML = html;
      el._html = html;
      if (fk) el.querySelector(fk)?.focus({ preventScroll: true });
    }
  }
}

function viewBilan() {
  const t = state.table;
  const names = fromageNames();
  const minutes = t.startedAt ? Math.max(1, Math.round(((t.endedAt || Date.now()) - t.startedAt) / 60000)) : 0;
  const cards = ranking(t).map((p) => {
    const b = bilan(p, t, names);
    return `
    <article class="bilan" aria-label="Bilan de ${esc(b.name)}">
      <span class="small" style="font-weight:800;text-transform:uppercase;letter-spacing:.08em">Bilan raclette · ${new Date(t.endedAt || Date.now()).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
      <h2>${esc(b.name)}, ${b.title}</h2>
      <strong>${b.rank}${b.rank === 1 ? 'er' : 'e'} sur ${b.of} · ${b.points} pts</strong>
      <div class="stats">
        <div class="stat"><b>${b.poelons}</b><span>poêlons dégustés</span></div>
        <div class="stat"><b>${b.parfaits}</b><span>poêlons parfaits</span></div>
        <div class="stat"><b>${b.fromages.length}</b><span>fromages goûtés</span></div>
        <div class="stat"><b>x${b.bestCombo}</b><span>meilleur combo</span></div>
      </div>
      ${b.creation ? `<div class="stat"><span class="small muted" style="text-transform:uppercase;font-weight:800">Ta création de la soirée</span><br><strong>${esc(b.creation.label)}</strong> <span class="small">(${b.creation.n} fois)</span></div>` : ''}
      ${b.badges.length ? `<div class="badges">${b.badges.map((x) => `<span class="badge" title="${esc(x.desc)}">${esc(x.name)}</span>`).join('')}</div>` : ''}
      <button class="btn btn-dark no-print" data-act="share" data-id="${p.id}">Partager mon bilan</button>
    </article>`;
  }).join('');
  return `
  <div class="page" style="max-width:1100px">
    <div class="hero">
      <h1>Fin de la raclette !</h1>
      <strong>${minutes} min de fonte · ${t.serves.length} poêlon${t.serves.length > 1 ? 's' : ''} pour la tablée</strong>
    </div>
    ${t.synchroAt ? `<div class="moment"><span class="small" style="color:var(--fromage);font-weight:800;text-transform:uppercase">Le moment de la soirée</span><br><strong>${hhmm(t.synchroAt)} · Toute la tablée servie dans la même minute.</strong></div>` : ''}
    <div class="bilans">${cards}</div>
    <div class="row no-print">
      <button class="btn btn-ghost" data-act="goto" data-v="table">Revenir à la table</button>
      <button class="btn btn-ghost" data-act="print">Imprimer</button>
      <button class="btn btn-primary grow" data-act="reset">Nouvelle soirée</button>
    </div>
  </div>`;
}

function viewModal() {
  if (!modal) return '';
  if (modal.type === 'launch') {
    const p = player(modal.playerId);
    const sel = modal.sel;
    const opt = (k, title, sub) => `
      <div class="opt">
        <div class="grow"><strong>${title}</strong><span class="small muted">${sub}</span></div>
        <button class="toggle" role="switch" aria-checked="${sel[k]}" data-act="sel-opt" data-k="${k}" aria-label="${title}"></button>
      </div>`;
    return `
    <div class="modal-backdrop" data-act="close-modal">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="m-title" data-stop>
        <h2 id="m-title" style="font-size:26px">${esc(p.name)}, ta prochaine assiette</h2>
        <div class="field">
          <span style="font-weight:800;font-size:14px">Dans le poêlon</span>
          <div class="choices">
            ${state.settings.fromages.map((f) => `<button class="choice" data-act="sel-fromage" data-id="${f.id}" aria-pressed="${sel.fromageId === f.id}">${esc(f.name)}<small>${fmt(f.sec)}</small></button>`).join('')}
          </div>
        </div>
        <div class="card" style="padding:4px 16px;gap:0">
          ${opt('viande', 'Viande à chauffer', `sur la plaque, ${fmt(state.settings.viandeSec)}${state.settings.retourner !== false ? ', à retourner à mi-temps' : ''}`)}
          ${opt('patate', 'Patate', 'à éplucher juste avant')}
          ${opt('charcut', 'Charcuterie', 'servie dans l’assiette, sans cuisson')}
        </div>
        <button class="btn btn-big btn-primary" data-act="launch">C'est parti</button>
        <button class="btn" data-act="close-modal">Annuler</button>
      </div>
    </div>`;
  }
  const confirm = (title, text, act, label) => `
    <div class="modal-backdrop" data-act="close-modal">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="m-title" data-stop>
        <h2 id="m-title" style="font-size:26px">${title}</h2>
        <span style="font-weight:600">${text}</span>
        <button class="btn btn-big btn-primary" data-act="${act}">${label}</button>
        <button class="btn" data-act="close-modal">Annuler</button>
      </div>
    </div>`;
  if (modal.type === 'end') return confirm('On arrête la raclette ?', 'Les poêlons en cours ne compteront pas. Chacun reçoit son bilan.', 'confirm-end', 'Voir les bilans');
  if (modal.type === 'reset') return confirm('Nouvelle soirée ?', 'On garde les convives et les réglages, les scores repartent à zéro.', 'confirm-reset', 'Nouvelle soirée');
  return '';
}

// ---------------------------------------------------------------- Rendu

const app = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');

function render() {
  const v = state.view;
  app.innerHTML = v === 'reglages' ? viewReglages() : v === 'table' ? viewTable() : v === 'bilan' ? viewBilan() : viewSetup();
  renderModal();
  document.title = v === 'table' ? 'La tablée · Raclette Party' : 'Raclette Party';
}

function renderModal() {
  modalRoot.innerHTML = viewModal();
  const first = modalRoot.querySelector('.sheet button');
  if (first && !modalRoot.contains(document.activeElement)) first.focus();
}

// ---------------------------------------------------------------- Actions

function launchFor(p, sel, now = Date.now()) {
  if (freePoelons() < 1) { toast('Plus de poêlon libre pour l’instant'); return; }
  const used = new Set(activePlans().map((x) => x.plan.poelon));
  let n = 1;
  while (used.has(n)) n++;
  const plan = createPlan({ now, fromage: fromage(sel.fromageId), viande: sel.viande, patate: sel.patate, charcut: sel.charcut, settings: state.settings });
  plan.poelon = n;
  // Les gestes à faire tout de suite ne sont pas annoncés : on vient de lancer.
  for (const s of plan.steps) if (s.at <= now + S) announced.add(`${p.id}:${plan.createdAt}:${s.key}`);
  p.plan = plan;
  p.last = { ...sel };
}

function doServe(p) {
  const now = Date.now();
  const plan = p.plan;
  const res = serve(plan, now, state.settings.tolerance);
  const events = onServe(state.table, p, res, plan, now);

  if (state.settings.auto) {
    const f = state.settings.fromages.find((x) => x.id === plan.fromageId);
    if (f) {
      const next = calibrate(f.sec, plan);
      if (next !== f.sec) { f.sec = next; toast(`${f.name} : temps ajusté à ${fmt(next)}`, 'cool'); }
    }
  }

  for (const e of events) {
    if (e.type === 'points') {
      if (e.perfect) { toast(`${p.name} : poêlon parfait ! +${e.n}${e.combo >= 2 ? ` · combo x${e.combo}` : ''}`); beep('win'); }
      else toast(`${p.name} : +${e.n}${res.burnt ? ' · un peu cramé…' : ''}`, res.burnt ? 'hot' : '');
    } else if (e.type === 'badge') {
      const who = player(e.player);
      toast(`${who.name} gagne le badge « ${BADGES[e.id].name} »`, 'cool');
    } else if (e.type === 'synchro') {
      announce('Synchro réussie ! Toute la tablée servie dans la même minute. Cent points chacun !', 'win');
    }
  }

  if (state.settings.rythme === 'gourmand' && p.last && freePoelons() > 0) {
    launchFor(p, p.last, now);
    toast(`${p.name} : la suivante fond déjà pendant que tu manges`, 'cool');
  }
}

const actions = {
  goto: (el) => {
    state.prevView = state.view;
    state.view = el.dataset.v;
    window.scrollTo(0, 0);
  },
  'pick-color': (el) => { draftColor = el.dataset.color; },
  'remove-player': (el) => {
    state.table.players = state.table.players.filter((p) => p.id !== el.dataset.id);
  },
  poelons: (el) => { state.settings.poelons = clamp(state.settings.poelons + Number(el.dataset.d), 1, 16); },
  rythme: (el) => { state.settings.rythme = el.dataset.v; },
  toggle: (el) => { state.settings[el.dataset.k] = !state.settings[el.dataset.k]; },
  start: () => {
    if (!state.table.startedAt) state.table.startedAt = Date.now();
    state.table.endedAt = null;
    state.view = 'table';
    keepAwake();
  },
  time: (el) => {
    const k = el.dataset.id;
    const [min, max] = k === 'tolerance' ? [5, 60] : k === 'viandeSec' ? [30, 900] : [0, 300];
    state.settings[k] = clamp(state.settings[k] + Number(el.dataset.d), min, max);
  },
  'fromage-time': (el) => {
    const f = state.settings.fromages.find((x) => x.id === el.dataset.id);
    if (f) f.sec = clamp(f.sec + Number(el.dataset.d), 60, 900);
  },
  'fromage-remove': (el) => {
    if (state.settings.fromages.length > 1) state.settings.fromages = state.settings.fromages.filter((f) => f.id !== el.dataset.id);
  },
  'fromage-add': () => {
    state.settings.fromages.push({ id: 'f' + Date.now().toString(36), name: 'Nouveau fromage', sec: 240 });
  },
  defaults: () => {
    const d = structuredClone(DEFAULT_SETTINGS);
    Object.assign(state.settings, { fromages: d.fromages, viandeSec: d.viandeSec, patateLead: d.patateLead, charcutLead: d.charcutLead, tolerance: d.tolerance });
    toast('Temps conseillés rétablis', 'cool');
  },
  'open-launch': (el) => {
    const p = player(el.dataset.id);
    const last = p.last || {};
    modal = { type: 'launch', playerId: p.id, sel: { fromageId: fromage(last.fromageId).id, viande: !!last.viande, patate: last.patate ?? true, charcut: last.charcut ?? true } };
  },
  'sel-fromage': (el) => { modal.sel.fromageId = el.dataset.id; },
  'sel-opt': (el) => { modal.sel[el.dataset.k] = !modal.sel[el.dataset.k]; },
  launch: () => {
    launchFor(player(modal.playerId), modal.sel);
    modal = null;
  },
  relaunch: (el) => { const p = player(el.dataset.id); launchFor(p, p.last); },
  'close-modal': () => { modal = null; },
  mark: (el) => {
    const p = player(el.dataset.id);
    if (p.plan) markStep(p.plan, el.dataset.k, Date.now());
  },
  extend: (el) => {
    const p = player(el.dataset.id);
    extend(p.plan, 30, Date.now());
    announced.delete(`${p.id}:${p.plan.createdAt}:ready`);
    announced.delete(`${p.id}:${p.plan.createdAt}:burn`);
  },
  serve: (el) => doServe(player(el.dataset.id)),
  cancel: (el) => { player(el.dataset.id).plan = null; },
  end: () => { modal = { type: 'end' }; },
  'confirm-end': () => {
    for (const p of state.table.players) if (p.plan && p.plan.servedAt == null) p.plan = null;
    state.table.endedAt = Date.now();
    state.view = 'bilan';
    modal = null;
    window.scrollTo(0, 0);
  },
  share: async (el) => {
    const p = player(el.dataset.id);
    const t = state.table;
    const minutes = t.startedAt ? Math.round(((t.endedAt || Date.now()) - t.startedAt) / 60000) : 0;
    const text = shareText(bilan(p, t, fromageNames()), minutes);
    try {
      if (navigator.share) await navigator.share({ title: 'Mon bilan raclette', text });
      else { await navigator.clipboard.writeText(text); toast('Bilan copié, il n’y a plus qu’à le coller', 'cool'); }
    } catch { /* partage annulé */ }
  },
  print: () => window.print(),
  reset: () => { modal = { type: 'reset' }; },
  'confirm-reset': () => {
    const keep = state.table.players.map((p) => newPlayer({ id: p.id, name: p.name, color: p.color }));
    state.table = freshTable();
    state.table.players = keep;
    state.view = 'setup';
    modal = null;
  },
};

document.addEventListener('click', (e) => {
  unlockAudio();
  const el = e.target.closest('[data-act]');
  if (!el) return;
  // un clic dans la feuille ne ferme pas la modale
  if (el.dataset.act === 'close-modal' && el.classList.contains('modal-backdrop') && e.target.closest('[data-stop]')) return;
  if (el.disabled) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  const r = fn(el);
  const after = () => { save(); render(); };
  if (r && typeof r.then === 'function') r.then(after); else after();
});

document.addEventListener('submit', (e) => {
  if (e.target.dataset.form !== 'add-player') return;
  e.preventDefault();
  const input = e.target.querySelector('#pname');
  const name = input.value.trim();
  if (!name) return;
  state.table.players.push(newPlayer({ id: 'p' + Date.now().toString(36), name, color: draftColor || nextColor() }));
  draftColor = null;
  save();
  render();
  document.getElementById('pname')?.focus();
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.input === 'fromage-name') {
    const f = state.settings.fromages.find((x) => x.id === el.dataset.id);
    if (f && el.value.trim()) f.name = el.value.trim();
    save();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modal) { modal = null; renderModal(); }
});

// ---------------------------------------------------------------- Horloge et annonces

function checkAnnouncements(now) {
  for (const p of state.table.players) {
    const plan = p.plan;
    if (!plan || plan.servedAt != null) continue;
    recompute(plan, now);
    const key = (k) => `${p.id}:${plan.createdAt}:${k}`;
    if (now >= plan.target) {
      if (!announced.has(key('ready'))) {
        announced.add(key('ready'));
        announce(`${p.name}, ton assiette est prête !`, 'ready');
      } else if (now - plan.target > 45 * S && !announced.has(key('burn'))) {
        announced.add(key('burn'));
        announce(`${p.name}, ton poêlon va brûler !`, 'ready');
      }
      continue;
    }
    for (const s of pendingSteps(plan)) {
      if (stepStatus(s, now) === 'due' && !announced.has(key(s.key))) {
        announced.add(key(s.key));
        announce(`${p.name}, ${s.label.toLowerCase()}`, 'info');
      }
    }
  }
}

let wakeLock = null;
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* refusé : l'écran pourra se mettre en veille */ }
}
document.addEventListener('visibilitychange', () => { if (state.view === 'table') keepAwake(); });

// Au rechargement, on ne réannonce pas ce qui est déjà passé.
(function markPastAsAnnounced() {
  const now = Date.now();
  for (const p of state.table.players) {
    const plan = p.plan;
    if (!plan || plan.servedAt != null) continue;
    recompute(plan, now);
    for (const s of plan.steps) if (s.at <= now) announced.add(`${p.id}:${plan.createdAt}:${s.key}`);
    if (now >= plan.target) announced.add(`${p.id}:${plan.createdAt}:ready`);
  }
})();

// On ne redessine pas la table pendant qu'un doigt est posé : sinon le bouton
// change sous le doigt et le toucher est perdu.
let pressing = false;
document.addEventListener('pointerdown', () => { pressing = true; });
const release = () => setTimeout(() => { pressing = false; }, 120);
document.addEventListener('pointerup', release);
document.addEventListener('pointercancel', release);

function focusKey(el) {
  if (!el || !el.dataset || !el.dataset.act) return null;
  return ['act', 'id', 'k'].map((a) => el.dataset[a] ? `[data-${a}="${CSS.escape(el.dataset[a])}"]` : '').join('');
}

setInterval(() => {
  const now = Date.now();
  checkAnnouncements(now);
  if (state.view === 'table' && !pressing) updateTable();
}, 500);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

render();
if (state.view === 'table') keepAwake();
