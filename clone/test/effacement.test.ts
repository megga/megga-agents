// L'avis des onze mois (src/porte/effacement.ts, conditions § 11) : la règle seule, sans base, puis ce que la porte en fait
// avec le paiement coupé (rien), et la visite qui lève l'avis. Le passage face à Stripe est dans
// test/paiement/effacement.test.ts (PAIEMENT_ESSAI=1). Rien n'est effacé par cette pièce.

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { avisLe, doitAvertir, type LigneAvis, modeAvis, passage } from "../src/porte/effacement";
import { annonceLe, effacementLe } from "../src/porte/veille";
import type { Env } from "../src/env";
import { CRON_ALERTES } from "../src/porte/alerte-service";
import { CRON_AVIS } from "../src/porte/effacement";
import { CRON_VEILLE } from "../src/porte/veille";
import { CRON_EFFACEMENT, modeEffacement } from "../src/porte/effacement-douze";
// Le fichier de configuration, lu tel quel (vite le fournit en texte) : les crons du code y figurent.
import wrangler from "../wrangler.jsonc?raw";

const JOUR = 86_400_000;
const T0 = Date.UTC(2027, 0, 10, 9, 30);
const debutDuJour = (t: number) => t - (t % JOUR);

/** Un compte résilié à T0, jamais revenu, mis en veille 31 jours plus tard. */
const ligne = (x: Partial<LigneAvis> = {}): LigneAvis => ({
  id: "t_1",
  zone: "europe",
  etat: "actif",
  coupe: 0,
  statut: "sans",
  stripe_mode: "reel",
  stripe_client: "cus_1",
  abonnement: "sub_1",
  offre: "aucune",
  cree_le: T0 - 200 * JOUR,
  sans_le: T0,
  vu_le: null,
  veille_le: T0 + 31 * JOUR,
  avis_effacement_le: null,
  ...x,
});

