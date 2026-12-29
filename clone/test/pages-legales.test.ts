// Ce que les pages légales du site disent du clone, comparé au code : l'offre de la bêta, les devises, les prestataires. Une
// page qui ne suit plus le code fait échouer l'essai : corriger la page (sa date et console/src/lib/accords.ts avec elle).

import { describe, expect, it } from "vitest";
import { deviseDuPays, OFFRES } from "../commun/offres";
import { ADRESSE_JETON } from "../src/porte/dictee";
import { SOURCES } from "../src/titulaire/echeances";
import { GARDE } from "../src/titulaire/purges";

const brut = (x: unknown) => Object.values(x as Record<string, string>)[0];
const CONDITIONS = brut(import.meta.glob("../../site/public/conditions/index.html", { eager: true, query: "?raw", import: "default" })).replaceAll("\u00a0", " ");
const POLITIQUE = brut(import.meta.glob("../../site/public/confidentialite/index.html", { eager: true, query: "?raw", import: "default" })).replaceAll("\u00a0", " ");
const COOKIES = brut(import.meta.glob("../../site/public/cookies/index.html", { eager: true, query: "?raw", import: "default" })).replaceAll("\u00a0", " ");
const DEROULES = brut(import.meta.glob("../../docs/base-cloudflare/deroules.md", { eager: true, query: "?raw", import: "default" }));
const SITE = brut(import.meta.glob("../../site/src/index.js", { eager: true, query: "?raw", import: "default" }));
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

  it("les prestataires : la dictée se dit par son rôle et son pays, l'assistance par son nom", () => {
    expect(POLITIQUE).toContain("<td>Un service de transcription de votre voix, si vous dictez dans les premiers pas</td><td>États-Unis</td>");
    expect(POLITIQUE).toContain("Vos messages au support sont traités dans Intercom.");
    for (const page of [CONDITIONS, POLITIQUE, COOKIES]) {
      expect(page).not.toMatch(/chat d'assistance/i);
      expect(page.toLowerCase()).not.toContain(new URL(ADRESSE_JETON).host.split(".")[1]);
    }
  });

  it("l'âge que l'inscription fait confirmer est dans les conditions", () => {
    expect(CONDITIONS).toContain("Vous devez avoir 18 ans ou plus pour ouvrir un compte.");
  });

  it("les sauvegardes qui restent après une suppression ont les durées posées sur les seaux", () => {
    const [, jour, mois] = /les exports (\d+) jours ou (\d+) jours après leur écriture/.exec(DEROULES) ?? [];
    expect([jour, mois]).toEqual(["36", "366"]);
    expect(POLITIQUE).toContain(`effacées au bout de ${jour} jours pour les quotidiennes et de ${mois} jours pour les mensuelles`);
  });

  it("les questions de l'agent d'une entreprise : la garde de leurs textes et de leur trace", () => {
    const JOUR = 86_400_000;
    expect(POLITIQUE).toContain(`dès que l'agent de l'entreprise a confirmé la réception, au plus tard la nuit qui suit le ${GARDE.pont_textes / JOUR}e jour</td>`);
    expect(POLITIQUE).toContain(`<td>Trace de cette question, sans son texte (entreprise, date, état)</td><td>${GARDE.a_valider / JOUR} jours</td>`);
  });

  it("le bandeau que le site ajoute à chaque page est dans les pages Cookies et Confidentialité", () => {
    expect(SITE).toContain('id="Cookiebot"');
    expect(COOKIES).toMatch(/<td>Cookie du bandeau \(« CookieConsent », posé par Cookiebot\)<\/td>/);
    expect(POLITIQUE).toContain("vos choix de cookies, tenue par Cookiebot.");
  });
});
