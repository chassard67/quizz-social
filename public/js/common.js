// Outils partagés TV + téléphones (repris du Grand N'importe Quiz)
export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
export const store = {
  get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

let offset = 0;
export const serverNow = () => Date.now() + offset;

// Connexion WebSocket avec reconnexion automatique
export function connect(room, hello, { onState, onError, onStatus }) {
  let ws, alive = false, retry = 0, lastMsgAt = 0, timer;
  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws/${room}`);
    ws.onopen = () => { retry = 0; alive = true; onStatus && onStatus(true); ws.send(JSON.stringify({ t: 'hello', ...hello() })); };
    ws.onmessage = e => {
      lastMsgAt = Date.now();
      const m = JSON.parse(e.data);
      if (m.t === 'state') { offset = m.s.now - Date.now(); onState(m.s); }
      else if (m.t === 'error') onError && onError(m.text);
    };
    ws.onclose = () => { alive = false; onStatus && onStatus(false); clearTimeout(timer); timer = setTimeout(open, Math.min(4000, 400 * ++retry)); };
  };
  open();
  setInterval(() => { if (alive) try { ws.send('{"t":"ping"}'); } catch {} }, 25000);
  // retour au premier plan : on reconnecte tout de suite (et on détecte les connexions « zombies » après une veille)
  const revive = () => {
    if (document.visibilityState !== 'visible') return;
    if (!ws || ws.readyState >= 2) { clearTimeout(timer); retry = 0; open(); }
    else if (ws.readyState === 1) {
      const t0 = Date.now(), dead = ws;
      try { dead.send(JSON.stringify({ t: 'hello', ...hello() })); } catch {}
      setTimeout(() => {
        if (ws !== dead || lastMsgAt >= t0) return;
        dead.onclose = null; try { dead.close(); } catch {}
        alive = false; onStatus && onStatus(false); clearTimeout(timer); retry = 0; open();
      }, 3000);
    }
  };
  document.addEventListener('visibilitychange', revive);
  addEventListener('online', revive);
  addEventListener('pageshow', revive);
  return { send: m => { if (alive) ws.send(JSON.stringify(m)); else onError && onError('Connexion perdue, on réessaie…'); } };
}

// Écran toujours allumé : Wake Lock, sinon petite vidéo muette en boucle
export function keepAwake() {
  let lock = null, video = null;
  const useVideo = () => {
    if (!video) {
      video = document.createElement('video');
      video.setAttribute('playsinline', ''); video.muted = true; video.loop = true;
      video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0';
      for (const [src, type] of [['/vendor/keepawake.webm', 'video/webm'], ['/vendor/keepawake.mp4', 'video/mp4']]) {
        const s = document.createElement('source'); s.src = src; s.type = type; video.appendChild(s);
      }
      document.body.appendChild(video);
    }
    video.play().catch(() => {});
  };
  const request = async () => {
    if (document.visibilityState !== 'visible') return;
    if ('wakeLock' in navigator) {
      if (lock && !lock.released) return;
      try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => setTimeout(request, 1000)); return; } catch {}
    }
    useVideo();
  };
  document.addEventListener('visibilitychange', request);
  addEventListener('pageshow', request);
  for (const ev of ['click', 'touchend', 'keydown']) addEventListener(ev, request, { passive: true });
  request();
}

export function toast(text, k = 'info', ms = 4500) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'toast ' + k; el.textContent = text;
  box.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
}

// Petits sons synthétisés
let ac;
export function audioUnlock() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch {} }
function tone(freq, dur, type = 'sine', vol = .15, when = 0) {
  if (!ac) return;
  const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur);
}
export const sfx = {
  tick: () => tone(1000, .06, 'square', .06),
  end: () => { tone(660, .25, 'triangle', .2); tone(440, .45, 'triangle', .2, .2); },
  start: () => { tone(660, .15, 'sine', .2); tone(990, .3, 'sine', .2, .15); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, .3, 'triangle', .2, i * .12))
};
