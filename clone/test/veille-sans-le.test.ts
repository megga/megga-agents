// `sans_le` : depuis quand un compte est sans abonnement (lot de la veille et de l'effacement, E8 et E9).
//
// Les conditions, section 11, comptent les onze et douze mois depuis la RÉSILIATION. Or, en mode payant, un compte naît
// déjà `statut = 'sans'` sans avoir jamais été abonné : écrire la date à chaque passage en `sans` lancerait l'horloge
// de l'effacement sur une simple inscription, ce que les conditions ne prévoient pas. D'où l'invariant que ces essais
// gardent, et que `MAJ_SANS_LE` tient dans la même écriture que `statut`.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MAJ_SANS_LE } from "../src/porte/paiement";

const INSTANT = 1_765_000_000_000;


/** Poser un titulaire, avec son statut et, s'il en a une, sa date de fin d'abonnement. */
async function poser(id: string, statut: string | null, sansLe: number | null) {
  await env.ANNUAIRE.prepare(
    "INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, statut, cree_le, sans_le) VALUES (?, ?, 'CH', 'europe', 'aucune', ?, ?, ?)",
  )
    .bind(id, `e_${id}`, statut, INSTANT - 400 * 86_400_000, sansLe)
    .run();
}

/** La même écriture que le code : le nouveau statut, puis l'instant. */
async function passerA(id: string, statut: string) {
  await env.ANNUAIRE.prepare(`UPDATE titulaires SET statut = ?, ${MAJ_SANS_LE} WHERE id = ?`).bind(statut, statut, statut, INSTANT, id).run();
}

const lire = async (id: string) =>
  (await env.ANNUAIRE.prepare("SELECT statut, sans_le FROM titulaires WHERE id = ?").bind(id).first<{ statut: string | null; sans_le: number | null }>())!;

describe("la date de fin d'abonnement", () => {
  beforeEach(async () => {
    await env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id LIKE 'v_%'").run();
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
      await poser(id, avant, null);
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

  it("garde la date quand un accès offert passe par-dessus une résiliation", async () => {
    // `etat()` rend `offert` dès qu'un accès est offert, PAR-DESSUS l'abonnement de Stripe quel qu'il soit. Ce statut ne
    // prouve donc rien, ni dans un sens ni dans l'autre : il ne doit ni poser la date, ni effacer celle qui est là.
    // Sans cela, offrir puis retirer un accès à un compte qui avait résilié effaçait sa date pour toujours.
    const vieille = INSTANT - 150 * 86_400_000;
    await poser("v_offert", "sans", vieille);
    await passerA("v_offert", "offert");
    expect(await lire("v_offert")).toEqual({ statut: "offert", sans_le: vieille });
    await passerA("v_offert", "sans");
    expect(await lire("v_offert")).toEqual({ statut: "sans", sans_le: vieille });
  });

  it("ne pose pas de date quand un accès offert est retiré d'un compte qui n'avait rien", async () => {
    await poser("v_offert_nu", "offert", null);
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
