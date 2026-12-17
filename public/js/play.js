// Téléphone : prénom, puis deux gros boutons VRAI / FAUX pendant chaque question.
import { $, esc, uid, store, connect, keepAwake, toast, serverNow } from './common.js';

const room = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
let S = null, rendered = '', net = null;
let me = store.get('qs-player') || {};
if (!me.pid) { me.pid = uid(); store.set('qs-player', me); }
const send = m => net && net.send(m);

if (!/^[A-Z]{4}$/.test(room)) {
  $('#main').innerHTML = '<div class="center"><h1>Oups</h1><p class="mute">Scannez le QR code affiché sur la télé.</p></div>';
} else {
  net = connect(room, () => ({ role: 'phone', pid: me.pid }), {
    onState: s => {
      S = s;
      // déjà inscrit sur cette partie (rechargement, téléphone en veille) : rien à refaire
      // inscrit sur une partie précédente avec ce prénom : on réinscrit tout seul
      if (!S.me && me.name && me.room !== room) { me.room = room; store.set('qs-player', me); send({ t: 'join', name: me.name }); }
      render();
    },
    onError: t => toast(t, 'error'),
    onStatus: ok => $('#conn').classList.toggle('hidden', ok)
  });
  keepAwake();
}

function render() {
  $('#who').innerHTML = S.me ? esc(S.me.name) : '';
  const key = !S.me ? 'join' : S.phase === 'question' ? 'q' + S.qi : S.phase === 'correction' ? 'c' + S.ci : S.phase;
  if (key !== rendered) { rendered = key; draw(); }
  update();
}

function draw() {
  const m = $('#main');
  if (!S.me) {
    m.innerHTML = `<div class="center">
      <h1>Bienvenue !</h1>
      <p class="mute">${S.theme ? 'Quiz : ' + esc(S.theme) : 'Entrez votre prénom pour participer.'}</p>
      <input id="name" maxlength="24" autocomplete="given-name" placeholder="Votre prénom" value="${esc(me.name || '')}">
      <button class="primary" id="join">C'est parti</button></div>`;
    const go = () => {
      const n = $('#name').value.trim();
      if (!n) return toast('Indiquez votre prénom.', 'error');
      me.name = n; me.room = room; store.set('qs-player', me);
      send({ t: 'join', name: n });
    };
    $('#join').onclick = go;
    $('#name').onkeydown = e => { if (e.key === 'Enter') go(); };
    return;
  }
  if (S.phase === 'lobby') {
    m.innerHTML = `<div class="center"><h1>C'est noté, ${esc(S.me.name)} 👍</h1>
      <p class="mute big">${S.theme ? esc(S.theme) + '<br>' : ''}Le quiz va bientôt commencer.<br>Regardez la télé !</p>
      <p class="hint">Gardez cette page ouverte.</p></div>`;
  } else if (S.phase === 'question') {
    m.innerHTML = `<div class="hint">Question ${S.qi + 1} / ${S.n}${S.item.rub ? ' · ' + esc(S.item.rub) : ''}</div>
      <div class="timer" id="tbar"><i></i></div>
      <div class="stmt">${esc(S.item.texte)}</div>
      <div id="pauseBanner" class="pauseBanner hidden">⏸ Pause</div>
      <div class="vf" id="vf"><button class="v" data-v="1">VRAI</button><button class="f" data-v="0">FAUX</button></div>
      <div class="hint" id="hint"></div>`;
    $('#vf').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (navigator.vibrate) navigator.vibrate(30);
      send({ t: 'answer', qi: S.qi, v: b.dataset.v === '1' });
    };
  } else if (S.phase === 'correction') {
    const it = S.item, a = S.me.answer;
    const ok = a === it.rep;
    m.innerHTML = `<div class="hint">Correction ${S.ci + 1} / ${S.n}${it.rub ? ' · ' + esc(it.rub) : ''}</div>
      <div class="stmt">${esc(it.texte)}</div>
      <div class="corrline"><span class="res">${a === undefined ? '⏳' : ok ? '✅' : '❌'}</span>
        <span><span class="big">Réponse : <b class="${it.rep ? 'vrai' : 'faux'}">${it.rep ? 'VRAI' : 'FAUX'}</b></span><br>
        <span class="mute">${a === undefined ? 'Vous n\'avez pas répondu.' : `Vous avez répondu ${a ? 'VRAI' : 'FAUX'}.`}</span></span></div>
      ${it.expl ? `<div class="expl">${esc(it.expl)}</div>` : ''}`;
  } else if (S.phase === 'ranking') {
    const mine = S.ranking.find(r => r.me);
    m.innerHTML = `<div class="center">
      <h1>${mine ? (mine.rank === 1 ? '🥇' : mine.rank === 2 ? '🥈' : mine.rank === 3 ? '🥉' : '') + ' ' + mine.rank + (mine.rank === 1 ? 'er' : 'e') : 'Classement'}</h1>
      ${mine ? `<p class="big">${mine.score} bonne${mine.score > 1 ? 's' : ''} réponse${mine.score > 1 ? 's' : ''} sur ${S.n}</p>` : ''}
      <ol class="rk">${S.ranking.map(r => `<li class="${r.me ? 'me' : ''}">${esc(r.name)} — ${r.score}</li>`).join('')}</ol></div>`;
  }
}

function update() {
  if (S.phase === 'question' && S.me) {
    const vf = $('#vf'); if (!vf) return;
    const a = S.me.answer;
    vf.classList.toggle('dim', a !== undefined);
    vf.querySelector('.v').classList.toggle('on', a === true);
    vf.querySelector('.f').classList.toggle('on', a === false);
    $('#hint').textContent = a === undefined ? 'Vrai ou faux ?' : S.hurry ? 'Tout le monde a répondu : question suivante !' : 'Réponse enregistrée. Vous pouvez changer d\'avis jusqu\'à la fin du temps.';
  }
}

function frame() {
  requestAnimationFrame(frame);
  if (!S || S.phase !== 'question') return;
  const bar = $('#tbar'); if (!bar) return;
  const left = S.paused ? S.paused.left : Math.max(0, S.endsAt - serverNow());
  bar.firstElementChild.style.width = Math.min(100, 100 * left / (S.duration * 1000)).toFixed(2) + '%';
  const pb = $('#pauseBanner'); if (pb) pb.classList.toggle('hidden', !S.paused);
  bar.classList.toggle('low', left <= 10000);
  const vf = $('#vf'); if (vf && left <= 0) vf.querySelectorAll('button').forEach(b => { b.disabled = true; });
}
requestAnimationFrame(frame);
