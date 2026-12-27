// Relie Frigo Chef à son serveur : code d'entrée, données partagées et IA.
window.FC_SEUL = true; window.FC_THREE = "/three.min.js";
(() => {
  let S = null, attente = [], abonnes = [], envois = 0;
  const DIT = { mauvais_code: "Ce n'est pas le bon code.", trop_essais: "Trop d'essais. Réessayez dans une heure.", offline: "Pas de connexion internet.", reglage: "Il manque le secret CODE (12 caractères minimum) dans Cloudflare." };
  const api = async (method, path, body) => {
    let r; try { r = await fetch(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw { code: "offline" }; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { if (d.code === "login") porte(); throw { ...d, code: d.code || "upstream_error" }; }
    return d;
  };
  const feu = () => abonnes.forEach(f => f());
  async function tirer() {
    if (envois) return;
    const d = await api("GET", "/api/etat?rev=" + (S?.rev || 0));
    if (envois) return;
    if (d.docs) { S = d; document.getElementById("porte")?.remove(); attente.splice(0).forEach(f => f()); feu(); }
  }
  function porte(message) {
    if (document.getElementById("porte")) return;
    const d = document.createElement("form"); d.id = "porte";
    d.style.cssText = "position:fixed;inset:0;z-index:99;background:var(--bg);display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;text-align:center";
    d.innerHTML = '<img src="/icone-512.png" alt="" width="150" style="border-radius:34px"><h1 style="font-size:36px">Frigo Chef</h1><label for="code-porte">Le code de la maison</label><input id="code-porte" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" style="text-align:center;max-width:300px"><button class="cta" style="width:100%;max-width:300px">Ouvrir le frigo</button><p role="alert" style="min-height:24px;font-weight:800;color:var(--acc)"></p>';
    const p = d.querySelector("p"), b = d.querySelector("button"); p.textContent = message || "";
    d.onsubmit = async e => { e.preventDefault(); b.disabled = true; p.textContent = ""; try { await api("POST", "/api/entrer", { code: d.querySelector("input").value }); S = null; await tirer(); } catch (x) { p.textContent = DIT[x.code] || "Ça n'a pas marché. Réessayez."; } b.disabled = false; };
    document.body.append(d);
  }
  const essai = () => tirer().catch(e => { if (!S && e.code !== "login") porte(DIT[e.code] || "Pas de connexion. Réessayez."); });
  addEventListener("DOMContentLoaded", essai);
  setInterval(() => { if (S && !document.hidden) essai(); }, 15000);
  document.addEventListener("visibilitychange", () => { if (S && !document.hidden) essai(); });

  const ouvert = () => new Promise(ok => S ? ok() : attente.push(ok)), metadata = { fromCache: false };
  const photo = p => ({ id: p.split("/")[1], exists: p in S.docs, data: () => structuredClone(S.docs[p]), metadata });
  const ecrit = async (m, p, v, ici) => { ici(); feu(); envois++; try { await api(m, "/api/doc/" + p, v); } finally { envois--; } };
  const suivre = f => { abonnes.push(f); setTimeout(f); return () => { abonnes = abonnes.filter(x => x !== f); }; };
  const db = {
    doc: p => ({ onSnapshot: f => suivre(() => f(photo(p))), set: v => ecrit("PUT", p, v, () => { S.docs[p] = structuredClone(v); }), delete: () => ecrit("DELETE", p, undefined, () => { delete S.docs[p]; }) }),
    collection: c => { let tri = "", sens = 1, max = 1e9; const q = { orderBy: (k, s) => (tri = k, sens = s === "desc" ? -1 : 1, q), limit: n => (max = n, q), onSnapshot: f => suivre(() => { let l = Object.keys(S.docs).filter(p => p.startsWith(c + "/")).map(photo); if (tri) l.sort((a, b) => sens * ((a.data()[tri] || 0) - (b.data()[tri] || 0))); l = l.slice(0, max); f({ docs: l, empty: !l.length, metadata }); }) }; return q; },
  };
  const b64 = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = ko; r.readAsDataURL(b); });
  const sample = async (entree, o = {}) => {
    const m = [];
    for (const t of typeof entree === "string" ? [{ role: "user", content: entree }] : entree) if (m.length && m.at(-1).role === t.role) m.at(-1).content += "\n\n" + t.content; else m.push({ role: t.role, content: t.content });
    if (o.images?.length) m.at(-1).content = [...await Promise.all([...o.images].map(async b => ({ type: "image", data: await b64(b) }))), { type: "text", text: m.at(-1).content }];
    const stop = new Promise((_, ko) => { if (o.signal?.aborted) ko({ code: "cancelled" }); o.signal?.addEventListener("abort", () => ko({ code: "cancelled" })); });
    const { text } = await Promise.race([api("POST", "/api/ia", { messages: m }), stop]);
    o.onText?.({ text, delta: text }); return { text, truncated: false };
  };
  sample.json = async (p, o) => {
    const { text } = await sample(p + "\nRéponds uniquement avec le JSON demandé, sans autre texte.", o);
    for (const t of [text, text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1], text.slice(text.search(/[[{]/), Math.max(text.lastIndexOf("}"), text.lastIndexOf("]")) + 1)]) try { if (t) return JSON.parse(t); } catch {}
    throw { code: "invalid_json" };
  };
  sample.limits = async () => ({ images: { maxCount: 1 } });
  window.claude = { use: async n => { await ouvert(); return n === "db" ? db : n === "sample" ? sample : null; } };
})();
