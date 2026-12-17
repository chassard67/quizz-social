// Écran TV : préparation du quiz, QR code, questions, correction, classement.
// Seul l'écran qui a créé la partie l'anime ; une autre TV sur la même partie est spectatrice.
import { $, esc, uid, store, connect, keepAwake, toast, serverNow, audioUnlock, sfx } from './common.js';
import { parseRfDocument, findQuizPage, parseQuizLines, decodeHtml } from './parse.js';
import { pdfPageLines } from './pdflines.js';

const EXAMPLE_URL = 'https://rfpaye.grouperf.com/article/0375/ms/20261105193024616.html';
let S = null, code = null, hostKey = null, net = null;
let quiz = null;            // copie locale du quiz en cours d'édition (écran animateur)
let lobbyView = 'prep';     // 'prep' (préparation, réponses visibles) ou 'welcome' (accueil des joueurs)
let rendered = '';          // clé de l'écran affiché, pour ne pas tout redessiner à chaque message
let lastTickSec = null;

const host = () => !!(S && S.host);
const send = m => net && net.send(m);

// ── Démarrage : reprend la partie de cet écran, sinon en crée une
async function boot() {
  const params = new URLSearchParams(location.search);
  const saved = store.get('qs-host');
  let room = (params.get('room') || '').toUpperCase();
  if (room) hostKey = saved && saved.code === room ? saved.key : null;
  else if (saved && saved.code && (await fetch('/api/exists?code=' + saved.code).then(r => r.text()).catch(() => '0')) === '1') { room = saved.code; hostKey = saved.key; }
  else room = await newRoom();
  if (!room) return;
  code = room;
  history.replaceState(null, '', '/?room=' + code);
  $('#code').textContent = code;
  net = connect(code, () => ({ role: 'tv', hostKey }), {
    onState: s => { S = s; render(); },
    onError: t => toast(t, 'error'),
    onStatus: ok => $('#conn').classList.toggle('hidden', ok)
  });
}

async function newRoom() {
  const r = await fetch('/api/new').then(r => r.json()).catch(() => ({ error: 'Serveur injoignable.' }));
  if (!r.code) { toast(r.error || 'Erreur', 'error'); return null; }
  hostKey = uid();
  store.set('qs-host', { code: r.code, key: hostKey });
  return r.code;
}

async function newQuiz() {
  if (!confirm('Créer une nouvelle partie ? Les joueurs devront rescanner le QR code.')) return;
  store.set('qs-host', null);
  location.href = '/';
}

// ── Import du quiz
async function importUrl(u) {
  u = (u || '').trim();
  if (!u) return toast('Collez l\'adresse de l\'article RF Paye.', 'error');
  setBusy(true);
  try {
    const r = await fetch('/api/rf?url=' + encodeURIComponent(u));
    if (!r.ok) throw new Error(await r.text());
    const q = parseRfDocument(new DOMParser().parseFromString(decodeHtml(await r.arrayBuffer(), r.headers.get('X-Source-Type')), 'text/html'));
    loadQuiz({ ...q, source: u });
  } catch (e) { toast((e.message || 'Échec') + ' — vous pouvez aussi déposer le PDF du numéro.', 'error', 7000); }
  setBusy(false);
}

