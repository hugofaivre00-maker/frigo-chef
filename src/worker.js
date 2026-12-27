// Frigo Chef : ouvert à tous, un frigo par visiteur, partagé par lien. Base D1 et IA gratuite de Cloudflare.
const MODELE = "@cf/google/gemma-4-26b-a4b-it";
const IA_TOTAL = 200, IA_FRIGO = 60, FRIGOS_MAX = 500, NOUVEAUX_PAR_HEURE = 10, JOUR = 864e5;   // garde-fous du quota gratuit, par jour
const CHEMIN = /^(frigo\/etat|recettes\/[A-Za-z0-9_-]{1,40})$/;
const enc = new TextEncoder();
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const non = (code, status = 400) => json({ code }, status);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const sha = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const corps = async req => { const v = await req.json().catch(() => null); return v && typeof v === "object" ? v : {}; };
const hasard = n => hex(crypto.getRandomValues(new Uint8Array(n)));
let pret = false;
async function init(db) {
  if (pret) return;
  await db.batch(["CREATE TABLE IF NOT EXISTS acces(token TEXT PRIMARY KEY, f TEXT NOT NULL, exp INTEGER NOT NULL)", "CREATE TABLE IF NOT EXISTS liens(code TEXT PRIMARY KEY, f TEXT NOT NULL, exp INTEGER NOT NULL)", "CREATE TABLE IF NOT EXISTS frigos(id TEXT PRIMARY KEY, cree INTEGER NOT NULL)", "CREATE TABLE IF NOT EXISTS contenu(f TEXT NOT NULL, path TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(f,path))", "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, n INTEGER NOT NULL)"].map(s => db.prepare(s)));
  pret = true;
}
const plus = (db, k) => db.prepare("INSERT INTO meta VALUES(?,1) ON CONFLICT(k) DO UPDATE SET n=n+1").bind(k);
const lis = async (db, k) => (await db.prepare("SELECT n FROM meta WHERE k=?").bind(k).first("n")) || 0;

