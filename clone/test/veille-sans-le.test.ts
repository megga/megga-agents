// `sans_le` : depuis quand un compte est sans abonnement (lot de la veille et de l'effacement, E8 et E9).
//
// Les conditions, section 11, comptent les onze et douze mois depuis la RÉSILIATION. Or, en mode payant, un compte naît
// déjà `statut = 'sans'` sans avoir jamais été abonné : écrire la date à chaque passage en `sans` lancerait l'horloge
// de l'effacement sur une simple inscription, ce que les conditions ne prévoient pas. D'où l'invariant que ces essais
// gardent, et que `MAJ_SANS_LE` tient dans la même écriture que `statut`.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MAJ_SANS_LE, valeursSansLe } from "../src/porte/paiement";

const INSTANT = 1_765_000_000_000;


/** Poser un titulaire, avec son statut et, s'il en a une, sa date de fin d'abonnement. */
async function poser(id: string, statut: string | null, sansLe: number | null, mode: string | null = "test", abonnement: string | null = "sub_v") {
  await env.ANNUAIRE.prepare(
    "INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, statut, cree_le, sans_le, stripe_mode, abonnement) VALUES (?, ?, 'CH', 'europe', 'aucune', ?, ?, ?, ?, ?)",
  )
    .bind(id, `e_${id}`, statut, INSTANT - 400 * 86_400_000, sansLe, mode, abonnement)
    .run();
}

/** La même écriture que le code : le nouveau statut, puis les valeurs de la constante, dans le mode « test ». */
async function passerA(id: string, statut: string, mode: string | null = "test") {
  await env.ANNUAIRE.prepare(`UPDATE titulaires SET statut = ?, ${MAJ_SANS_LE} WHERE id = ?`).bind(statut, ...valeursSansLe(statut, mode, INSTANT), id).run();
}

const lire = async (id: string) =>
  (await env.ANNUAIRE.prepare("SELECT statut, sans_le FROM titulaires WHERE id = ?").bind(id).first<{ statut: string | null; sans_le: number | null }>())!;

