// Frigo Chef : un frigo partagé, protégé par un code (secret CODE), base D1 et IA gratuite de Cloudflare.
const MODELE = "@cf/google/gemma-4-26b-a4b-it";
const IA_PAR_JOUR = 150, ESSAIS_PAR_HEURE = 15, JOUR = 864e5;
const CHEMIN = /^(frigo\/etat|recettes\/[A-Za-z0-9_-]{1,40})$/;
const enc = new TextEncoder();
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const non = (code, status = 400) => json({ code }, status);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const sha = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const pareil = (a, b) => a.length === b.length && crypto.subtle.timingSafeEqual(enc.encode(a), enc.encode(b));
const corps = async req => { const v = await req.json().catch(() => null); return v && typeof v === "object" ? v : {}; };
let pret = false;
async function init(db) {
  if (pret) return;
  await db.batch(["CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, exp INTEGER NOT NULL)", "CREATE TABLE IF NOT EXISTS docs(path TEXT PRIMARY KEY, data TEXT NOT NULL)", "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, n INTEGER NOT NULL)"].map(s => db.prepare(s)));
  pret = true;
}
const plus = (db, k) => db.prepare("INSERT INTO meta VALUES(?,1) ON CONFLICT(k) DO UPDATE SET n=n+1").bind(k);
const lis = async (db, k) => (await db.prepare("SELECT n FROM meta WHERE k=?").bind(k).first("n")) || 0;

async function entrer(req, env, url) {
  const db = env.DB, h = Math.floor(Date.now() / 36e5), k = `essai:${h}:${req.headers.get("cf-connecting-ip") || "local"}`;
  if (await lis(db, k) >= ESSAIS_PAR_HEURE) return non("trop_essais", 429);
  // changer CODE déconnecte tous les appareils : l'empreinte du code fait partie de la session
  const code = String((await corps(req)).code || "").trim();
  if (!pareil(await sha(code), await sha(env.CODE))) { await db.batch([plus(db, k), db.prepare("DELETE FROM meta WHERE k LIKE 'essai:%' AND k NOT LIKE ?").bind(`essai:${h}:%`)]); return non("mauvais_code", 401); }
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await db.batch([db.prepare("INSERT INTO sessions VALUES(?,?)").bind(await sha(token + env.CODE), Date.now() + 365 * JOUR), db.prepare("DELETE FROM sessions WHERE exp<?").bind(Date.now())]);
  return json({ ok: true }, 200, { "set-cookie": `frigo=${token}; Path=/; HttpOnly;${url.protocol === "https:" ? " Secure;" : ""} SameSite=Lax; Max-Age=31536000` });
}
async function connu(req, env) {
  const t = (req.headers.get("cookie") || "").match(/(?:^|;\s*)frigo=([0-9a-f]{64})/)?.[1];
  return t && await env.DB.prepare("SELECT 1 AS x FROM sessions WHERE token=? AND exp>?").bind(await sha(t + env.CODE), Date.now()).first("x");
}
async function etat(url, env) {
  const rev = await lis(env.DB, "rev") + 1;
  if (+url.searchParams.get("rev") === rev) return json({ rev });
  const { results } = await env.DB.prepare("SELECT path,data FROM docs").all();
  return json({ rev, docs: Object.fromEntries(results.map(r => [r.path, JSON.parse(r.data)])) });
}
async function doc(req, env, p) {
  if (!CHEMIN.test(p)) return non("chemin");
  const db = env.DB;
  if (req.method === "DELETE") { await db.batch([db.prepare("DELETE FROM docs WHERE path=?").bind(p), plus(db, "rev")]); return json({ ok: true }); }
  if (req.method !== "PUT") return non("methode", 405);
  const t = await req.text(); if (t.length > 60000) return non("trop_gros", 413);
  let v; try { v = JSON.parse(t); } catch { return non("json"); }
  if (!v || typeof v !== "object" || Array.isArray(v)) return non("json");
  if (await db.prepare("SELECT COUNT(*) AS n FROM docs").first("n") > 5000) return non("trop_gros", 413);
  await db.batch([db.prepare("INSERT INTO docs VALUES(?1,?2) ON CONFLICT(path) DO UPDATE SET data=?2").bind(p, JSON.stringify(v)), plus(db, "rev")]);
  return json({ ok: true });
}
async function ia(req, env) {
  if (+(req.headers.get("content-length") || 0) > 6e6) return non("prompt_too_large", 413);
  const { messages } = await corps(req), k = "ia:" + new Date().toISOString().slice(0, 10);
  if (!Array.isArray(messages) || !messages.length || messages.length > 30) return non("invalid_request");
  if (await lis(env.DB, k) >= IA_PAR_JOUR) return non("day_limit", 429);
  await plus(env.DB, k).run();
  const part = c => c?.type === "image" ? { type: "image_url", image_url: { url: "data:image/jpeg;base64," + c.data } } : { type: "text", text: String(c?.text ?? "") };
  const m = messages.map(x => ({ role: x?.role === "assistant" ? "assistant" : "user", content: Array.isArray(x?.content) ? x.content.map(part) : String(x?.content ?? "") }));
  try {
    const d = await env.AI.run(MODELE, { messages: m, max_completion_tokens: 6000, chat_template_kwargs: { enable_thinking: false } });
    const t = d?.choices?.[0]?.message?.content ?? d?.response, text = (typeof t === "string" ? t : t ? JSON.stringify(t) : "").trim();
    return text ? json({ text }) : non("upstream_error", 502);
  } catch (e) {
    const t = String(e?.message || e); console.log("ia", t);
    return /neurons|4006|allocation/i.test(t) ? non("day_limit", 429) : /429|3040|capacity/i.test(t) ? non("rate_limited", 502) : non("upstream_error", 502);
  }
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname, post = req.method === "POST";
    if (!p.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      if ((env.CODE || "").length < 12) return non("reglage", 503);
      if (req.method !== "GET" && req.headers.get("origin") !== url.origin) return non("origine", 403);
      await init(env.DB);
      if (p === "/api/entrer" && post) return await entrer(req, env, url);
      if (!await connu(req, env)) return non("login", 401);
      if (p === "/api/etat" && req.method === "GET") return await etat(url, env);
      if (p.startsWith("/api/doc/")) return await doc(req, env, p.slice(9));
      if (p === "/api/ia" && post) return await ia(req, env);
      return non("introuvable", 404);
    } catch (e) { console.log("erreur", e?.message); return non("upstream_error", 500); }
  },
};