const cookie = (token, url) => `frigo=${token}; Path=/; HttpOnly;${url.protocol === "https:" ? " Secure;" : ""} SameSite=Lax; Max-Age=31536000`;
async function session(env, url, f) {
  const token = hasard(32);
  await env.DB.batch([env.DB.prepare("INSERT INTO acces VALUES(?,?,?)").bind(await sha(token), f, Date.now() + 365 * JOUR), env.DB.prepare("DELETE FROM acces WHERE exp<?").bind(Date.now())]);
  return json({ ok: true }, 200, { "set-cookie": cookie(token, url) });
}
// essais limités par adresse, dont on ne garde qu'une empreinte
async function limite(req, env, quoi, max) {
  const db = env.DB, h = Math.floor(Date.now() / 36e5), k = `h:${h}:${quoi}:${(await sha(h + (req.headers.get("cf-connecting-ip") || "local"))).slice(0, 20)}`;
  if (await lis(db, k) >= max) return true;
  await db.batch([plus(db, k), db.prepare("DELETE FROM meta WHERE k LIKE 'h:%' AND k NOT LIKE ?").bind(`h:${h}:%`)]);
}
async function ouvrir(req, env, url) {
  if (await limite(req, env, "ouvrir", NOUVEAUX_PAR_HEURE)) return non("trop_essais", 429);
  await env.DB.prepare("DELETE FROM frigos WHERE cree<? AND id NOT IN (SELECT f FROM contenu)").bind(Date.now() - 7 * JOUR).run();
  const id = hasard(10), r = await env.DB.prepare("INSERT INTO frigos SELECT ?,? WHERE (SELECT COUNT(*) FROM frigos)<?").bind(id, Date.now(), FRIGOS_MAX).run();
  return r.meta.changes ? session(env, url, id) : non("complet", 403);
}
async function rejoindre(req, env, url) {
  if (await limite(req, env, "rejoindre", 20)) return non("trop_essais", 429);
  const f = await env.DB.prepare("SELECT f FROM liens WHERE code=? AND exp>?").bind(await sha(String((await corps(req)).code || "")), Date.now()).first("f");
  return f ? session(env, url, f) : non("mauvais_lien", 404);
}
async function lien(env, f) {
  const code = hasard(12);
  await env.DB.batch([env.DB.prepare("INSERT INTO liens VALUES(?,?,?)").bind(await sha(code), f, Date.now() + 7 * JOUR), env.DB.prepare("DELETE FROM liens WHERE exp<?").bind(Date.now())]);
  return json({ code });
}
async function connu(req, env) {
  const t = (req.headers.get("cookie") || "").match(/(?:^|;\s*)frigo=([0-9a-f]{64})/)?.[1];
  return t && await env.DB.prepare("SELECT f FROM acces WHERE token=? AND exp>?").bind(await sha(t), Date.now()).first("f");
}
// un appareil qui revient garde son frigo : la session repart pour un an
async function prolonger(req, env, url, rep) {
  const t = (req.headers.get("cookie") || "").match(/(?:^|;\s*)frigo=([0-9a-f]{64})/)[1];
  const r = await env.DB.prepare("UPDATE acces SET exp=? WHERE token=? AND exp<?").bind(Date.now() + 365 * JOUR, await sha(t), Date.now() + 300 * JOUR).run();
  if (r.meta.changes) rep.headers.set("set-cookie", cookie(t, url));
  return rep;
}
async function etat(url, env, f) {
  const rev = await lis(env.DB, "rev:" + f) + 1;
  if (+url.searchParams.get("rev") === rev) return json({ rev });
  const { results } = await env.DB.prepare("SELECT path,data FROM contenu WHERE f=?").bind(f).all();
  return json({ rev, docs: Object.fromEntries(results.map(r => [r.path, JSON.parse(r.data)])) });
}
async function doc(req, env, f, p) {
  if (!CHEMIN.test(p)) return non("chemin");
  const db = env.DB;
  if (req.method === "DELETE") { await db.batch([db.prepare("DELETE FROM contenu WHERE f=? AND path=?").bind(f, p), plus(db, "rev:" + f)]); return json({ ok: true }); }
  if (req.method !== "PUT") return non("methode", 405);
  const t = await req.text(); if (t.length > 60000) return non("trop_gros", 413);
  let v; try { v = JSON.parse(t); } catch { return non("json"); }
  if (!v || typeof v !== "object" || Array.isArray(v)) return non("json");
  if (await db.prepare("SELECT COUNT(*) AS n FROM contenu WHERE f=?").bind(f).first("n") > 1000) return non("trop_gros", 413);
  await db.batch([db.prepare("INSERT INTO contenu VALUES(?1,?2,?3) ON CONFLICT(f,path) DO UPDATE SET data=?3").bind(f, p, JSON.stringify(v)), plus(db, "rev:" + f)]);
  return json({ ok: true });
}
async function ia(req, env, f) {
  const brut = await req.text().catch(() => "");
  if (brut.length > 6e6) return non("prompt_too_large", 413);
  let messages; try { messages = JSON.parse(brut)?.messages; } catch {}
  const j = "ia:" + new Date().toISOString().slice(0, 10), k = j + ":" + f;
  if (!Array.isArray(messages) || !messages.length || messages.length > 30) return non("invalid_request");
  const texte = messages.flatMap(x => Array.isArray(x?.content) ? x.content.map(c => c?.text ?? "") : [x?.content ?? ""]).join("");
  if (texte.length > 60000) return non("prompt_too_large", 413);
  if (await lis(env.DB, j) >= IA_TOTAL || await lis(env.DB, k) >= IA_FRIGO) return non("day_limit", 429);
  await env.DB.batch([plus(env.DB, j), plus(env.DB, k), env.DB.prepare("DELETE FROM meta WHERE k LIKE 'ia:%' AND k NOT LIKE ?").bind(j + "%")]);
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
      if (req.method !== "GET" && req.headers.get("origin") !== url.origin) return non("origine", 403);
      await init(env.DB);
      if (p === "/api/rejoindre" && post) return await rejoindre(req, env, url);
      const f = await connu(req, env);
      if (p === "/api/ouvrir" && post) return f ? json({ ok: true }) : await ouvrir(req, env, url);
      if (!f) return non("login", 401);
      if (p === "/api/etat" && req.method === "GET") return await prolonger(req, env, url, await etat(url, env, f));
      if (p.startsWith("/api/doc/")) return await doc(req, env, f, p.slice(9));
      if (p === "/api/ia" && post) return await ia(req, env, f);
      if (p === "/api/lien" && post) return await lien(env, f);
      return non("introuvable", 404);
    } catch (e) { console.log("erreur", e?.message); return non("upstream_error", 500); }
  },
};