describe("la règle de l'avis des onze mois", () => {
  it("onze mois après le dernier signe de vie : pas un instant plus tôt", () => {
    const l = ligne();
    expect(avisLe(l)).toBe(Date.UTC(2027, 11, 10, 9, 30));
    expect(doitAvertir(l, avisLe(l) - 1)).toBe(false);
    expect(doitAvertir(l, avisLe(l))).toBe(true);
    // Une visite après la résiliation (puis une veille reposée) recule l'avis : onze mois après la fin de ce jour.
    const venu = ligne({ vu_le: Date.UTC(2027, 1, 1), veille_le: Date.UTC(2027, 2, 5) });
    expect(avisLe(venu)).toBe(Date.UTC(2028, 0, 2));
    expect(doitAvertir(venu, Date.UTC(2028, 0, 2) - 1)).toBe(false);
    expect(doitAvertir(venu, Date.UTC(2028, 0, 2))).toBe(true);
    // Le jour ramené à la fin d'un mois plus court : 31 mars, puis 29 février (année bissextile).
    expect(avisLe({ sans_le: Date.UTC(2027, 2, 31, 12), vu_le: null })).toBe(Date.UTC(2028, 1, 29, 12));
  });

  it("seulement un compte actif, non coupé, sans abonnement réel, avec une date de fin et un client chez Stripe", () => {
    const tard = T0 + 400 * JOUR;
    expect(doitAvertir(ligne(), tard)).toBe(true);
    expect(doitAvertir(ligne({ etat: "efface" }), tard)).toBe(false);
    expect(doitAvertir(ligne({ coupe: 1 }), tard)).toBe(false);
    for (const statut of ["actif", "essai", "impaye", "pause", "offert", null]) expect(doitAvertir(ligne({ statut }), tard)).toBe(false);
    expect(doitAvertir(ligne({ stripe_mode: "test" }), tard)).toBe(false);
    expect(doitAvertir(ligne({ stripe_mode: null }), tard)).toBe(false);
    expect(doitAvertir(ligne({ stripe_client: null }), tard)).toBe(false);
    // Sans date, mais avec un abonnement connu : le jour de sa fin n'est pas connu, jamais averti (0008).
    expect(doitAvertir(ligne({ sans_le: null }), tard)).toBe(false);
    expect(doitAvertir(ligne({ sans_le: tard + JOUR }), tard)).toBe(false);
  });

  it("seulement en veille pour cette résiliation, sans visite depuis la veille", () => {
    const tard = T0 + 400 * JOUR;
    // Jamais mis en veille (la veille fermée, ou son avis refusé) : aucun avis d'effacement.
    expect(doitAvertir(ligne({ veille_le: null }), tard)).toBe(false);
    // La veille d'une résiliation passée.
    expect(doitAvertir(ligne({ veille_le: T0 - JOUR }), tard)).toBe(false);
    // Une veille datée du futur ne vaut rien, ni une veille de moins d'une semaine.
    expect(doitAvertir(ligne({ veille_le: tard + 1 }), tard)).toBe(false);
    expect(doitAvertir(ligne({ veille_le: tard - 7 * JOUR + 1 }), tard)).toBe(false);
    expect(doitAvertir(ligne({ veille_le: tard - 7 * JOUR }), tard)).toBe(true);
    // Une visite après la veille (que l'écriture de la visite aurait dû lever) : rien.
    expect(doitAvertir(ligne({ vu_le: debutDuJour(T0 + 40 * JOUR) }), tard)).toBe(false);
  });

  it("un seul avis par résiliation et par absence : celui d'une résiliation passée ne compte plus", () => {
    const tard = T0 + 400 * JOUR;
    expect(doitAvertir(ligne({ avis_effacement_le: T0 + 335 * JOUR }), tard)).toBe(false);
    expect(doitAvertir(ligne({ avis_effacement_le: T0 }), tard)).toBe(false);
    expect(doitAvertir(ligne({ avis_effacement_le: T0 - JOUR }), tard)).toBe(true);
  });

  it("jamais abonné : onze mois depuis la naissance, en veille depuis, avec ou sans client chez Stripe", () => {
    const jamais = (x: Partial<LigneAvis> = {}) => ligne({ stripe_mode: null, stripe_client: null, abonnement: null, cree_le: T0, sans_le: null, ...x });
    for (const l of [jamais(), jamais({ stripe_mode: "reel", stripe_client: "cus_1" })]) {
      expect(avisLe(l)).toBe(Date.UTC(2027, 11, 10, 9, 30));
      expect(doitAvertir(l, avisLe(l) - 1)).toBe(false);
      expect(doitAvertir(l, avisLe(l))).toBe(true);
      expect(annonceLe(l, avisLe(l))).toBe(Date.UTC(2028, 0, 10, 9, 30));
    }
    const tard = T0 + 400 * JOUR;
    expect(doitAvertir(jamais({ veille_le: null }), tard)).toBe(false);
    expect(doitAvertir(jamais({ avis_effacement_le: T0 + 335 * JOUR }), tard)).toBe(false);
    expect(doitAvertir(jamais({ statut: null }), tard)).toBe(false);
    expect(doitAvertir(jamais({ abonnement: "sub_1" }), tard)).toBe(false);
    expect(doitAvertir(jamais({ stripe_mode: "test", stripe_client: "cus_1" }), tard)).toBe(false);
  });

  it("la date annoncée : douze mois après le dernier signe de vie, jamais moins d'un mois après l'avis", () => {
    const l = ligne();
    // À l'heure : le jour même des douze mois.
    expect(annonceLe(l, avisLe(l))).toBe(effacementLe(l));
    expect(annonceLe(l, avisLe(l))).toBe(Date.UTC(2028, 0, 10, 9, 30));
    // En retard (le passage fermé longtemps) : un mois après l'avis, jamais une date passée.
    const tard = Date.UTC(2028, 2, 5, 3, 47);
    expect(annonceLe(l, tard)).toBe(Date.UTC(2028, 3, 5, 3, 47));
    expect(annonceLe(l, tard)).toBeGreaterThan(effacementLe(l));
  });

  it("les quatre crons du code sont ceux de wrangler.jsonc, et différents", () => {
    const crons = JSON.parse(wrangler.match(/"crons":\s*(\[[^\]]*\])/)![1]) as string[];
    expect([...crons].sort()).toEqual([CRON_AVIS, CRON_VEILLE, CRON_EFFACEMENT, CRON_ALERTES].sort());
    expect(new Set([CRON_AVIS, CRON_VEILLE, CRON_EFFACEMENT, CRON_ALERTES]).size).toBe(4);
  });

  it("l'effacement à douze mois, fermé par défaut : seuls « a-vide » et « ouverte » écrits tels quels ouvrent quelque chose", () => {
    expect(modeEffacement({} as Env)).toBe("fermee");
    expect(modeEffacement({ EFFACEMENT: "ouvert" } as Env)).toBe("fermee");
    expect(modeEffacement({ AVIS_EFFACEMENT: "ouverte" } as Env)).toBe("fermee");
    expect(modeEffacement({ EFFACEMENT: "a-vide" } as Env)).toBe("a-vide");
    expect(modeEffacement({ EFFACEMENT: "ouverte" } as Env)).toBe("ouverte");
    expect(wrangler).toMatch(/"EFFACEMENT": "fermee"/);
  });

  it("fermé par défaut : seuls « a-vide » et « ouverte » écrits tels quels ouvrent quelque chose", () => {
    expect(modeAvis({} as Env)).toBe("fermee");
    expect(modeAvis({ AVIS_EFFACEMENT: "ouvert" } as Env)).toBe("fermee");
    expect(modeAvis({ AVIS_EFFACEMENT: "OUVERTE" } as Env)).toBe("fermee");
    expect(modeAvis({ VEILLE: "ouverte" } as Env)).toBe("fermee");
    expect(modeAvis({ AVIS_EFFACEMENT: "a-vide" } as Env)).toBe("a-vide");
    expect(modeAvis({ AVIS_EFFACEMENT: "ouverte" } as Env)).toBe("ouverte");
    // L'ouvrir est une décision de Julien (docs/clone-agent/26-paiement.md) : ces deux lignes changent avec elle.
    expect(wrangler).toMatch(/"AVIS_EFFACEMENT": "fermee"/);
    expect(wrangler).toMatch(/"VEILLE": "a-vide"/);
  });
});

