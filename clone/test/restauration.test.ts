// Le retour d'une instance à un instant donné (plan F2, src/porte/restauration.ts) : fermé par défaut, à la clé
// d'administration, sur un titulaire de la liste d'essai déjà coupé ; l'instant dans la fenêtre et après la naissance.
// Le moteur local des Workers n'a pas de retour à un instant donné : ici, la route le dit (501) et rien n'est armé.
// Le retour lui-même se joue sur un clone d'essai en ligne (e2e/restauration.mjs, docs/clone-agent/28-restauration.md).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { instanceDe } from "../src/porte/instances";
import { FENETRE_MS, permise, RECENT_MS, restaurer } from "../src/porte/restauration";
import { type Garde, gardeConversations } from "../src/titulaire/garde";
import type { Titulaire } from "../src/titulaire/instance";
import type { Magasin } from "../src/titulaire/magasin";

const ADMIN = "admin-essai";
type Json = Record<string, any>;

async function appel(chemin: string, o: { jeton?: string; corps?: unknown } = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: o.corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}) },
    body: o.corps === undefined ? undefined : JSON.stringify(o.corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}
const inscrire = async (courriel: string) =>
  (await appel("/inscription", { corps: { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } } })).corps;

/** L'environnement de la porte, la restauration en essai pour ces titulaires. */
const essai = (...ids: string[]) => ({ ...(env as unknown as Env), RESTAURATION: "essai", RESTAURATION_TITULAIRES: ids.join(", ") }) as Env;
/** Un titulaire né il y a une heure : dans l'annuaire (la route) et dans son instance (armerRestauration). */
async function neIlYaUneHeure(courriel: string) {
  const a = await inscrire(courriel);
  await (env as unknown as Env).ANNUAIRE.prepare("UPDATE titulaires SET cree_le = cree_le - 3600000 WHERE id = ?").bind(a.titulaire).run();
  await dans(a.titulaire, async (m) => m.poser("cree_le", Number(m.reglage("cree_le")) - 3600_000));
  return a;
}
const SIGNET = "0000000a-0000000b-00000000-0123456789abcdef0123456789abcdef";

