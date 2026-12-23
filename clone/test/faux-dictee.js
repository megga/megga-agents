// Un faux service de transcription en direct, pour les essais de la dictée (src/porte/dictee.ts) : la seule route que la porte
// appelle, et des routes « __ » pour que les essais choisissent sa réponse (un jeton, une panne, un délai, une réponse sans
// jeton) et relisent ce que la porte a demandé. Rien ne sort : ce Worker répond lui-même.

let journal = [];
let mode = "jeton";
let n = 0;

const json = (v, statut = 200) => new Response(JSON.stringify(v), { status: statut, headers: { "content-type": "application/json" } });

export default {
  async fetch(r) {
    const u = new URL(r.url);
    if (u.pathname === "/__journal") {
      if (r.method === "DELETE") {
        journal = [];
        mode = "jeton";
        return json({ ok: true });
      }
      return json(journal);
    }
    if (u.pathname === "/__mode") {
      mode = (await r.json()).mode;
      return json({ ok: true });
    }
    journal.push({ methode: r.method, hote: u.host, chemin: u.pathname, requete: Object.fromEntries(u.searchParams), entetes: Object.fromEntries(r.headers) });
    // Le chemin demandé est noté et relu par les essais (ADRESSE_JETON) : il n'est pas répété ici.
    if (r.method !== "POST") return json({ detail: "introuvable" }, 404);
    // La porte ne doit jamais relayer ce corps : il porte un texte reconnaissable que les essais cherchent dans la réponse.
    if (mode === "panne") return json({ detail: "secret-du-service" }, 500);
    if (mode === "sans-jeton") return json({ detail: "secret-du-service" });
    if (mode === "mauvais-jeton") return json({ token: "court" });
    if (mode === "lent") {
      // Plus long que le délai que l'essai donne à la porte : elle abandonne avant.
      await new Promise((ok) => setTimeout(ok, 3_000));
      return json({ token: "sutkn_trop_tard" });
    }
    return json({ token: `sutkn_essai_${++n}` });
  },
};