async function inscrire() {
  const r = await SELF.fetch("https://clone.megga.ai/inscription", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ courriel: `avis${crypto.randomUUID().slice(0, 8)}@exemple.ch`, prenom: "Camille", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } }),
  });
  expect(r.status).toBe(201);
  return (await r.json()) as { titulaire: string; jeton: string };
}

describe("l'avis des onze mois dans la porte, paiement coupé", () => {
  it("le passage ne touche rien, même ouvert : seul le paiement réel est concerné", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare(
      "UPDATE titulaires SET statut = 'sans', stripe_mode = 'reel', stripe_client = 'cus_x', sans_le = ?, vu_le = NULL, veille_le = ? WHERE id = ?",
    )
      .bind(Date.now() - 400 * JOUR, Date.now() - 360 * JOUR, t.titulaire)
      .run();
    for (const mode of ["ouverte", "a-vide", "fermee"] as const) expect((await passage(env, Date.now(), mode)).examines).toBe(0);
    const v = await env.ANNUAIRE.prepare("SELECT avis_effacement_le FROM titulaires WHERE id = ?").bind(t.titulaire).first<{ avis_effacement_le: number | null }>();
    expect(v?.avis_effacement_le).toBeNull();
  });

  it("la route de l'administration : la clé d'abord, puis toujours à vide", async () => {
    expect((await SELF.fetch("https://clone.megga.ai/interne/admin/effacement")).status).toBe(401);
    const r = await SELF.fetch("https://clone.megga.ai/interne/admin/effacement", { headers: { authorization: "Bearer admin-essai" } });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ mode: "a-vide", examines: 0, avis: [] });
  });

  it("une visite lève l'avis avec la veille", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET vu_le = ?, veille_le = ?, avis_effacement_le = ? WHERE id = ?")
      .bind(debutDuJour(Date.now() - 400 * JOUR), Date.now() - 360 * JOUR, Date.now() - 5 * JOUR, t.titulaire)
      .run();
    expect((await SELF.fetch("https://clone.megga.ai/moi", { headers: { authorization: `Bearer ${t.jeton}` } })).status).toBe(200);
    const v = await env.ANNUAIRE.prepare("SELECT vu_le, veille_le, avis_effacement_le FROM titulaires WHERE id = ?")
      .bind(t.titulaire)
      .first<{ vu_le: number; veille_le: number | null; avis_effacement_le: number | null }>();
    expect(v).toEqual({ vu_le: debutDuJour(Date.now()), veille_le: null, avis_effacement_le: null });
  });
});