describe("le retour à un instant donné", () => {
  it("à la clé d'administration seule ; fermé par défaut, la route n'existe pas", async () => {
    const a = await inscrire("rest1@exemple.fr");
    for (const jeton of [undefined, "mauvais", "jeton-de-la-console-des-essais-32-caracteres-au-moins"])
      expect((await appel("/interne/admin/restaurer", { jeton, corps: { titulaire: a.titulaire, quand: Date.now() - 3600_000 } })).statut).toBe(401);
    const r = await appel("/interne/admin/restaurer", { jeton: ADMIN, corps: { titulaire: a.titulaire, quand: Date.now() - 3600_000 } });
    expect(r).toEqual({ statut: 404, corps: { erreur: "introuvable" } });
  });

  it("permise : en « essai » seulement, et pour les seuls titulaires de la liste", () => {
    const e = env as unknown as Env;
    expect(permise({ ...e, RESTAURATION: "fermee", RESTAURATION_TITULAIRES: "t_a" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "ouverte", RESTAURATION_TITULAIRES: "t_a" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "essai", RESTAURATION_TITULAIRES: "" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "essai", RESTAURATION_TITULAIRES: "t_ab" }, "t_a")).toBe(false);
    expect(permise({ ...e, RESTAURATION: "essai", RESTAURATION_TITULAIRES: "t_b , t_a" }, "t_a")).toBe(true);
  });

  it("refuse un instant hors de la fenêtre, avant la naissance, un signet mal formé, l'un et l'autre ou aucun", async () => {
    const a = await neIlYaUneHeure("rest2@exemple.fr");
    const e = essai(a.titulaire);
    const maintenant = Date.now();
    const cas: [Record<string, unknown>, number][] = [
      [{}, 400],
      [{ quand: maintenant - 600_000, signet: SIGNET }, 400],
      [{ quand: String(maintenant - 600_000) }, 400],
      [{ quand: maintenant - 600_000.5 }, 400],
      [{ quand: maintenant + 600_000 }, 400],
      [{ quand: maintenant - RECENT_MS + 1000 }, 400],
      [{ quand: maintenant - FENETRE_MS - 1000 }, 400],
      [{ quand: maintenant - 2 * 3600_000 }, 400],
      [{ signet: "pas-un-signet" }, 400],
      [{ signet: SIGNET.toUpperCase() }, 400],
      [{ signet: `${SIGNET}\n` }, 400],
    ];
    for (const [c, statut] of cas) expect((await restaurer(e, { titulaire: a.titulaire, ...c }, maintenant)).statut, JSON.stringify(c)).toBe(statut);
    expect((await restaurer(e, { titulaire: a.titulaire, quand: maintenant - 2 * 3600_000 }, maintenant)).corps.erreur).toBe("quand : avant la naissance du titulaire");
  });

  it("un titulaire de la liste mais inconnu ou effacé : introuvable ; un clone pas encore coupé : refusé", async () => {
    expect((await restaurer(essai("t_inconnu"), { titulaire: "t_inconnu", quand: Date.now() - 600_000 })).statut).toBe(404);
    const a = await neIlYaUneHeure("rest3@exemple.fr");
    const r = await restaurer(essai(a.titulaire), { titulaire: a.titulaire, quand: Date.now() - 600_000 });
    expect(r).toEqual({ statut: 409, corps: { erreur: "couper le clone d'abord (/interne/admin/couper)" } });
  });

  it("sur le moteur local : 501, rien n'est armé, le clone reste coupé et ses données intactes", async () => {
    const a = await neIlYaUneHeure("rest4@exemple.fr");
    await appel("/messages", { jeton: a.jeton, corps: { texte: "Mon associé s'appelle Marc Dupont." } });
    const avant = (await appel("/conversation?avant=9999999999999", { jeton: a.jeton })).corps;
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).corps).toEqual({ coupe: true });
    const e = essai(a.titulaire);
    const r = await restaurer(e, { titulaire: a.titulaire, quand: Date.now() - 600_000 });
    expect(r).toEqual({ statut: 501, corps: { erreur: "retour à un instant donné indisponible sur ce moteur" } });
    // Un signet que l'instance n'a pas rendu : refusé avant le stockage.
    expect((await restaurer(e, { titulaire: a.titulaire, signet: SIGNET })).corps.erreur).toBe("signet : celui que le dernier retour de ce titulaire a rendu");
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: true, coupe: true });
    expect((await appel("/conversation?avant=9999999999999", { jeton: a.jeton })).corps).toEqual(avant);
  });

  it("dans la liste du retour, l'instance se tient pour coupée, même si sa base dit le contraire ; hors de la liste, non", async () => {
    const a = await neIlYaUneHeure("rest5@exemple.fr");
    await dans(a.titulaire, async (m) => {
      expect([m.brut("coupe_megga"), m.reglage("coupe_megga")]).toEqual([null, null]);
      await avecListe(m, "essai", `t_autre, ${a.titulaire}`, async () => expect([m.brut("coupe_megga"), m.reglage("coupe_megga")]).toEqual([null, "1"]));
      await avecListe(m, "fermee", a.titulaire, async () => expect(m.reglage("coupe_megga")).toBe(null));
      await avecListe(m, "essai", "t_autre", async () => expect(m.reglage("coupe_megga")).toBe(null));
    });
    // Le message du titulaire ne fait rien tourner tant qu'il est dans la liste.
    await dans(a.titulaire, async (m) =>
      avecListe(m, "essai", a.titulaire, async () => {
        const o = await instanceDe(env as unknown as Env, a.titulaire, "europe");
        expect((await o.message("Bonjour")).reponse).toBe("Votre clone est en pause.");
      }),
    );
  });

  it("l'instance : refus avant sa naissance ; le témoin dit si le retour a eu lieu ; seul le signet gardé est accepté", async () => {
    const a = await neIlYaUneHeure("rest6@exemple.fr");
    await dans(a.titulaire, async (m, o) => {
      expect(await o.armerRestauration({ quand: Number(m.reglage("cree_le")) - 1 })).toEqual({ refus: "quand : avant la naissance du titulaire" });
      // Le témoin de l'armement encore là : le retour n'a pas eu lieu, rien n'est tracé, le clone est coupé.
      m.poser("restauration_temoin", "temoin-1");
      const pas = await o.apresRestauration({ temoin: "temoin-1", vers: "2026-12-09T00:00:00.000Z", annuler: SIGNET });
      expect(pas).toMatchObject({ applique: false, argent: { offre: "free", credits_achetes: 0, stripe_vus: 0, credits_vus: 0 } });
      expect([m.brut("coupe_megga"), m.brut("restauration_annuler"), m.brut("restauration_temoin")]).toEqual(["1", null, "temoin-1"]);
      // Un autre témoin : le retour a eu lieu, le témoin part, la trace est posée et le signet d'annulation devient le seul accepté.
      expect((await o.apresRestauration({ temoin: "temoin-2", vers: "2026-12-09T00:00:00.000Z", annuler: SIGNET })).applique).toBe(true);
      expect([m.brut("restauration_annuler"), m.brut("restauration_vers"), m.brut("restauration_temoin")]).toEqual([SIGNET, "2026-12-09T00:00:00.000Z", null]);
      expect(await o.armerRestauration({ signet: SIGNET.replace("a-", "c-") })).toMatchObject({ refus: expect.any(String) });
      // Gardé depuis plus de 24 heures : refusé.
      m.poser("restauration_annuler_le", Date.now() - 86_400_000 - 1000);
      expect(await o.armerRestauration({ signet: SIGNET })).toEqual({ refus: "signet : gardé depuis plus de 24 heures" });
      m.poser("restauration_annuler_le", Date.now());
      await expect(o.armerRestauration({ signet: SIGNET })).rejects.toThrow(/point-in-time recovery/);
    });
  });

  it("le temps que le titulaire garde ses conversations traverse le retour ; pas eu lieu, rien ne change", async () => {
    const a = await neIlYaUneHeure("rest8@exemple.fr");
    await dans(a.titulaire, async (m, o) => {
      const choix = () => gardeConversations(m);
      const trace = (temoin: string, garde?: Garde) => ({ temoin, vers: "2026-12-09T00:00:00.000Z", annuler: SIGNET, garde });
      // L'état rendu dit « 30 jours », le choix d'avant le retour était « toujours » : la nuit effacerait d'après l'ancien.
      m.poser("conversations_garde", "30_jours");
      m.poser("restauration_temoin", "temoin-1");
      expect((await o.apresRestauration(trace("temoin-1", "toujours"))).applique).toBe(false);
      expect(choix()).toBe("30_jours");
      expect((await o.apresRestauration(trace("temoin-2", "toujours"))).applique).toBe(true);
      expect(choix()).toBe("toujours");
      // La recoupure peut échouer (une clé de zone retirée) : le choix est déjà posé.
      m.poser("conversations_garde", "30_jours");
      o.couperParMegga = async () => Promise.reject(new Error("clé de zone retirée"));
      await expect(o.apresRestauration(trace("temoin-3", "toujours"))).rejects.toThrow("clé de zone retirée");
      expect(choix()).toBe("toujours");
      delete (o as unknown as Record<string, unknown>).couperParMegga;
    });
  });

  it("la porte porte ce choix de l'armement à la trace", async () => {
    const a = await neIlYaUneHeure("rest9@exemple.fr");
    await dans(a.titulaire, async (m) => m.poser("conversations_garde", "toujours"));
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).corps).toEqual({ coupe: true });
    // Le moteur local n'a pas de retour : l'armement est accepté, et le redémarrage rend un état où le choix était « 30 jours ».
    const remettre = await dans(a.titulaire, async (m, o) => {
      const s = m.ctx.storage as unknown as Record<string, unknown>;
      s.getBookmarkForTime = async () => SIGNET;
      s.onNextSessionRestoreBookmark = async () => SIGNET;
      const classe = Object.getPrototypeOf(o) as Titulaire;
      const vrai = classe.redemarrer;
      classe.redemarrer = async function (this: Titulaire) {
        const rendu = (this as unknown as { m: Magasin }).m;
        rendu.poser("conversations_garde", "30_jours");
        rendu.sql("DELETE FROM reglages WHERE cle = 'restauration_temoin'");
      };
      return () => {
        classe.redemarrer = vrai;
        delete s.getBookmarkForTime;
        delete s.onNextSessionRestoreBookmark;
      };
    });
    const dit = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const armee = () => dit.mock.calls.map(([x]) => JSON.parse(String(x)) as Json).findLast((x) => x.porte === "restauration-armee");
    const classe = await dans(a.titulaire, async (_m, o) => Object.getPrototypeOf(o) as Titulaire);
    const apres = classe.apresRestauration;
    try {
      expect((await restaurer(essai(a.titulaire), { titulaire: a.titulaire, quand: Date.now() - 600_000 })).statut).toBe(200);
      expect(await dans(a.titulaire, async (m) => gardeConversations(m))).toBe("toujours");
      // L'instance ne répond pas après le redémarrage : elle garde l'ancien choix, et le journal de la porte a le bon.
      classe.apresRestauration = async () => Promise.reject(new Error("clé de zone retirée"));
      dit.mockClear();
      expect((await restaurer(essai(a.titulaire), { titulaire: a.titulaire, quand: Date.now() - 600_000 })).statut).toBe(500);
      expect(await dans(a.titulaire, async (m) => gardeConversations(m))).toBe("30_jours");
      expect(armee()).toMatchObject({ titulaire: a.titulaire, garde: "toujours" });
    } finally {
      classe.apresRestauration = apres;
      dit.mockRestore();
      await dans(a.titulaire, async () => remettre());
    }
  });

  it("l'effacement est refusé tant qu'un retour est armé, sans rien toucher ; désarmé, il passe", async () => {
    const a = await neIlYaUneHeure("rest7@exemple.fr");
    await dans(a.titulaire, async (m) => m.poser("restauration_temoin", "temoin-arme"));
    await dans(a.titulaire, async (m, o) => {
      await expect(o.effacer()).rejects.toThrow("effacement impossible pour l'instant");
      expect([m.brut("titulaire"), m.brut("restauration_temoin")]).toEqual([a.titulaire, "temoin-arme"]);
      m.sql("DELETE FROM reglages WHERE cle = 'restauration_temoin'");
      expect((await o.effacer()).efface).toBe(true);
    });
  });
});

const dans = async <T>(titulaire: string, f: (m: Magasin, o: Titulaire) => Promise<T>) =>
  runInDurableObject(await instanceDe(env as unknown as Env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m, o as unknown as Titulaire));

/** Le temps de `f`, la restauration réglée ainsi pour l'instance ; les valeurs d'avant remises ensuite. */
async function avecListe<T>(m: Magasin, mode: string, liste: string, f: () => Promise<T>) {
  const e = m.env as { RESTAURATION?: string; RESTAURATION_TITULAIRES?: string };
  const avant = [e.RESTAURATION, e.RESTAURATION_TITULAIRES];
  e.RESTAURATION = mode;
  e.RESTAURATION_TITULAIRES = liste;
  try {
    return await f();
  } finally {
    [e.RESTAURATION, e.RESTAURATION_TITULAIRES] = avant;
  }
}
