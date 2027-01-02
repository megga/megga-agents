// Les biens du site d'exemple : la page d'une référence publiée, la même absence pour toutes les autres, et les références reconnues dans
// un message.

import { describe, expect, it } from "vitest";
import { Biens } from "../../entreprises/site-exemple/biens";
import { BIENS_EXEMPLE } from "../../entreprises/site-exemple/biens-exemple";
import { demande, M_HORAIRES, rendu } from "./avec-gestes";
import { rang } from "./equipe";
import type { Json } from "./outils";
import { converser, dit, site, type Site } from "./site-exemple";

const HTML = `<img src=x onerror="alert('1')">&amp;`;
const voir = (s: Site, chemin: string) => s.demander(chemin, null, { methode: "GET", origine: null, type: null });
const morceaux = async (s: Site, texte: string) => {
  const n = await s.ouvert();
  s.aLaPlace = () => new Response(JSON.stringify({ messages: [{ rang: rang(2), auteur: "agent", genre: "texte", texte, le: 1 }], rang: rang(2), en_cours: false }));
  const r = await n.lire();
  s.aLaPlace = null;
  return { r, morceaux: r.corps.messages[0].morceaux as Json[] };
};
const LIEN = (ref: string) => ({ texte: ref, lien: `/biens/${ref}` });

describe("la page d'un bien", () => {
  it("s'ouvre par sa référence, nue, sous une politique de contenu stricte", async () => {
    const r = await voir(await site(), "/biens/VT-301");
    expect(r.statut).toBe(200);
    expect(r.texte).toContain("<h1>VT-301");
    expect(Object.fromEntries(r.entetes)).toMatchObject({
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    });
  });

  it("échappe tout ce que la liste contient", async () => {
    const t = await new Biens([{ ref: "VT-9", etat: "publie", titre: HTML, description: `</p><script>alert(1)</script>${HTML}` }]).page("VT-9").text();
    expect(t).not.toMatch(/<(img|script)/);
    expect(t.split("&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;amp;").length).toBe(4);
  });

  it("inconnue, retirée, privée ou mal écrite : la même réponse, à l'octet près", async () => {
    const s = await site();
    const etats = new Set(BIENS_EXEMPLE.map((b) => b.etat));
    expect(etats).toEqual(new Set(["publie", "retire", "prive"]));
    const refs = [...BIENS_EXEMPLE.filter((b) => b.etat !== "publie").map((b) => b.ref), "VT-999999", "vt-301", "VT-301/", "VT-301%20", "%56T-301", "constructor", "__proto__", "", "javascript:alert(1)", encodeURIComponent(HTML), "VT-301<b>"];
    const reponses = await Promise.all(refs.map((ref) => voir(s, `/biens/${ref}`)));
    const vue = (r: (typeof reponses)[number]) => JSON.stringify([r.statut, r.texte, [...r.entetes]]);
    expect(new Set(reponses.map(vue)).size).toBe(1);
    expect(reponses[0].statut).toBe(404);
    for (const chemin of ["/", "/ailleurs", "/conversation/ecrire"]) expect(vue(await voir(s, chemin))).toBe(vue(reponses[0]));
  });

  it("une liste qui se contredit, ou dont une référence sort de sa forme, ne se charge pas", () => {
    const b = { etat: "publie", titre: "t", description: "d" } as const;
    expect(() => new Biens([{ ref: "VT-1", ...b }, { ref: "VT-1", ...b, etat: "prive" }])).toThrow("VT-1");
    for (const ref of ["VT-", "VT-1/../x", 'VT-1"', "AB-1", "javascript:1"]) expect(() => new Biens([{ ref, ...b }]), ref).toThrow();
  });
});

describe("une référence dans un message", () => {
  it("publiée, elle ouvre sa page ; retirée, privée ou inconnue, elle reste du texte", async () => {
    const s = await site();
    expect((await morceaux(s, "Voyez VT-301, puis VT-302.")).morceaux).toEqual([{ texte: "Voyez " }, LIEN("VT-301"), { texte: ", puis " }, LIEN("VT-302"), { texte: "." }]);
    for (const { ref } of [...BIENS_EXEMPLE.filter((b) => b.etat !== "publie"), { ref: "VT-999999" }]) expect((await morceaux(s, `Et ${ref} ?`)).morceaux, ref).toEqual([{ texte: `Et ${ref} ?` }]);
  });

  it("un lien écrit par l'agent reste du texte, même s'il contient une référence", async () => {
    const s = await site();
    for (const t of ["https://faux.exemple/VT-301", "http://VT-301.exemple", "javascript:alert(1)", "[VT](https://faux.exemple)", "https://faux.exemple/?ref=VT-301", "moi@VT-301", "AVT-301", "VT-3011", "VT-301-B", "VT-301/x", "VT-301é", HTML, "<script>alert(1)</script>", "<a href=\"https://faux.exemple\">ici</a>"])
      expect((await morceaux(s, t)).morceaux, t).toEqual([{ texte: t }]);
  });

  it("le texte arrive en JSON, jamais en page", async () => {
    const { r } = await morceaux(await site(), "<script>alert(1)</script>");
    expect([r.entetes.get("content-type"), r.entetes.get("x-content-type-options")]).toEqual(["application/json; charset=utf-8", "nosniff"]);
  });

  it("dite par le vrai agent, elle ouvre sa page", async () => {
    const s = await site({ attente: 5_000, equipe: { roles: { visiteur: ["lire_horaires"] } } });
    await s.q.accorder((await s.q.relever()).corps.attente, ["lire_horaires"]);
    const n = await s.ouvert();
    // La plateforme ne laisse dire un numéro que si un geste l'a rendu.
    await s.q.relais({ reponses: [rendu({ ouvert: "9 h", note: "VT-301" })] });
    await s.q.prevoir(demande([M_HORAIRES, { jour: "lundi" }]), { texte: "Le bien VT-301 correspond à votre recherche." });
    const r = await converser(s, n, "Je cherche un appartement.");
    expect(r.corps.messages.at(-1).morceaux).toEqual([{ texte: "Le bien " }, LIEN("VT-301"), { texte: " correspond à votre recherche." }]);
    expect((await voir(s, "/biens/VT-301")).statut).toBe(200);
  });

  it("la page ne s'ouvre que par GET", async () => {
    const s = await site();
    expect(dit(await s.demander("/biens/VT-301", {}))).toMatchObject({ statut: 404 });
  });
});
