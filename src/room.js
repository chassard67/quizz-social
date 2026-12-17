// Une partie = un Durable Object : garde l'état, parle aux écrans en WebSocket,
// et passe à la question suivante à la fin du chrono grâce aux alarmes.
// Une partie inactive depuis 24 h est effacée.
import { DurableObject } from 'cloudflare:workers';
import * as G from './game.js';

const IDLE_MS = 24 * 3600 * 1000;

export class QuizRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.s = null;
    ctx.blockConcurrencyWhile(async () => { this.s = (await ctx.storage.get('state')) || null; });
  }

  async fetch(req) {
    const url = new URL(req.url);
    const code = (url.pathname.split('/').pop() || '').toUpperCase();
    if (this.s && Date.now() - (this.s.lastAt || 0) > IDLE_MS && !this.ctx.getWebSockets().length) { await this.ctx.storage.deleteAll(); this.s = null; }
    if (url.searchParams.has('exists')) return new Response(this.s ? '1' : '0');
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket attendu', { status: 426 });
    if (!this.s) { this.s = G.createGame(code, Date.now()); await this.save(); }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: 'anon' });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object' || !this.s) return;
    const now = Date.now();
    if (msg.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', now })); return; }
    if (msg.t === 'hello') {
      let att;
      if (msg.role === 'tv') {
        if (!this.s.hostKey && msg.hostKey) { this.s.hostKey = String(msg.hostKey).slice(0, 64); await this.save(); }
        att = { role: 'tv', host: !!msg.hostKey && msg.hostKey === this.s.hostKey };
      } else att = { role: 'phone', pid: String(msg.pid || '').slice(0, 40) };
      ws.serializeAttachment(att);
      this.broadcast(); // présence à jour pour tout le monde
      return;
    }
    const att = ws.deserializeAttachment() || {};
    const err = G.handle(this.s, msg, { now, pid: att.pid, host: !!att.host, online: this.onlinePids() });
    if (err) ws.send(JSON.stringify({ t: 'error', text: err }));
    else { this.s.lastAt = now; await this.save(); this.broadcast(); }
  }

  async alarm() {
    if (!this.s) return;
    if (Date.now() - (this.s.lastAt || 0) > IDLE_MS) {
      for (const w of this.ctx.getWebSockets()) try { w.close(1000, 'partie expirée'); } catch {}
      await this.ctx.storage.deleteAll(); this.s = null; return;
    }
    if (G.tick(this.s, Date.now())) { this.s.lastAt = Date.now(); await this.save(); this.broadcast(); }
    else await this.schedule();
  }

  async webSocketClose(ws, code) { try { ws.close(code, 'bye'); } catch {} if (this.s) this.broadcast(); }
  async webSocketError() {}

  async save() { await this.ctx.storage.put('state', this.s); await this.schedule(); }
  async schedule() {
    const d = G.nextDeadline(this.s);
    await this.ctx.storage.setAlarm(d ? Math.max(d, Date.now() + 50) : (this.s.lastAt || Date.now()) + IDLE_MS + 60000);
  }

  onlinePids() {
    const out = [];
    for (const w of this.ctx.getWebSockets()) { if (w.readyState !== 1) continue; const a = w.deserializeAttachment() || {}; if (a.role === 'phone' && a.pid) out.push(a.pid); }
    return out;
  }

  broadcast() {
    const online = this.onlinePids();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() || {};
      if (!att.role || att.role === 'anon') continue;
      try { ws.send(JSON.stringify({ t: 'state', s: G.view(this.s, att, { online }) })); } catch {}
    }
  }
}