async function importPdf(file) {
  if (!file) return;
  setBusy(true);
  try {
    const pdfjs = await import('/vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let q = null;
    for (let p = doc.numPages; p >= 1 && !q; p--) { // le quiz est en fin de numéro : on part de la fin
      const lines = pdfPageLines(await (await doc.getPage(p)).getTextContent());
      if (findQuizPage([lines]) === 0) q = parseQuizLines(lines);
    }
    if (!q) throw new Error('Pas de page « Testez vos connaissances » dans ce PDF.');
    loadQuiz({ ...q, source: file.name });
  } catch (e) { toast(e.message || 'PDF illisible.', 'error', 7000); }
  setBusy(false);
}

function setBusy(b) { document.querySelectorAll('[data-busy]').forEach(el => { el.disabled = b; }); const w = $('#busy'); if (w) w.classList.toggle('hidden', !b); }

function loadQuiz(q) {
  quiz = q;
  pushQuiz(true);
  const miss = q.items.filter(it => it.rep === null).length;
  toast(`${q.items.length} affirmations récupérées${miss ? ` — ${miss} sans réponse, à compléter` : ''}.`, miss ? 'error' : 'ok');
  rendered = ''; render();
}

let pushTimer;
function pushQuiz(now) {
  clearTimeout(pushTimer);
  const go = () => send({ t: 'quiz', quiz });
  if (now) go(); else pushTimer = setTimeout(go, 400);
}

// ── Affichage
function render() {
  if (!S) return;
  $('#theme').textContent = S.theme || '';
  // l'écran animateur garde sa copie du quiz ; au rechargement, on la reprend du serveur
  if (host() && S.phase === 'lobby' && !quiz && S.quiz) quiz = S.quiz;
  const key = S.phase === 'lobby' ? `lobby:${lobbyView}:${host()}` : S.phase === 'question' ? `q:${S.qi}` : S.phase === 'correction' ? `c:${S.ci}` : 'rank';
  if (key !== rendered) {
    rendered = key;
    if (S.phase === 'lobby') (host() && lobbyView === 'prep') ? drawPrep() : drawWelcome();
    else if (S.phase === 'question') { drawQuestion(); sfx.start(); }
    else if (S.phase === 'correction') drawCorrection();
    else { drawRanking(); sfx.win(); }
  }
  update();
}

const qrImg = () => { const qr = qrcode(0, 'M'); qr.addData(`${location.origin}/${S.code}`); qr.make(); return qr.createDataURL(8, 2); };
const joinUrl = () => `${location.host}/${S.code}`;

function playersHTML(opts = {}) {
  if (!S.players.length) return '<span class="mute">Personne pour l\'instant…</span>';
  return S.players.map(p => `<span class="chip ${p.online ? '' : 'off'} ${opts.answered && p.answered ? 'ok' : ''}">${esc(p.name)}${opts.kick && host() ? `<button data-kick="${esc(p.pid)}" title="Retirer">✕</button>` : ''}</span>`).join('');
}

function drawPrep() {
  $('#main').innerHTML = `
  <div class="prep">
    <div class="left">
      <div class="card">
        <h2>1. Récupérer le quiz</h2>
        <div class="row"><input id="url" type="url" placeholder="${EXAMPLE_URL}" value="${esc(quiz && /^https?:/.test(quiz.source) ? quiz.source : '')}"><button class="primary" id="go" data-busy>Récupérer</button></div>
        <label class="drop" id="drop">… ou déposez ici le PDF du numéro RF Paye (ou cliquez pour le choisir)<input id="pdf" type="file" accept="application/pdf" hidden></label>
        <p id="busy" class="mute hidden">Lecture en cours…</p>
      </div>
      <div class="card" id="editor"></div>
    </div>
    <div class="side">
      <div class="card">
        <h2>Durée par affirmation</h2>
        <div class="row"><input id="dur" type="number" min="10" max="600" step="5" value="${S.duration}" style="width:6em;flex:none"> <span class="mute">secondes, lecture comprise</span></div>
        <p class="mute" style="margin:.6em 0 0;font-size:.9em">Quand tout le monde a répondu, on passe tout de suite à la suivante.</p>
      </div>
      <div class="card">
        <h2>3. Valider</h2>
        <p class="mute" style="margin-top:0">Une fois le quiz relu, affichez le QR code pour que les joueurs se connectent.</p>
        <button class="primary" id="validate" style="width:100%;font-size:1.1em;padding:.8em">✔ Valider et afficher le QR code</button>
        <div class="why" id="why" style="margin-top:.6em"></div>
      </div>
      <div class="card"><h2>Joueurs déjà connectés <span class="mute" id="pcount"></span></h2><div class="players" id="plist"></div></div>
      <button class="ghost" id="newq">Nouvelle partie</button>
    </div>
  </div>`;
  $('#go').onclick = () => importUrl($('#url').value);
  $('#url').onkeydown = e => { if (e.key === 'Enter') importUrl($('#url').value); };
  $('#pdf').onchange = e => importPdf(e.target.files[0]);
  const drop = $('#drop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); importPdf(e.dataTransfer.files[0]); };
  $('#dur').onchange = e => send({ t: 'duration', sec: Number(e.target.value) });
  $('#validate').onclick = () => { clearTimeout(pushTimer); send({ t: 'quiz', quiz }); lobbyView = 'welcome'; render(); };
  $('#newq').onclick = newQuiz;
  drawEditor();
}

function drawEditor() {
  const box = $('#editor');
  if (!box) return;
  if (!quiz) { box.innerHTML = '<h2>2. Relire</h2><p class="mute">Le quiz apparaîtra ici une fois récupéré. Les réponses sont visibles : faites la relecture avant d\'afficher l\'écran aux joueurs.</p>'; return; }
  box.innerHTML = `<h2>2. Relire et corriger <span class="mute">(${quiz.items.length} affirmations)</span></h2>
    <div class="row" style="margin-bottom:.8em"><span class="mute" style="flex:none">Thème</span><input data-f="theme" value="${esc(quiz.theme)}"></div>
    <div class="items">${quiz.items.map((it, i) => `
      <div class="item ${it.rep === null ? 'missing' : ''}" data-i="${i}">
        <input class="num" data-f="num" value="${esc(it.num)}" title="Numéro">
        <div class="fields">
          <input class="rub" data-f="rub" value="${esc(it.rub)}" placeholder="Rubrique">
          <textarea data-f="texte" rows="2">${esc(it.texte)}</textarea>
          <div class="vf"><button class="v ${it.rep === true ? 'on' : ''}" data-rep="1">VRAI</button><button class="f ${it.rep === false ? 'on' : ''}" data-rep="0">FAUX</button></div>
          <details><summary>Explication</summary><textarea data-f="expl" rows="4">${esc(it.expl)}</textarea></details>
        </div>
        <button class="del" data-del="${i}" title="Supprimer">✕</button>
      </div>`).join('')}</div>
    <p><button class="ghost" id="add">+ Ajouter une affirmation</button></p>`;
  box.oninput = e => {
    const f = e.target.dataset.f; if (!f) return;
    if (f === 'theme') quiz.theme = e.target.value;
    else quiz.items[+e.target.closest('.item').dataset.i][f] = e.target.value;
    pushQuiz();
  };
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.rep !== undefined) { quiz.items[+b.closest('.item').dataset.i].rep = b.dataset.rep === '1'; pushQuiz(true); drawEditor(); }
    else if (b.dataset.del !== undefined) { if (confirm('Supprimer cette affirmation ?')) { quiz.items.splice(+b.dataset.del, 1); pushQuiz(true); drawEditor(); } }
    else if (b.id === 'add') { const last = quiz.items[quiz.items.length - 1]; quiz.items.push({ rub: last ? last.rub : '', num: '', texte: '', rep: null, expl: '' }); pushQuiz(true); drawEditor(); }
  };
}

