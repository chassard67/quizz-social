// Moteur du Quizz social : état pur + actions, sans réseau (testable avec node).
// Phases : lobby (import + inscription) → question (chrono) → correction → ranking

export const MAX_ITEMS = 40;
const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function createGame(code, now) {
  return { code, createdAt: now, lastAt: now, hostKey: null, phase: 'lobby', quiz: null, duration: 60,
    qi: 0, startAt: 0, endsAt: 0, hurry: false, paused: null, limit: null, ci: 0, players: {}, order: [], answers: [] };
}

export function cleanQuiz(q) {
  if (!q || typeof q !== 'object' || !Array.isArray(q.items)) return null;
  const items = q.items.slice(0, MAX_ITEMS).map(it => ({
    rub: str(it && it.rub, 300), num: str(it && it.num, 12), texte: str(it && it.texte, 1500),
    rep: it && it.rep === true ? true : it && it.rep === false ? false : null, expl: str(it && it.expl, 4000)
  })).filter(it => it.texte);
  return { theme: str(q.theme, 200), source: str(q.source, 500), items };
}

// nombre d'affirmations réellement jouées (partie arrêtée avant la fin : on ne corrige que celles-là)
export const played = s => (s.quiz ? (s.limit ?? s.quiz.items.length) : 0);
export const quizReady = q => !!(q && q.items.length && q.items.every(it => it.rep !== null));

export function scores(s) {
  const out = {};
  for (const pid of s.order) out[pid] = 0;
  if (!s.quiz) return out;
  s.answers.forEach((ans, i) => {
    if (i >= played(s)) return;
    const it = s.quiz.items[i];
    if (!it || !ans) return;
    for (const [pid, v] of Object.entries(ans)) if (pid in out && v === it.rep) out[pid]++;
  });
  return out;
}

// Classement : 1 point par bonne réponse, ex æquo au même rang (pas de départage)
export function ranking(s) {
  const sc = scores(s);
  const list = s.order.filter(pid => s.players[pid]).map(pid => ({ pid, name: s.players[pid].name, score: sc[pid] }));
  list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'fr'));
  let rank = 0, prev = null;
  list.forEach((r, i) => { if (r.score !== prev) { rank = i + 1; prev = r.score; } r.rank = rank; });
  return list;
}

function uniqueName(s, pid, name) {
  const taken = new Set(s.order.filter(p => p !== pid && s.players[p]).map(p => s.players[p].name.toLocaleLowerCase('fr')));
  if (!taken.has(name.toLocaleLowerCase('fr'))) return name;
  for (let k = 2; ; k++) { const n = `${name} ${k}`; if (!taken.has(n.toLocaleLowerCase('fr'))) return n; }
}

function startQuestion(s, i, now) {
  s.phase = 'question'; s.qi = i; s.startAt = now; s.endsAt = now + s.duration * 1000; s.hurry = false; s.paused = null;
  s.answers[i] = s.answers[i] || {};
}

function endQuestion(s, now) {
  s.paused = null;
  if (s.qi + 1 < s.quiz.items.length) startQuestion(s, s.qi + 1, now);
  else toCorrection(s);
}
function toCorrection(s) { s.phase = 'correction'; s.ci = 0; s.endsAt = 0; s.paused = null; }
function toLobby(s) { s.phase = 'lobby'; s.answers = []; s.qi = 0; s.ci = 0; s.endsAt = 0; s.paused = null; s.limit = null; s.hurry = false; }

// Tout le monde (connecté) a répondu : on passe à la question suivante (court délai pour voir sa réponse)
export const HURRY_MS = 2000;
function maybeHurry(s, now, online) {
  if (s.paused) return;
  const ans = s.answers[s.qi] || {};
  const present = s.order.filter(pid => s.players[pid] && online.includes(pid));
  if (present.length && present.every(pid => pid in ans) && s.endsAt - now > HURRY_MS) { s.endsAt = now + HURRY_MS; s.hurry = true; }
}

