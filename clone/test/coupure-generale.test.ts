// La coupure générale (docs/clone-agent/22, la réponse aux incidents) : un seul geste de MEGGA arrête tous les clones comme
// une coupure de chacun (aucun modèle, aucune action, aucun envoi), sans rien écrire dans les instances ; le titulaire garde
// ses droits (lire, exporter, effacer). Levée, tout reprend seul.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

/** La variable de la porte et des instances, posée comme le ferait un déploiement (les liaisons sont communes). */
async function coupure(titulaire: string, valeur: string | undefined) {
  await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
    (o as unknown as { env: Record<string, unknown> }).env.COUPURE_GENERALE = valeur;
  });
}

let titulaireCourant = "";
afterEach(async () => {
  if (titulaireCourant) await coupure(titulaireCourant, undefined);
});

describe("la coupure générale", () => {
  it("rien ne part, aucun modèle n'est appelé ; lire, exporter restent possibles ; levée, tout reprend", async () => {
    const { jeton, titulaire } = (await appel("/inscription", undefined, { courriel: "coupure@exemple.fr", prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps;
    titulaireCourant = titulaire;
    const a = (((await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a: "coupure@exemple.fr", sujet: "Bilan", corps: "Voici." })}` })).corps as Json).actions as Json[])[0];
    expect(a).toMatchObject({ decision: "proposer" });

    await coupure(titulaire, "1");
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = (await appel("/messages", jeton, { texte: "Bonjour" })).corps as Json;
    expect(r).toMatchObject({ reponse: "Votre clone est en pause.", actions: [] });
    expect(((await (await env.FAUX.fetch("https://x/__journal")).json()) as unknown[]).length).toBe(0);
    const oui = await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" });
    expect([oui.statut, oui.corps.erreur]).toEqual([400, "clone coupé par MEGGA : rien ne part"]);
    expect((await appel("/export", jeton)).statut).toBe(200);
    expect((await appel("/journal", jeton)).statut).toBe(200);
    // Rien n'est écrit dans l'instance : levée, la coupure ne laisse aucune trace.
    expect(await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => (o as unknown as { m: { brut(c: string): string | null } }).m.brut("coupe_megga"))).toBeNull();

    await coupure(titulaire, undefined);
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
  });
});

describe("security.txt (RFC 9116)", () => {
  it("sans contact posé, il n'existe pas (jamais un contact inventé)", async () => {
    const r = await SELF.fetch("https://clone.megga.ai/.well-known/security.txt");
    expect(r.status).toBe(404);
    await r.body?.cancel();
  });

  it("avec un contact : le contact, une expiration à venir, les langues ; un contact mal formé n'est pas servi", async () => {
    const e = env as unknown as Record<string, string | undefined>;
    try {
      e.SECURITE_CONTACT = "mailto:securite@megga.example";
      const t = await (await SELF.fetch("https://clone.megga.ai/.well-known/security.txt")).text();
      expect(t).toMatch(/^Contact: mailto:securite@megga\.example\nExpires: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\nPreferred-Languages: fr, en\n$/);
      expect(Date.parse(t.match(/Expires: (\S+)/)![1])).toBeGreaterThan(Date.now() + 100 * 86_400_000);
      e.SECURITE_CONTACT = "securite@megga.example\nPolicy: https://pirate.example";
      const r = await SELF.fetch("https://clone.megga.ai/.well-known/security.txt");
      expect(r.status).toBe(404);
      await r.body?.cancel();
    } finally {
      e.SECURITE_CONTACT = undefined;
    }
  });

  it("la politique du signalement, sur le site, en dernière ligne ; une politique mal formée n'est pas servie", async () => {
    const e = env as unknown as Record<string, string | undefined>;
    try {
      e.SECURITE_CONTACT = "mailto:support@megga.ai";
      e.SECURITE_POLITIQUE = "https://megga.ai/mentions-legales/#4-signaler-une-faille";
      let t = await (await SELF.fetch("https://clone.megga.ai/.well-known/security.txt")).text();
      expect(t).toMatch(/\nPreferred-Languages: fr, en\nPolicy: https:\/\/megga\.ai\/mentions-legales\/#4-signaler-une-faille\n$/);
      for (const faux of ["http://megga.ai/mentions-legales/", "https://megga.ai/x\nContact: mailto:pirate@exemple.fr"]) {
        e.SECURITE_POLITIQUE = faux;
        t = await (await SELF.fetch("https://clone.megga.ai/.well-known/security.txt")).text();
        expect(t).not.toContain("Policy:");
        expect(t).not.toContain("pirate");
      }
    } finally {
      e.SECURITE_CONTACT = undefined;
      e.SECURITE_POLITIQUE = undefined;
    }
  });
});
