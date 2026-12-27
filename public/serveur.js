// Relie Frigo Chef à son serveur : un frigo par visiteur, partage par lien et IA.
window.FC_SEUL = true; window.FC_THREE = "/three.min.js";
(() => {
  let S = null, attente = [], abonnes = [], envois = 0;
  const DIT = { mauvais_lien: "Ce lien n'est plus valable. Demandez-en un nouveau.", trop_essais: "Trop d'essais. Réessayez dans une heure.", complet: "Tous les frigos sont pris pour l'instant.", offline: "Pas de connexion internet." };
  const api = async (method, path, body) => {
    let r; try { r = await fetch(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw { code: "offline" }; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { throw { ...d, code: d.code || "upstream_error" }; }
    return d;
  };
  const feu = () => abonnes.forEach(f => f());
  async function tirer() {
    if (envois) return;
    const d = await api("GET", "/api/etat?rev=" + (S?.rev || 0));
    if (envois) return;
    if (d.docs) { S = d; document.getElementById("porte")?.remove(); attente.splice(0).forEach(f => f()); feu(); }
  }
  const el = (t, p, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
  // écran plein : rejoindre un frigo, ou panne au démarrage
  function porte(titre, texte, bouton, action, sinon) {
    document.getElementById("porte")?.remove();
    const p = el("p", { textContent: texte }), b = el("button", { className: "cta", textContent: bouton }), d = el("div", { id: "porte" }, el("img", { src: "/icone-512.png", alt: "", width: 150 }), el("h1", { textContent: titre }), p, b);
    d.style.cssText = "position:fixed;inset:0;z-index:99;background:var(--bg);display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;text-align:center";
    d.firstChild.style.borderRadius = "34px"; p.style.cssText = "max-width:32ch;font-weight:700"; p.setAttribute("role", "status"); b.style.minWidth = "260px";
    b.onclick = async () => { b.disabled = true; try { await action(); } catch (x) { p.textContent = DIT[x.code] || "Ça n'a pas marché. Réessayez."; } b.disabled = false; };
    if (sinon) d.append(el("button", { className: "lien", textContent: "Garder mon frigo", onclick() { d.remove(); sinon(); } }));
    document.body.append(d);
  }
  async function demarrer() {
    try { await tirer(); } catch (e) { if (e.code !== "login") throw e; await api("POST", "/api/ouvrir", {}); await tirer(); }
  }
  const lancer = () => demarrer().catch(e => porte("Frigo Chef", DIT[e.code] || "Pas de connexion. Réessayez.", "Réessayer", demarrer));
  const codeDe = t => String(t).match(/(?:rejoindre=|^\s*)([0-9a-f]{24})\s*$/)?.[1];
  const entrer = async code => { await api("POST", "/api/rejoindre", { code }); localStorage.clear(); location.replace("/"); };
  addEventListener("DOMContentLoaded", () => {
    const code = codeDe(location.hash);
    if (code) { history.replaceState(null, "", "/"); porte("On partage le frigo ?", "Vous verrez le même stock et le même carnet que la personne qui vous a envoyé ce lien. Votre frigo actuel sur ce téléphone sera remplacé.", "Rejoindre ce frigo", () => entrer(code), lancer); }
    else lancer();
    const champ = el("input", { type: "text", id: "lien-recu", autocomplete: "off", placeholder: "Collez le lien reçu" }), info = el("p", { textContent: "La personne qui ouvre ce lien voit et modifie le même frigo et le même carnet. Il marche 7 jours." });
    const x = el("button", { className: "x", textContent: "×", ariaLabel: "Fermer" }), env = el("button", { className: "cta", textContent: "Envoyer mon lien" }), ok = el("button", { className: "alt", textContent: "Rejoindre" }), titre = el("h2", { className: "g", textContent: "Partager ce frigo" }), lab = el("label", { htmlFor: "lien-recu", textContent: "Vous avez reçu un lien ?" });
    const dlg = el("dialog", { ariaLabel: "Partager ce frigo" }, el("div", { className: "d" }, el("div", { className: "row" }, titre, x), info, env, el("h3", {}, lab), champ, ok));
    info.style.margin = "8px 0 14px"; info.setAttribute("role", "status"); env.style.width = ok.style.width = "100%"; ok.style.cssText += ";margin-top:10px;background:var(--soft)";
    x.onclick = () => dlg.close();
    // le lien est préparé à l'ouverture : le menu de partage exige un toucher immédiat
    let url = "";
    const prepare = () => { env.disabled = true; url = ""; api("POST", "/api/lien", {}).then(r => { url = location.origin + "/#rejoindre=" + r.code; env.disabled = false; }, e => { info.textContent = DIT[e.code] || "Lien indisponible. Réessayez."; }); };
    env.onclick = async () => { try { if (navigator.share) return await navigator.share({ title: "Frigo Chef", text: "Rejoignez mon frigo", url }); await navigator.clipboard.writeText(url); info.textContent = "Lien copié. Collez-le dans un message."; } catch (e) { if (e?.name !== "AbortError") { info.textContent = url; } } };
    ok.onclick = () => { const c = codeDe(champ.value); if (!c) { info.textContent = DIT.mauvais_lien; return; } ok.disabled = true; entrer(c).catch(e => { ok.disabled = false; info.textContent = DIT[e.code] || "Ça n'a pas marché. Réessayez."; }); };
    const b = el("button", { className: "alt", id: "partage-frigo", textContent: "Partager ce frigo", onclick() { dlg.showModal(); prepare(); } }); b.style.cssText = "width:100%;margin-top:10px";
    document.getElementById("regler").after(b); document.body.append(dlg);
  });
  const essai = () => tirer().catch(() => {});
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