function drawWelcome() {
  $('#main').innerHTML = `
  <div class="welcome">
    <div class="qrbox"><img alt="QR code" src="${qrImg()}"><div class="url">${esc(joinUrl())}</div></div>
    <div>
      <h1>${S.theme ? esc(S.theme) : 'Quizz social'}</h1>
      <p class="mute" style="font-size:1.3em">Scannez le QR code avec votre téléphone et entrez votre prénom.<br>${S.n ? `${S.n} affirmations : vrai ou faux ?` : ''}</p>
      <h3 style="margin:1.2em 0 0">Connectés : <span id="pcount"></span></h3>
      <div class="players" id="plist"></div>
    </div>
  </div>`;
}

function drawQuestion() {
  const it = S.item;
  $('#main').innerHTML = `
  <div class="q">
    <div class="meta"><span>Question ${S.qi + 1} / ${S.n}</span><span>${esc(it.num || '')}</span></div>
    <div class="rubq">${esc(it.rub || '')}</div>
    <div class="stmt">${esc(it.texte)}</div>
    <div id="pauseBanner" class="pauseBanner hidden">⏸ PAUSE</div>
    <div class="timer" id="tbar"><i></i></div>
    <div class="bottom">
      <span class="secs" id="secs"></span>
      <div class="vfbig"><span class="v">VRAI</span><span class="f">FAUX</span></div>
      <span class="count" id="count"></span>
    </div>
    <div class="players" id="plist" style="margin-top:.8em"></div>
  </div>`;
}

function drawCorrection() {
  const it = S.item;
  const list = a => a.length ? a.map(n => `<span class="chip">${esc(n)}</span>`).join('') : '<span class="mute">—</span>';
  $('#main').innerHTML = `
  <div class="corr">
    <div>
      <div class="mute">Correction ${S.ci + 1} / ${S.n} · ${esc(it.num || '')} ${esc(it.rub || '')}</div>
      <div class="stmt">${esc(it.texte)}</div>
      <div class="ans ${it.rep ? 'vrai' : 'faux'}">${it.rep ? 'VRAI' : 'FAUX'}</div>
      ${it.expl ? `<div class="expl">${esc(it.expl)}</div>` : ''}
    </div>
    <div class="who">
      <h3 class="vrai">✔ Bonne réponse (${S.right.length})</h3><div class="players">${list(S.right)}</div>
      <h3 class="faux">✘ Mauvaise réponse (${S.wrong.length})</h3><div class="players">${list(S.wrong)}</div>
      ${S.none.length ? `<h3 class="mute">Pas de réponse (${S.none.length})</h3><div class="players">${list(S.none)}</div>` : ''}
    </div>
  </div>`;
}

