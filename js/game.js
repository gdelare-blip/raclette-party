// Le jeu « induit » : points, combos, badges et bilan de fin de soirée.

export const BADGES = {
  premier: { name: 'Premier poêlon', desc: 'Le tout premier poêlon de la tablée' },
  gratine: { name: "Gratiné d'or", desc: '3 poêlons parfaits d’affilée' },
  tour: { name: 'Le tour des fromages', desc: '3 fromages différents goûtés' },
  marathon: { name: 'Le Marathonien', desc: '8 poêlons dans la soirée' },
  synchro: { name: 'La synchro', desc: 'Toute la tablée servie dans la même minute' },
  zero: { name: 'Zéro cramé', desc: 'Aucun poêlon oublié de la soirée' },
};

export const SYNCHRO_WINDOW = 60; // secondes

export function newPlayer({ id, name, color, guest = false }) {
  return {
    id, name, color, guest,
    points: 0, combo: 0, bestCombo: 0,
    poelons: 0, parfaits: 0, cremes: 0,
    fromages: [], creations: {}, badges: [],
    plan: null, poelon: null,
  };
}

function award(player, id, events) {
  if (player.badges.includes(id)) return;
  player.badges.push(id);
  events.push({ type: 'badge', player: player.id, id });
}

/**
 * Applique le résultat d'un service au joueur et à la tablée.
 * Retourne la liste des événements à annoncer.
 */
export function onServe(table, player, result, plan, now) {
  const events = [];
  player.poelons += 1;
  let pts = 10;
  if (result.perfect) {
    pts += 50;
    player.parfaits += 1;
    player.combo += 1;
    player.bestCombo = Math.max(player.bestCombo, player.combo);
  } else {
    player.combo = 0;
    if (result.burnt) player.cremes += 1;
  }
  player.points += pts;
  events.push({ type: 'points', player: player.id, n: pts, perfect: result.perfect, combo: player.combo });

  if (!player.fromages.includes(plan.fromageId)) player.fromages.push(plan.fromageId);
  const label = plan.fromageName + (plan.viande ? ' + viande' : '');
  player.creations[label] = (player.creations[label] || 0) + 1;

  if (!table.firstServeDone) {
    table.firstServeDone = true;
    award(player, 'premier', events);
  }
  if (player.combo >= 3) award(player, 'gratine', events);
  if (player.fromages.length >= 3) award(player, 'tour', events);
  if (player.poelons >= 8) award(player, 'marathon', events);

  table.serves.push({ player: player.id, at: now, perfect: result.perfect });
  events.push(...checkSynchro(table, now));
  return events;
}

/** Défi de tablée : tous les convives (au moins 2) servis dans la même minute. Une fois par soirée. */
export function checkSynchro(table, now) {
  if (table.synchroAt || table.players.length < 2) return [];
  const since = now - SYNCHRO_WINDOW * 1000;
  const who = new Set(table.serves.filter((s) => s.at >= since).map((s) => s.player));
  if (who.size < table.players.length) return [];
  table.synchroAt = now;
  const events = [{ type: 'synchro' }];
  for (const p of table.players) {
    p.points += 100;
    award(p, 'synchro', events);
  }
  return events;
}

export function ranking(table) {
  return [...table.players].sort((a, b) => b.points - a.points || b.poelons - a.poelons);
}

function titleFor(player, table) {
  const maxPoelons = Math.max(...table.players.map((p) => p.poelons));
  if (player.poelons >= 3 && player.parfaits / player.poelons >= 0.6) return 'le Maître du gratiné';
  if (player.poelons > 0 && player.poelons === maxPoelons && table.players.length > 1) return "l'Ogre de la tablée";
  if (player.fromages.length >= 3) return "l'Explorateur des fromages";
  if (player.cremes >= 2) return 'le Rêveur du poêlon';
  return 'le Fondu tranquille';
}

/** Bilan de fin de soirée pour un convive. */
export function bilan(player, table, fromageNames = {}) {
  if (player.poelons >= 3 && player.cremes === 0 && !player.badges.includes('zero')) player.badges.push('zero');
  const rank = ranking(table).findIndex((p) => p.id === player.id) + 1;
  const creation = Object.entries(player.creations).sort((a, b) => b[1] - a[1])[0];
  return {
    name: player.name,
    color: player.color,
    title: titleFor(player, table),
    rank,
    of: table.players.length,
    points: player.points,
    poelons: player.poelons,
    parfaits: player.parfaits,
    fromages: player.fromages.map((id) => fromageNames[id] || id),
    bestCombo: player.bestCombo,
    creation: creation ? { label: creation[0], n: creation[1] } : null,
    badges: player.badges.map((id) => BADGES[id]).filter(Boolean),
  };
}

export function shareText(b, durationMin) {
  const lines = [
    `${b.name}, ${b.title}`,
    `${b.poelons} poêlons dont ${b.parfaits} parfaits · ${b.points} pts · ${b.rank}e sur ${b.of}`,
  ];
  if (b.creation) lines.push(`Création de la soirée : ${b.creation.label}`);
  if (b.badges.length) lines.push(`Badges : ${b.badges.map((x) => x.name).join(', ')}`);
  if (durationMin) lines.push(`${durationMin} min de raclette`);
  lines.push('— Raclette Party');
  return lines.join('\n');
}
