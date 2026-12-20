// La veille d'un compte sans abonnement (src/porte/veille.ts, conditions § 11) : la règle seule, sans base, puis ce que la
// porte en fait avec le paiement coupé (rien), et la visite qui lève la veille. Le passage face à Stripe est dans
// test/paiement/veille.test.ts (PAIEMENT_ESSAI=1).

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { dernierSigne, effacementLe, entreEnVeille, type LigneVeille, modeVeille, passage } from "../src/porte/veille";
import type { Env } from "../src/env";

const JOUR = 86_400_000;
const T0 = Date.UTC(2027, 0, 10, 9, 30);
const debutDuJour = (t: number) => t - (t % JOUR);

/** Un compte résilié à `fin`, venu pour la dernière fois le jour de `vu` (ou jamais). */
const ligne = (x: Partial<LigneVeille> = {}): LigneVeille => ({
  id: "t_1",
  zone: "europe",
  etat: "actif",
  coupe: 0,
  statut: "sans",
  stripe_mode: "reel",
  stripe_client: "cus_1",
  sans_le: T0,
  vu_le: debutDuJour(T0),
  veille_le: null,
  ...x,
});

describe("la règle de la veille", () => {
  it("trente jours sans visite après la fin de l'abonnement : pas un instant plus tôt", () => {
    const l = ligne();
    // La visite du jour de la résiliation compte jusqu'à la fin de ce jour.
    expect(dernierSigne(l)).toBe(debutDuJour(T0) + JOUR);
    expect(entreEnVeille(l, dernierSigne(l) + 30 * JOUR - 1)).toBe(false);
    expect(entreEnVeille(l, dernierSigne(l) + 30 * JOUR)).toBe(true);
    // Jamais venu depuis l'inscription : la fin de l'abonnement seule.
    const absent = ligne({ vu_le: null });
    expect(entreEnVeille(absent, T0 + 30 * JOUR - 1)).toBe(false);
    expect(entreEnVeille(absent, T0 + 30 * JOUR)).toBe(true);
  });

  it("une visite après la résiliation repousse la veille de trente jours", () => {
    const l = ligne({ vu_le: debutDuJour(T0 + 20 * JOUR) });
    expect(entreEnVeille(l, T0 + 40 * JOUR)).toBe(false);
    expect(entreEnVeille(l, debutDuJour(T0 + 20 * JOUR) + 31 * JOUR)).toBe(true);
  });

  it("seulement un compte actif, non coupé, sans abonnement réel, avec une date de fin et un client chez Stripe", () => {
    const tard = T0 + 400 * JOUR;
    expect(entreEnVeille(ligne(), tard)).toBe(true);
    expect(entreEnVeille(ligne({ etat: "efface" }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ coupe: 1 }), tard)).toBe(false);
    for (const statut of ["actif", "essai", "impaye", "pause", "offert", null]) expect(entreEnVeille(ligne({ statut }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ stripe_mode: "test" }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ stripe_mode: null }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ stripe_client: null }), tard)).toBe(false);
    // Né sans abonnement, jamais abonné : aucune date, jamais en veille (0008).
    expect(entreEnVeille(ligne({ sans_le: null }), tard)).toBe(false);
    // Une date dans le futur ne vaut rien.
    expect(entreEnVeille(ligne({ sans_le: tard + JOUR }), tard)).toBe(false);
  });

  it("une seule veille par résiliation : celle d'une résiliation passée ne compte plus", () => {
    const tard = T0 + 400 * JOUR;
    expect(entreEnVeille(ligne({ veille_le: T0 + 31 * JOUR }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ veille_le: T0 }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ veille_le: T0 - JOUR }), tard)).toBe(true);
  });

  it("l'effacement annoncé : douze mois après le dernier signe de vie, que les visites reculent", () => {
    expect(effacementLe(ligne({ vu_le: null }))).toBe(Date.UTC(2028, 0, 10, 9, 30));
    // Venu le 1er février : douze mois après la fin de ce jour.
    expect(effacementLe(ligne({ vu_le: Date.UTC(2027, 1, 1) }))).toBe(Date.UTC(2028, 1, 2));
    // Le jour ramené à la fin d'un mois plus court, comme Stripe.
    expect(effacementLe({ sans_le: Date.UTC(2027, 1, 28, 12), vu_le: null })).toBe(Date.UTC(2028, 1, 28, 12));
    expect(effacementLe({ sans_le: Date.UTC(2028, 1, 29, 12), vu_le: null })).toBe(Date.UTC(2029, 1, 28, 12));
  });

  it("fermée par défaut : seuls « a-vide » et « ouverte » écrits tels quels ouvrent quelque chose", () => {
    expect(modeVeille({} as Env)).toBe("fermee");
    expect(modeVeille({ VEILLE: "ouvert" } as Env)).toBe("fermee");
    expect(modeVeille({ VEILLE: "OUVERTE" } as Env)).toBe("fermee");
    expect(modeVeille({ VEILLE: "a-vide" } as Env)).toBe("a-vide");
    expect(modeVeille({ VEILLE: "ouverte" } as Env)).toBe("ouverte");
  });
});

async function inscrire() {
  const r = await SELF.fetch("https://clone.megga.ai/inscription", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ courriel: `veille${crypto.randomUUID().slice(0, 8)}@exemple.ch`, prenom: "Camille", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } }),
  });
  expect(r.status).toBe(201);
  return (await r.json()) as { titulaire: string; jeton: string };
}

describe("la veille dans la porte, paiement coupé", () => {
  it("le passage ne touche rien, même ouvert : seul le paiement réel est concerné", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans', stripe_mode = 'reel', stripe_client = 'cus_x', sans_le = ?, vu_le = NULL WHERE id = ?")
      .bind(Date.now() - 400 * JOUR, t.titulaire)
      .run();
    for (const mode of ["ouverte", "a-vide", "fermee"] as const) expect((await passage(env, Date.now(), mode)).examines).toBe(0);
    const v = await env.ANNUAIRE.prepare("SELECT veille_le FROM titulaires WHERE id = ?").bind(t.titulaire).first<{ veille_le: number | null }>();
    expect(v?.veille_le).toBeNull();
  });

  it("la route de l'administration : la clé d'abord, puis toujours à vide", async () => {
    expect((await SELF.fetch("https://clone.megga.ai/interne/admin/veille")).status).toBe(401);
    const r = await SELF.fetch("https://clone.megga.ai/interne/admin/veille", { headers: { authorization: "Bearer admin-essai" } });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ mode: "a-vide", examines: 0, veilles: [] });
  });

  it("une visite lève la veille", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET vu_le = ?, veille_le = ? WHERE id = ?").bind(debutDuJour(Date.now() - 40 * JOUR), Date.now() - 5 * JOUR, t.titulaire).run();
    expect((await SELF.fetch("https://clone.megga.ai/moi", { headers: { authorization: `Bearer ${t.jeton}` } })).status).toBe(200);
    const v = await env.ANNUAIRE.prepare("SELECT vu_le, veille_le FROM titulaires WHERE id = ?").bind(t.titulaire).first<{ vu_le: number; veille_le: number | null }>();
    expect(v).toEqual({ vu_le: debutDuJour(Date.now()), veille_le: null });
  });
});