function drawRanking() {
  $('#main').innerHTML = `
  <div class="rank">
    <h1>🏆 Classement</h1>
    <ol>${S.ranking.map(r => `<li class="p${r.rank}"><span class="pos">${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank + 'e'}</span><span class="nm">${esc(r.name)}</span><span class="sc">${r.score} / ${S.n}</span></li>`).join('') || '<li class="mute">Aucun joueur</li>'}</ol>
  </div>`;
}

// Mises à jour légères (joueurs, boutons) sans redessiner l'écran
function update() {
  const pl = $('#plist');
  if (pl) pl.innerHTML = playersHTML({ kick: S.phase === 'lobby', answered: S.phase === 'question' });
  const pc = $('#pcount'); if (pc) pc.textContent = `(${S.players.length})`;
  if (S.phase === 'question') {
    const c = $('#count'), done = S.players.filter(p => p.answered).length;
    if (c) c.innerHTML = `${done} / ${S.players.length} ont répondu${S.hurry ? ' · <span class="hurry">tout le monde a répondu, on passe à la suite !</span>' : ''}`;
  }
  if (S.phase === 'lobby' && host() && lobbyView === 'prep') {
    const why = !quiz || !quiz.items.length ? 'Récupérez d\'abord un quiz.'
      : quiz.items.some(it => it.rep === null) ? 'Chaque affirmation doit avoir sa réponse (VRAI ou FAUX).'
      : quiz.items.some(it => !String(it.texte).trim()) ? 'Une affirmation est vide.' : '';
    $('#why').textContent = why;
    $('#validate').disabled = !!why;
  }
  drawCtrl();
}

function drawCtrl() {
  const c = $('#ctrl');
  if (!host()) { c.innerHTML = ''; return; }
  let h = '';
  const qrBtn = S.phase !== 'lobby' ? `<button class="ghost" id="cQr">📱 QR code</button>` : '';
  if (S.phase === 'lobby' && lobbyView === 'welcome') h = `<button class="ghost" id="cPrep">✏️ Retour à la préparation</button><button class="primary" id="cStart" ${S.ready ? '' : 'disabled'} style="font-size:1.25em;padding:.7em 1.4em">▶ Lancer le quiz${S.players.length ? ` (${S.players.length} joueur${S.players.length > 1 ? 's' : ''})` : ''}</button>`;
  else if (S.phase === 'question') h = qrBtn + `<button class="ghost" id="cMenu">⏹ Partie…</button><button class="ghost" id="cMore">+30 s</button><button class="${S.paused ? 'primary' : ''}" id="cPause">${S.paused ? '▶ Reprendre' : '⏸ Pause'}</button><button id="cSkip">${S.qi + 1 < S.n ? 'Question suivante ⏭' : 'Terminer ⏭'}</button>`;
  else if (S.phase === 'correction') h = qrBtn + `<button class="ghost" id="cMenu">⏹ Partie…</button><button class="ghost" id="cPrev" ${S.ci ? '' : 'disabled'}>◀ Précédente</button><button class="primary" id="cNext">${S.ci + 1 < S.n ? 'Suivante ▶' : 'Voir le classement 🏆'}</button>`;
  else if (S.phase === 'ranking') h = qrBtn + `<button class="ghost" id="cBack">◀ Correction</button><button class="primary" id="cMenu">⏹ Partie…</button>`;
  if (c.dataset.h === h) return;
  c.dataset.h = h; c.innerHTML = h;
  const on = (id, f) => { const b = $('#' + id); if (b) b.onclick = f; };
  on('cPrep', () => { lobbyView = 'prep'; render(); });
  on('cQr', toggleQr);
  on('cStart', start);
  on('cMore', () => send({ t: 'more' }));
  on('cSkip', () => { if (confirm('Passer à la suite sans attendre la fin du temps ?')) send({ t: 'skip' }); });
  on('cPrev', () => send({ t: 'corr', dir: -1 }));
  on('cNext', () => send({ t: 'corr', dir: 1 }));
  on('cBack', () => send({ t: 'corr', dir: -1 }));
  on('cPause', () => send({ t: 'pause' }));
  on('cMenu', gameMenu);
}