// msg = action reçue ; ctx = { now, pid, host, online: [pid connectés] } ; renvoie un message d'erreur ou rien
export function handle(s, msg, ctx) {
  const { now, pid, host } = ctx, online = ctx.online || [];
  switch (msg.t) {
    // ── téléphones
    case 'join': {
      if (!pid) return 'Identifiant manquant.';
      const name = str(msg.name, 24);
      if (!name) return 'Indiquez votre prénom.';
      if (!s.players[pid]) { s.players[pid] = { name: '', at: now }; s.order.push(pid); }
      s.players[pid].name = uniqueName(s, pid, name);
      return;
    }
    case 'answer': {
      if (!pid || !s.players[pid]) return 'Inscrivez-vous d\'abord.';
      if (s.phase !== 'question' || (!s.paused && now >= s.endsAt)) return 'Trop tard pour cette question.';
      if (msg.qi !== undefined && msg.qi !== s.qi) return 'Cette question est terminée.';
      if (typeof msg.v !== 'boolean') return 'Réponse invalide.';
      (s.answers[s.qi] = s.answers[s.qi] || {})[pid] = msg.v;
      maybeHurry(s, now, online);
      return;
    }
  }
  if (!host) return 'Seul l\'écran qui anime le quiz peut faire ça.';
  switch (msg.t) {
    case 'quiz': {
      if (s.phase !== 'lobby') return 'Le quiz a déjà commencé.';
      const q = cleanQuiz(msg.quiz);
      if (msg.quiz !== null && !q) return 'Quiz illisible.';
      s.quiz = q; s.answers = [];
      return;
    }
    case 'duration': {
      const d = Math.round(Number(msg.sec));
      if (!(d >= 10 && d <= 600)) return 'Durée entre 10 et 600 secondes.';
      s.duration = d; return;
    }
    case 'start': {
      if (s.phase !== 'lobby') return 'Le quiz a déjà commencé.';
      if (!quizReady(s.quiz)) return 'Le quiz est incomplet : chaque affirmation doit avoir sa réponse (Vrai ou Faux).';
      s.answers = []; s.limit = null; startQuestion(s, 0, now); return;
    }
    case 'pause': { // pause / reprise du chrono pendant une question
      if (s.phase !== 'question') return;
      if (s.paused) { s.endsAt = now + s.paused.left; s.paused = null; }
      else { s.paused = { at: now, left: Math.max(0, s.endsAt - now) }; s.hurry = false; }
      return;
    }
    case 'more': { // +30 s
      if (s.phase !== 'question') return;
      if (s.paused) s.paused.left += 30000; else s.endsAt = Math.max(s.endsAt, now) + 30000;
      s.hurry = false; return;
    }
    case 'finish': { // arrêter les questions ici et passer à la correction de celles déjà jouées
      if (s.phase !== 'question') return;
      s.limit = s.qi + 1; toCorrection(s); return;
    }
    case 'replay': { // recommencer depuis la question 1, mêmes joueurs
      if (!quizReady(s.quiz)) return 'Pas de quiz à rejouer.';
      toLobby(s); startQuestion(s, 0, now); return;
    }
    case 'skip': { // question suivante tout de suite
      if (s.phase !== 'question') return;
      endQuestion(s, now); return;
    }
    case 'corr': { // navigation dans la correction : dir = 1 ou -1
      if (s.phase === 'ranking' && msg.dir < 0) { s.phase = 'correction'; s.ci = played(s) - 1; return; }
      if (s.phase !== 'correction') return;
      const n = s.ci + (msg.dir < 0 ? -1 : 1);
      if (n < 0) return;
      if (n >= played(s)) s.phase = 'ranking'; else s.ci = n;
      return;
    }
    case 'ranking': { if (s.phase === 'correction') s.phase = 'ranking'; return; }
    case 'restart': { // arrêt : retour à l'accueil, mêmes joueurs, même quiz, réponses effacées
      toLobby(s); return;
    }
    case 'kick': {
      const p = String(msg.pid || '');
      if (!s.players[p]) return;
      delete s.players[p]; s.order = s.order.filter(x => x !== p);
      for (const a of s.answers) if (a) delete a[p];
      return;
    }
  }
  return 'Action inconnue.';
}

export function tick(s, now) {
  if (s.phase === 'question' && !s.paused && now >= s.endsAt) { endQuestion(s, now); return true; }
  return false;
}
export const nextDeadline = s => (s.phase === 'question' && !s.paused ? s.endsAt : 0);

// Ce que chaque écran a le droit de voir (les réponses ne partent jamais vers les téléphones avant la correction)
export function view(s, att, { online = [] } = {}) {
  const items = s.quiz ? s.quiz.items : [];
  const n = s.phase === 'correction' || s.phase === 'ranking' ? played(s) : items.length;
  const isTv = att.role === 'tv';
  const cur = s.answers[s.qi] || {};
  const base = { code: s.code, phase: s.phase, theme: s.quiz ? s.quiz.theme : '', n, qi: s.qi, ci: s.ci,
    duration: s.duration, startAt: s.startAt, endsAt: s.endsAt, hurry: s.hurry, now: Date.now(),
    paused: s.paused ? { left: s.paused.left } : null, total: items.length };
  base.players = s.order.filter(p => s.players[p]).map(p => ({
    pid: isTv ? p : undefined, name: s.players[p].name, online: online.includes(p),
    answered: s.phase === 'question' ? p in cur : undefined
  }));
  if (s.phase === 'question') { const it = items[s.qi]; base.item = { rub: it.rub, num: it.num, texte: it.texte }; }
  if (s.phase === 'correction') {
    const it = items[s.ci], ans = s.answers[s.ci] || {};
    base.item = { ...it };
    if (isTv) {
      base.right = []; base.wrong = []; base.none = [];
      for (const p of s.order) if (s.players[p]) (p in ans ? (ans[p] === it.rep ? base.right : base.wrong) : base.none).push(s.players[p].name);
    }
  }
  if (s.phase === 'ranking') base.ranking = ranking(s).map(r => ({ name: r.name, score: r.score, rank: r.rank, me: r.pid === att.pid || undefined }));
  if (isTv) {
    base.host = !!att.host;
    if (att.host && s.phase === 'lobby') { base.quiz = s.quiz; base.ready = quizReady(s.quiz); }
  } else {
    const me = s.players[att.pid];
    base.me = me ? { name: me.name } : null;
    if (me && s.phase === 'question') base.me.answer = cur[att.pid];
    if (me && s.phase === 'correction') base.me.answer = (s.answers[s.ci] || {})[att.pid];
    if (me && (s.phase === 'correction' || s.phase === 'ranking')) base.me.score = scores(s)[att.pid];
  }
  return base;
}
