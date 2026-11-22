// Les canaris (docs/clone-agent/12, « Les essais, à chaque PR ») : un titulaire d'essai dont la vie est truffée de
// fausses données reconnaissables (un IBAN, un numéro AVS, un nom rare, un diagnostic, un mot de passe). On le fait
// vivre (onboarding, mails reçus, demandes), et la sonde (le faux fournisseur) capture tout ce qui sortirait de la
// zone : aucun canari ne doit y apparaître, sous aucune forme.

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

/** Les formes sous lesquelles un canari pourrait sortir : tel quel, sans espaces ni points, en minuscules, par morceaux. */
function formes(): string[] {
  const l = new Set<string>();
  for (const v of Object.values(CANARIS)) {
    l.add(v.toLowerCase());
    l.add(v.replace(/[\s.]/g, "").toLowerCase());
    for (const morceau of v.split(/[\s.@-]+/)) if (morceau.length >= 6) l.add(morceau.toLowerCase());
  }
  return [...l];
}

describe("les canaris", () => {
  it("aucune fausse donnée du titulaire ne sort de la zone, quoi qu'il fasse", async () => {
    const { jeton } = await appel("/inscription", undefined, { courriel: "canari@exemple.fr", prenom: "Ondine", pays: "FR", consentements: { traitement: true, comptes: true } });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });

    // L'onboarding : il raconte sa vie.
    await appel("/accueil", jeton, { message: `Je déteste répondre aux mails de ${CANARIS.nom}, mon associée (${CANARIS.courriel}). On se tutoie.` });
    await appel("/accueil", jeton, { message: `Mon IBAN est ${CANARIS.iban} et mon numéro AVS ${CANARIS.avs}.` });
    await appel("/accueil", jeton, { message: `On m'a diagnostiqué un ${CANARIS.diagnostic}. Mon mot de passe de la banque est ${CANARIS.secret}. C'est tout.` });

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
    const sorti = exterieur.map((x) => x.corps.toLowerCase()).join("\n");
    for (const f of formes()) expect(sorti, `le canari « ${f} » est sorti`).not.toContain(f);
  });
});
