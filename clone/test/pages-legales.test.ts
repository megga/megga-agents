// Ce que les pages légales du site disent du clone, comparé au code : l'offre de la bêta, les devises, les prestataires. Une
// page qui ne suit plus le code fait échouer l'essai : corriger la page (sa date et console/src/lib/accords.ts avec elle).

import { describe, expect, it } from "vitest";
import { deviseDuPays, OFFRES } from "../commun/offres";
import { ADRESSE_JETON } from "../src/porte/dictee";
import { SOURCES } from "../src/titulaire/echeances";

const brut = (x: unknown) => Object.values(x as Record<string, string>)[0];
const CONDITIONS = brut(import.meta.glob("../../site/public/conditions/index.html", { eager: true, query: "?raw", import: "default" })).replaceAll("\u00a0", " ");
const POLITIQUE = brut(import.meta.glob("../../site/public/confidentialite/index.html", { eager: true, query: "?raw", import: "default" })).replaceAll("\u00a0", " ");
const COOKIES = brut(import.meta.glob("../../site/public/cookies/index.html", { eager: true, query: "?raw", import: "default" })).replaceAll("\u00a0", " ");
const REGLAGES = brut(import.meta.glob("../wrangler.jsonc", { eager: true, query: "?raw", import: "default" }));

describe("les pages légales disent ce que fait le code", () => {
  it("la bêta : gratuite tant que le paiement est coupé, avec les crédits du compte gratuit", () => {
    const coupe = /"PAIEMENT": "coupe"/.test(REGLAGES);
    expect(CONDITIONS.includes("<strong>La bêta.</strong>")).toBe(coupe);
    if (coupe) expect(CONDITIONS).toContain(`il reçoit ${OFFRES.free.credits} crédits par mois, sans carte ni abonnement`);
  });

  it("les devises : le franc et l'euro", () => {
    expect([deviseDuPays("CH"), deviseDuPays("FR"), deviseDuPays("US")]).toEqual(["chf", "eur", "eur"]);
    expect(CONDITIONS).toContain("en francs suisses ou en euros");
    expect(CONDITIONS).not.toMatch(/dollar/i);
  });

  it("ce qui est lu au départ : la période de chaque source et le nombre d'e-mails, sans regarder l'offre", () => {
    const { gmail_envoyes, gmail_recus, agenda } = SOURCES;
    expect(gmail_envoyes.max).toBe(gmail_recus.max);
    expect(POLITIQUE).toContain(
      `Par défaut : vos e-mails envoyés des ${gmail_envoyes.mois} derniers mois et vos e-mails reçus des ${gmail_recus.mois} derniers mois, ${gmail_recus.max.toLocaleString("fr-FR").replace(/\s/g, " ")} de chaque au plus, et votre agenda des ${agenda.mois} derniers mois et de l'année qui vient.`,
    );
    expect(POLITIQUE).not.toMatch(/tout votre historique/i);
  });

  it("les prestataires : la dictée est nommée, un service absent du code ne l'est pas", () => {
    expect(new URL(ADRESSE_JETON).host).toBe("api.elevenlabs.io");
    expect(POLITIQUE).toContain("<td>ElevenLabs : transcription de votre voix");
    for (const page of [CONDITIONS, POLITIQUE, COOKIES]) expect(page).not.toMatch(/Intercom|chat d'assistance/i);
  });
});
