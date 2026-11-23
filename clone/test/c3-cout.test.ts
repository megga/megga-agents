// Le coût mesuré (lot C3.6, docs/clone-agent/08, « C3 ») : une boîte de 2 000 envoyés et 2 000 reçus (faux-modeles.js,
// « grande » : 400 contacts, des mails de la longueur des vrais), lue et extraite jusqu'au bout avec le faux modèle, qui
// compte ses jetons comme un vrai. Le plafond d'ingestion de 0,50 $ tient ; le nombre d'appels, la durée par lot et ce que
// l'index déchiffre à chaque lot sont mesurés, et écrits en nombres seulement (docs/clone-agent/17-essais-c3.md).

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { PLAFOND_INGESTION_MICRO } from "../src/titulaire/echeances";
import { extraireLot } from "../src/titulaire/extraction";
import { appel, brancherBoite, dans, inscrire, journal, viderJournaux } from "./c3-outils";

const compteur = (titulaire: string, nom: string) => dans(titulaire, async (m) => (m.sql("SELECT valeur FROM compteurs WHERE nom = ?", nom)[0]?.valeur as number) ?? 0);

describe("une boîte de 2 000 envoyés et 2 000 reçus", () => {
  it("se lit sous le plafond de 0,50 $, en un nombre d'appels et une durée par lot mesurés", { timeout: 600_000 }, async () => {
    await viderJournaux();
    const { jeton, titulaire } = await inscrire("cout-c3@exemple.fr");
    await brancherBoite(jeton, "grande");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");

    // Les lots, joués par l'alarme l'un après l'autre ; chaque extraction est chronométrée, avec ce que l'index a déchiffré.
    const stub = await instanceDe(env, titulaire, "europe");
    const extractions: { ms: number; index: number; cout: number }[] = [];
    let alarmes = 0;
    const debut = performance.now();
    for (; alarmes < 1000; alarmes++) {
      const reste = await dans(titulaire, async (m) => {
        m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'source' AND quand < ?", Date.now() + 2 * 86_400_000);
        return m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'source' AND quand = 0")[0].n as number;
      });
      if (!reste) break;
      const avant = { mails: await compteur(titulaire, "ingestion_mails"), index: await compteur(titulaire, "ingestion_index_lignes"), cout: await compteur(titulaire, "ingestion_cout_micro") };
      const t = performance.now();
      await runDurableObjectAlarm(stub);
      const ms = performance.now() - t;
      if ((await compteur(titulaire, "ingestion_mails")) > avant.mails)
        extractions.push({ ms, index: (await compteur(titulaire, "ingestion_index_lignes")) - avant.index, cout: (await compteur(titulaire, "ingestion_cout_micro")) - avant.cout });
    }
    const duree = performance.now() - debut;

    const s = Object.fromEntries(((await appel("/sources", jeton)).corps as any[]).map((x) => [x.genre, x]));
    const cout = await compteur(titulaire, "ingestion_cout_micro");
    const appels = (await journal()).filter((x) => x.chemin.endsWith("/chat/completions") || x.chemin.endsWith("/embeddings") || x.chemin === "/v1/messages");
    const parGenre = (re: RegExp) => appels.filter((x) => re.test(x.corps)).length;
    const lots = extractions.length;
    const moyenne = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : 0);
    const dix = (debut: boolean) => extractions.slice(debut ? 0 : -10, debut ? 10 : undefined);
    const mesure = {
      envoyes: s.gmail_envoyes,
      recus: s.gmail_recus,
      cout_dollars: cout / 1_000_000,
      lot_le_plus_cher_dollars: Math.max(...extractions.map((x) => x.cout)) / 1_000_000,
      lots_extraits: lots,
      alarmes,
      appels: { extraction: parGenre(/Extract from these emails/), vecteurs: appels.filter((x) => x.chemin.endsWith("/embeddings")).length, claude: appels.filter((x) => x.chemin === "/v1/messages").length, total: appels.length },
      duree_totale_s: Math.round(duree / 100) / 10,
      ms_par_lot: { dix_premiers: moyenne(dix(true).map((x) => x.ms)), dix_derniers: moyenne(dix(false).map((x) => x.ms)), tous: moyenne(extractions.map((x) => x.ms)) },
      index_lignes_par_lot: { premier: extractions[0]?.index, dernier: extractions.at(-1)?.index, max: Math.max(...extractions.map((x) => x.index)) },
      personnes: await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM personnes")[0].n),
    };
    console.log(`MESURE C3.6 ${JSON.stringify(mesure)}`);

    // Le plafond tient : au plus le dernier lot le dépasse (la dépense se vérifie avant chaque lot).
    expect(cout).toBeLessThanOrEqual(PLAFOND_INGESTION_MICRO + Math.max(...extractions.map((x) => x.cout)));
    // Tout est lu (sous le plafond) ou la lecture s'est arrêtée au plafond, sans garder de corps.
    expect(["finie", "plafond"]).toContain(s.gmail_envoyes.etat);
    expect(["finie", "plafond"]).toContain(s.gmail_recus.etat);
    if (cout < PLAFOND_INGESTION_MICRO) expect([s.gmail_envoyes.lus, s.gmail_recus.lus]).toEqual([2000, 2000]);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM mails WHERE corps_c IS NOT NULL AND lu_par_ingestion = 0")[0].n)).toBe(0);
    // Une extraction par lot de vingt, rien vers Claude.
    expect(mesure.appels.claude).toBe(0);
    expect(mesure.appels.extraction).toBe(lots);
  });

  it("l'index déchiffré à chaque lot reste court, même pour le modèle de soi d'une année", { timeout: 600_000 }, async () => {
    // L'échelle d'un titulaire actif après un an (docs/clone-agent/04, « L'échelle ») : quelques milliers de personnes et de
    // faits. Un lot de vingt mails est extrait sur un modèle vide, puis sur celui-là ; la différence est le coût de l'index.
    const { titulaire } = await inscrire("index-c3@exemple.fr");
    const lot = async () =>
      dans(titulaire, async (m) => {
        for (let i = 0; i < 20; i++)
          m.sql(
            "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, source) VALUES ('envoye', ?, ?, ?, ?, ?, 1, 0, ?, 'gmail_envoyes')",
            await m.c("camille@exemple.fr", "mails:de"),
            await m.c(`Paul Durand <paul.${i}@exemple.fr>`, "mails:a"),
            await m.c("Devis", "mails:sujet"),
            await m.c(`Bonjour Paul,\n\nJe vous envoie le devis ${i} pour la façade.\n\nCordialement,\nCamille`, "mails:corps"),
            Date.now(),
            `idx-${crypto.randomUUID()}`,
          );
        const l = m.sql("SELECT id, de_c, a_c, sujet_c, corps_c, source, le FROM mails WHERE lu_par_ingestion = 0 ORDER BY id");
        const t = performance.now();
        await extraireLot(m as never, l as never, false);
        return performance.now() - t;
      });
    const vide = await lot();
    const lignes = { personnes: 3000, faits: 2000, decisions: 500 };
    await dans(titulaire, async (m) => {
      for (let i = 0; i < lignes.personnes; i++)
        m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, 'gmail_envoyes', 0, 0, 1, 0.3)", await m.c(`Personne ${i}`, "personnes:nom"), await m.c(`p${i}@exemple.fr`, "personnes:courriel"));
      for (let i = 0; i < lignes.faits; i++)
        m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, ref, vu) VALUES (?, ?, 'gmail_envoyes', 0.3, 0, 0, 0, 0, 1)", await m.c(`attribut ${i}`, "faits:attribut"), await m.c(`valeur ${i}`, "faits:valeur"));
      for (let i = 0; i < lignes.decisions; i++)
        m.sql("INSERT INTO decisions (domaine, situation_c, choix_c, source, ref, vu, certitude, cree_le) VALUES ('mails', ?, ?, 'gmail_envoyes', 0, 1, 0.3, 0)", await m.c(`situation ${i}`, "decisions:situation"), await m.c(`choix ${i}`, "decisions:choix"));
    });
    const plein = await lot();
    const mesure = { lignes, ms_lot_modele_vide: Math.round(vide), ms_lot_modele_d_un_an: Math.round(plein), ms_index: Math.round(plein - vide) };
    console.log(`MESURE C3.6 index ${JSON.stringify(mesure)}`);
    // Moins d'une seconde par lot même pour un an : l'index se déchiffre à chaque lot, sans cache à tenir à jour.
    expect(plein).toBeLessThan(1000);
  });
});
