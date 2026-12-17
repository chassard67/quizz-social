import { QuizRoom } from './room.js';
export { QuizRoom };

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const room = (env, code) => env.ROOMS.get(env.ROOMS.idFromName(code));
// seules les pages RF sont relayées (pas de proxy ouvert à tout internet)
const RF_HOST = /(^|\.)grouperf\.com$/i;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === '/api/new') {
      for (let i = 0; i < 10; i++) {
        const code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
        const r = await room(env, code).fetch(`https://room/${code}?exists=1`);
        if ((await r.text()) === '0') return Response.json({ code });
      }
      return Response.json({ error: 'Plus de codes libres, réessayez.' }, { status: 503 });
    }

    if (path === '/api/exists') {
      const code = (url.searchParams.get('code') || '').toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) return new Response('0');
      return room(env, code).fetch(`https://room/${code}?exists=1`);
    }

    // Récupère la page d'un article RF Paye ; la page TV en extrait le quiz
    if (path === '/api/rf') {
      let target;
      try { target = new URL(url.searchParams.get('url') || ''); } catch { return new Response('Adresse invalide.', { status: 400 }); }
      if (target.protocol !== 'https:' || !RF_HOST.test(target.hostname)) return new Response('Seules les pages RF (grouperf.com) sont acceptées.', { status: 400 });
      try {
        const r = await fetch(target.toString(), { headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'fr-FR,fr;q=0.9' }, redirect: 'follow' });
        if (!r.ok) return new Response(`Le site RF a répondu ${r.status}.`, { status: 502 });
        // octets bruts + jeu de caractères d'origine : la page RF n'est pas forcément en UTF-8, la TV décode
        return new Response(await r.arrayBuffer(), { headers: { 'Content-Type': 'application/octet-stream', 'X-Source-Type': r.headers.get('Content-Type') || '', 'Cache-Control': 'no-store' } });
      } catch (e) { return new Response('Impossible de joindre le site RF.', { status: 502 }); }
    }

    const ws = path.match(/^\/ws\/([A-Z]{4})$/i);
    if (ws) { const c = ws[1].toUpperCase(); return room(env, c).fetch(new Request(`https://room/${c}`, req)); }

    // lien court du QR code : /ABCD → page téléphone
    const short = path.match(/^\/([A-Z]{4})\/?$/);
    if (short) return Response.redirect(`${url.origin}/play?room=${short[1]}`, 302);

    return env.ASSETS.fetch(req);
  }
};
