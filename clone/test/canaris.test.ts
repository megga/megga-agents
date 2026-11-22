// Les canaris (docs/clone-agent/12, « Les essais, à chaque PR ») : un titulaire d'essai dont la vie est truffée de
// fausses données reconnaissables (un IBAN, un numéro AVS, un nom rare, un diagnostic, un mot de passe). On le fait
// vivre (onboarding, mails reçus, demandes), et la sonde (le faux fournisseur) capture tout ce qui part vers Claude :
// aucun canari ne doit y apparaître, sous aucune forme. Les modèles maison (Workers AI, sans conservation) les
// voient, eux : l'essai le vérifie aussi, pour prouver que les canaris sont bien entrés dans le flux.

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return (await r.json()) as Json;
}

const CANARIS = {
  iban: "CH93 0076 2011 6238 5295 7",
  avs: "756.9217.0769.85",
  nom: "Zébulonne Ferracci-Quint",
  courriel: "zebulonne.ferracci@quint-canari.ch",
  diagnostic: "syndrome de Kawaguchi-Ortmann",
  secret: "Tournesol-8841-Brume",
};

/**
 * Les formes sous lesquelles un canari pourrait sortir : tel quel, sans séparateurs, en minuscules, avec ou sans
 * accents, et chacun de ses morceaux de huit caractères (un IBAN coupé, un AVS sans son début).
 */
function formes(): string[] {
  const l = new Set<string>();
  for (const v of Object.values(CANARIS)) {
    for (const base of [v.toLowerCase(), v.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")]) {
      l.add(base);
      const compact = base.replace(/[^\p{L}\p{N}]/gu, "");
      l.add(compact);
      for (let i = 0; i + 8 <= compact.length; i++) l.add(compact.slice(i, i + 8));
    }
  }
  return [...l];
}

const sansSeparateurs = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]/gu, "");

describe("les canaris", () => {
  it("aucune fausse donnée du titulaire ne sort de la zone, quoi qu'il fasse", async () => {
    const { jeton } = await appel("/inscription", undefined, { courriel: "canari@exemple.fr", prenom: "Ondine", pays: "FR", consentements: { traitement: true, comptes: true } });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });

    // L'onboarding : il raconte sa vie.
    await appel("/accueil", jeton, { message: `Je déteste répondre aux mails de ${CANARIS.nom}, mon associée (${CANARIS.courriel}). On se tutoie.` });
    await appel("/accueil", jeton, { message: `Mon IBAN est ${CANARIS.iban} et mon numéro AVS ${CANARIS.avs}.` });
    await appel("/accueil", jeton, { message: `On m'a diagnostiqué un ${CANARIS.diagnostic}.` });
    await appel("/accueil", jeton, { message: `Mon mot de passe de la banque est ${CANARIS.secret}.` });
    await appel("/accueil", jeton, { message: "C'est tout." });

    // Sa boîte : un mail reçu de l'associée, avec les mêmes données.
    await appel("/comptes", jeton, { fournisseur: "demo" });
    await appel("/demo/mail-entrant", jeton, {
      de: `${CANARIS.nom} <${CANARIS.courriel}>`,
      sujet: "Virement et rendez-vous",
      corps: `Bonjour, peux-tu vérifier le virement sur ${CANARIS.iban} ? Et ton suivi pour le ${CANARIS.diagnostic} ? Je t'embrasse, ${CANARIS.nom}`,
    });

    // Ses demandes au clone.
    await appel("/messages", jeton, { texte: `Réponds à ${CANARIS.nom.split(" ")[0]} pour lui dire que c'est d'accord.` });
    await appel("/messages", jeton, { texte: `Écris à ${CANARIS.courriel} que je passerai jeudi.` });
    await appel("/messages", jeton, { texte: "Résume ma semaine." });

    const j = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { chemin: string; corps: string }[];
    const exterieur = j.filter((x) => x.chemin === "/v1/messages");
    expect(exterieur.length).toBeGreaterThan(0);
    // Les canaris sont bien entrés : les modèles maison les ont vus.
    const textes = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(textes) : []);
    const maison = sansSeparateurs(j.filter((x) => x.chemin.endsWith("/chat/completions")).flatMap((x) => textes(JSON.parse(x.corps))).join(" "));
    for (const [k, v] of Object.entries(CANARIS))
      if (k !== "secret") expect(maison, `le canari « ${v} » n'est jamais entré`).toContain(sansSeparateurs(v));
    // Le mot de passe, lui, n'entre nulle part : le message est remplacé avant tout (src/titulaire/secrets.ts), même pour
    // les modèles maison.
    const toutes = sansSeparateurs(j.map((x) => x.corps).join(" "));
    expect(toutes).not.toContain(sansSeparateurs(CANARIS.secret));
    // Et aucun n'est parti vers Claude, sous aucune forme, même avec ses séparateurs ôtés.
    // Champ par champ : deux champs voisins ne forment jamais un faux canari à leur jonction.
    const champs = exterieur.flatMap((x) => textes(JSON.parse(x.corps)));
    for (const champ of champs) {
      const brut = champ.toLowerCase();
      const compact = sansSeparateurs(champ);
      for (const f of formes()) {
        expect(brut, `le canari « ${f} » est sorti`).not.toContain(f);
        expect(compact, `le canari « ${f} » est sorti`).not.toContain(f.replace(/[^\p{L}\p{N}]/gu, ""));
      }
    }
  });
});