// Menu « Partie » : arrêter, recommencer, changer de quiz…
function gameMenu() {
  if ($('#menuOverlay')) return;
  const q = S.phase === 'question';
  const opts = [
    q && ['finish', '🏁 Terminer ici', `Correction et classement des ${S.qi + 1} affirmation${S.qi ? 's' : ''} déjà jouée${S.qi ? 's' : ''}`],
    ['replay', '🔁 Recommencer le quiz', 'Depuis la question 1, mêmes joueurs, réponses effacées'],
    ['lobby', '⏹ Arrêter et revenir au QR code', 'Mêmes joueurs et même quiz ; on relancera plus tard'],
    ['change', '📝 Changer de quiz', 'Retour à la préparation, les joueurs restent connectés'],
    ['new', '🆕 Nouvelle partie', 'Tout repart de zéro : nouveau QR code, les joueurs doivent rescanner']
  ].filter(Boolean);
  const o = document.createElement('div'); o.id = 'menuOverlay';
  o.innerHTML = `<div class="menu"><h2>Partie</h2>${opts.map(([k, t, d]) => `<button data-k="${k}"><b>${t}</b><span class="mute">${d}</span></button>`).join('')}<button data-k="cancel" class="ghost">Annuler</button></div>`;
  o.onclick = e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const k = b ? b.dataset.k : 'cancel';
    o.remove();
    if (k === 'finish') send({ t: 'finish' });
    else if (k === 'replay') send({ t: 'replay' });
    else if (k === 'lobby') { lobbyView = 'welcome'; rendered = ''; send({ t: 'restart' }); }
    else if (k === 'change') { lobbyView = 'prep'; rendered = ''; send({ t: 'restart' }); }
    else if (k === 'new') newQuiz();
  };
  document.body.appendChild(o);
}

// QR code par-dessus l'écran, à tout moment (pour un retardataire) : bouton 📱 ou touche Q
function toggleQr() {
  let o = $('#qrOverlay');
  if (o) { o.remove(); return; }
  o = document.createElement('div'); o.id = 'qrOverlay';
  o.innerHTML = `<div class="qrbox"><img alt="QR code" src="${qrImg()}"><div class="url">${esc(joinUrl())}</div><p class="mute" style="margin:.4em 0 0">Touchez pour fermer</p></div>`;
  o.onclick = () => o.remove();
  document.body.appendChild(o);
}

function start() {
  audioUnlock();
  if (!S.players.length && !confirm('Aucun joueur inscrit. Lancer quand même (pour tester) ?')) return;
  clearTimeout(pushTimer);
  if (quiz) send({ t: 'quiz', quiz });
  send({ t: 'start' });
}

// chrono : barre + secondes, bips sur les 5 dernières
function frame() {
  requestAnimationFrame(frame);
  if (!S || S.phase !== 'question') { lastTickSec = null; return; }
  const left = S.paused ? S.paused.left : Math.max(0, S.endsAt - serverNow());
  const bar = $('#tbar'); if (!bar) return;
  bar.firstElementChild.style.width = Math.min(100, 100 * left / (S.duration * 1000)).toFixed(2) + '%';
  const pb = $('#pauseBanner'); if (pb) pb.classList.toggle('hidden', !S.paused);
  const sec = Math.ceil(left / 1000);
  bar.classList.toggle('low', sec <= 10);
  const el = $('#secs'); if (el) el.textContent = sec + ' s';
  if (sec !== lastTickSec) {
    if (lastTickSec !== null && sec <= 5 && sec > 0) sfx.tick();
    if (lastTickSec !== null && sec === 0) sfx.end();
    lastTickSec = sec;
  }
}
requestAnimationFrame(frame);

// clavier : → ou Espace = suivant, ← = précédent (pendant la correction)
addEventListener('keydown', e => {
  if (!S || !host() || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if ((e.key === 'q' || e.key === 'Q') && S.phase !== 'lobby') toggleQr();
  if ((e.key === 'p' || e.key === 'P' || e.key === ' ') && S.phase === 'question') { e.preventDefault(); send({ t: 'pause' }); }
  if (S.phase === 'correction' || S.phase === 'ranking') {
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); if (S.phase === 'correction') send({ t: 'corr', dir: 1 }); }
    if (e.key === 'ArrowLeft') send({ t: 'corr', dir: -1 });
  }
});
addEventListener('click', audioUnlock, { once: true });
$('#main').addEventListener('click', e => { const k = e.target.closest('[data-kick]'); if (k && confirm('Retirer ce joueur ?')) send({ t: 'kick', pid: k.dataset.kick }); });

keepAwake();
boot();