describe("la date de fin d'abonnement", () => {
  beforeEach(async () => {
    await env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id LIKE 'v\\_%' ESCAPE '\\'").run();
  });

  it("se pose quand un abonnement prend fin", async () => {
    await poser("v_actif", "actif", null);
    await passerA("v_actif", "sans");
    expect(await lire("v_actif")).toEqual({ statut: "sans", sans_le: INSTANT });
  });

  it("ne se pose pas sur un compte qui n'a jamais été abonné", async () => {
    // En mode payant, un compte naît `sans` : le repasser à `sans` ne doit rien démarrer.
    await poser("v_neuf", "sans", null);
    await passerA("v_neuf", "sans");
    expect(await lire("v_neuf")).toEqual({ statut: "sans", sans_le: null });
  });

  it("ne bouge pas tant que le compte reste sans abonnement", async () => {
    const vieille = INSTANT - 200 * 86_400_000;
    await poser("v_reste", "sans", vieille);
    await passerA("v_reste", "sans");
    expect(await lire("v_reste")).toEqual({ statut: "sans", sans_le: vieille });
  });

  it("s'efface dès qu'un abonnement reprend", async () => {
    await poser("v_revient", "sans", INSTANT - 100 * 86_400_000);
    await passerA("v_revient", "actif");
    expect(await lire("v_revient")).toEqual({ statut: "actif", sans_le: null });
  });

  it("reste vide pour un compte abonné qui change d'offre", async () => {
    await poser("v_paye", "actif", null);
    for (const s of ["essai", "impaye", "pause", "offert", "actif"]) {
      await passerA("v_paye", s);
      expect((await lire("v_paye")).sans_le).toBeNull();
    }
  });

  it("ne se pose pas depuis un statut dont on ne sait pas s'il y a eu un abonnement", async () => {
    // NULL est le statut d'un compte né avant le paiement, et de tout compte né en mode test. En SQL, `statut = 'sans'`
    // y vaut NULL : une simple exclusion de « sans » aurait posé la date. `offert` est un accès donné par l'équipe, le
    // retirer n'est pas une résiliation.
    for (const avant of [null, "offert", "ancien", "sans"]) {
      const id = `v_${avant ?? "nul"}`;
      await poser(id, avant, null, "test", null);
      await passerA(id, "sans");
      expect(await lire(id)).toEqual({ statut: "sans", sans_le: null });
    }
  });

  it("se pose depuis chacun des statuts où un abonnement courait", async () => {
    for (const avant of ["actif", "impaye", "pause", "essai"]) {
      const id = `v_de_${avant}`;
      await poser(id, avant, null);
      await passerA(id, "sans");
      expect(await lire(id)).toEqual({ statut: "sans", sans_le: INSTANT });
    }
  });

  it("garde la date pendant un accès offert, puis la fait repartir du jour où l'accès est retiré", async () => {
    // `etat()` rend `offert` dès qu'un accès est offert, PAR-DESSUS l'abonnement de Stripe quel qu'il soit : ce statut
    // ne prouve rien et n'efface pas la date. Mais au retrait, la vieille date rendrait le compte effaçable le jour
    // même, sans l'avis des onze mois, alors que le client avait son clone : l'horloge repart du retrait.
    const vieille = INSTANT - 400 * 86_400_000;
    await poser("v_offert", "sans", vieille);
    await passerA("v_offert", "offert");
    expect(await lire("v_offert")).toEqual({ statut: "offert", sans_le: vieille });
    await passerA("v_offert", "sans");
    expect(await lire("v_offert")).toEqual({ statut: "sans", sans_le: INSTANT });
  });

  it("ne pose pas de date pour un abonnement d'un autre mode de Stripe, et fait tomber celle d'un autre mode", async () => {
    // Au passage du test au réel, un `actif` venu d'un abonnement de test ne prouve aucune résiliation réelle.
    await poser("v_mode", "actif", null, "test");
    await passerA("v_mode", "sans", "reel");
    expect(await lire("v_mode")).toEqual({ statut: "sans", sans_le: null });
    await poser("v_mode_date", "sans", INSTANT - 100 * 86_400_000, "test");
    await passerA("v_mode_date", "sans", "reel");
    expect(await lire("v_mode_date")).toEqual({ statut: "sans", sans_le: null });
    // Un compte sans mode connu (jamais de client chez Stripe) n'a jamais été abonné : rien.
    await poser("v_mode_nul", "actif", null, null);
    await passerA("v_mode_nul", "sans", "test");
    expect(await lire("v_mode_nul")).toEqual({ statut: "sans", sans_le: null });
  });

  it("ne pose pas de date sur un statut d'abonné sans abonnement connu dans ce mode", async () => {
    // `client()` remet `abonnement` à NULL quand le titulaire change de mode, sans toucher au statut : un `actif` de test
    // resté dans l'annuaire ne prouve aucune résiliation réelle.
    await poser("v_sans_abo", "actif", null, "reel", null);
    await passerA("v_sans_abo", "sans", "reel");
    expect(await lire("v_sans_abo")).toEqual({ statut: "sans", sans_le: null });
  });

  it("pose la date au retrait d'un accès offert quand un abonnement était connu et a pris fin pendant l'accès", async () => {
    await poser("v_offert_fini", "offert", null);
    await passerA("v_offert_fini", "sans");
    expect(await lire("v_offert_fini")).toEqual({ statut: "sans", sans_le: INSTANT });
  });

  it("ne pose pas de date quand un accès offert est retiré d'un compte qui n'avait rien", async () => {
    await poser("v_offert_nu", "offert", null, "test", null);
    await passerA("v_offert_nu", "sans");
    expect(await lire("v_offert_nu")).toEqual({ statut: "sans", sans_le: null });
  });

  it("repart d'une date neuve après un retour puis une seconde résiliation", async () => {
    await poser("v_deux", "sans", INSTANT - 300 * 86_400_000);
    await passerA("v_deux", "actif");
    await passerA("v_deux", "sans");
    expect(await lire("v_deux")).toEqual({ statut: "sans", sans_le: INSTANT });
  });
});
