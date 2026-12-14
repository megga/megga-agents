// « Lancer maintenant » une routine (le Journal, « Prévu » ; src/titulaire/routines.ts, lancer et lancerMaintenant) : une
// occurrence de plus, tout de suite, menée par l'alarme avec les gardes de l'horaire ; l'horaire ne bouge pas ; jamais deux
// fois pour un double clic, même pendant l'attente dans la file ; rien n'est planifié pour être sauté, ni remis à plus tard.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { LANCEE, mettreDeCote, prendreLancee, TOLERANCE_MS } from "../src/titulaire/routines";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

const EVENEMENT = `SUITE ${JSON.stringify([["creer_evenement", { titre: "Point hebdo", debut: "2026-12-10T09:00:00Z", fin: "2026-12-10T10:00:00Z" }]])}`;

const lignes = (titulaire: string, q: string) => dans(titulaire, async (m) => m.sql(q));
const routine = async (titulaire: string, id: number) => (await lignes(titulaire, `SELECT * FROM routines WHERE id = ${id}`))[0] as Json | undefined;
const lancees = (titulaire: string, id: number) => lignes(titulaire, `SELECT quand, donnees FROM echeances WHERE genre = '${LANCEE}' AND json_extract(donnees, '$.id') = ${id}`);
const horaire = (titulaire: string, id: number) => lignes(titulaire, `SELECT quand, donnees FROM echeances WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ${id}`);
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
const taches = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches"))[0].n as number;
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"));
const alarme = async (titulaire: string) => runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
const lancer = (jeton: string, id: number) => appel(`/routines/${id}/lancer`, jeton, {});

async function creer(jeton: string, consigne: string, frequence: unknown = { jour: "07:30" }): Promise<number> {
  const r = await appel("/routines", jeton, { agent: 1, consigne, frequence });
  expect(r.statut).toBe(201);
  return r.corps.id as number;
}

beforeEach(viderJournaux);

describe("Lancer maintenant", () => {
  it("une occurrence de plus, menée par l'alarme comme celles de l'horaire ; l'horaire inchangé", async () => {
    const { jeton, titulaire } = await inscrire("lancer-mene@exemple.fr");
    await dejaFait(titulaire);
    const id = await creer(jeton, EVENEMENT);
    const avant = await routine(titulaire, id);
    const prevu = await horaire(titulaire, id);
    expect(await lancer(jeton, id)).toEqual({ statut: 202, corps: { lancee: true } });
    expect(await lancees(titulaire, id)).toHaveLength(1);
    expect(((await appel("/routines", jeton)).corps as Json[]).find((r) => r.id === id)).toMatchObject({ lancee: true });
    // Rien ne tourne avant l'alarme.
    expect(await taches(titulaire)).toBe(0);
    await alarme(titulaire);
    expect(await lancees(titulaire, id)).toEqual([]);
    expect(((await appel("/routines", jeton)).corps as Json[]).find((r) => r.id === id)).toMatchObject({ lancee: false });
    // Proposée comme une routine de l'horaire : rien de créé, la raison et le motif des routines.
    expect((await appel("/a-valider", jeton)).corps).toMatchObject([{ outil: "creer_evenement", motif: "routine", cause: { genre: "routine" } }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM evenements")).toEqual([{ n: 0 }]);
    const apres = await routine(titulaire, id);
    expect(apres).toMatchObject({ dernier_etat: "a_valider", active: 1, prochaine: avant!.prochaine });
    expect(await lignes(titulaire, `SELECT routine FROM routines_taches WHERE tache = '${apres!.derniere_tache}'`)).toEqual([{ routine: id }]);
    expect(await horaire(titulaire, id)).toEqual(prevu);
  });

  it("un double clic ne paie jamais deux fois ; relancée une fois la première menée", async () => {
    const { jeton, titulaire } = await inscrire("lancer-double@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    expect((await lancer(jeton, id)).statut).toBe(202);
    expect(await lancer(jeton, id)).toMatchObject({ statut: 409, corps: { champ: "id" } });
    expect(await lancees(titulaire, id)).toHaveLength(1);
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(1);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "faite" });
    expect((await lancer(jeton, id)).statut).toBe(202);
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(2);
  });

  it("une routine « une fois » lancée avant son heure reste planifiée", async () => {
    const { jeton, titulaire } = await inscrire("lancer-une-fois@exemple.fr");
    const quand = Date.now() + 3 * 3600_000;
    const id = await creer(jeton, "Bonjour.", { une_fois: quand });
    expect((await lancer(jeton, id)).statut).toBe(202);
    await alarme(titulaire);
    expect(await routine(titulaire, id)).toMatchObject({ active: 1, prochaine: quand, dernier_etat: "faite" });
    expect(await horaire(titulaire, id)).toHaveLength(1);
  });

  it("les refus : introuvable, en pause, clone en pause, plafond du jour ; rien n'est planifié", async () => {
    const { jeton, titulaire } = await inscrire("lancer-refus@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    expect(await lancer(jeton, 999)).toMatchObject({ statut: 404, corps: { champ: "id" } });
    expect((await appel(`/routines/${id}`, jeton, { active: false }, "PUT")).statut).toBe(200);
    expect(await lancer(jeton, id)).toMatchObject({ statut: 409, corps: { champ: "active" } });
    expect((await appel(`/routines/${id}`, jeton, { active: true }, "PUT")).statut).toBe(200);
    expect((await appel("/pause", jeton, { pause: true })).statut).toBe(200);
    expect(await lancer(jeton, id)).toMatchObject({ statut: 409, corps: { champ: "etat" } });
    expect((await appel("/pause", jeton, { pause: false })).statut).toBe(200);
    await dans(titulaire, async (x) => {
      const m = x as unknown as VraiMagasin;
      m.poser("depense_jour", new Date().toISOString().slice(0, 10));
      m.poser("depense_micro", m.depenseDuJour().plafond);
    });
    expect(await lancer(jeton, id)).toMatchObject({ statut: 409, corps: { champ: "etat" } });
    expect(await lancees(titulaire, id)).toEqual([]);
    // Sans session : refusé avant tout.
    expect((await appel(`/routines/${id}/lancer`, undefined, {})).statut).toBe(401);
  });

  it("mis en pause entre le clic et l'alarme : sautée, notée, aucun appel de modèle ni crédit", async () => {
    const { jeton, titulaire } = await inscrire("lancer-pause@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    expect((await lancer(jeton, id)).statut).toBe(202);
    expect((await appel("/pause", jeton, { pause: true })).statut).toBe(200);
    const credits = await utilises(titulaire);
    await viderJournaux();
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(0);
    expect(await utilises(titulaire)).toBe(credits);
    expect(await appelsModele()).toEqual([]);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: "pause", derniere_tache: null });
  });

  it("la routine mise en pause, modifiée ou supprimée entre le clic et l'alarme : rien n'est mené", async () => {
    const { jeton, titulaire } = await inscrire("lancer-change@exemple.fr");
    const a = await creer(jeton, "Bonjour.");
    const b = await creer(jeton, "Bonsoir.", { jour: "08:30" });
    const c = await creer(jeton, "Salut.", { jour: "09:30" });
    for (const id of [a, b, c]) expect((await lancer(jeton, id)).statut).toBe(202);
    expect((await appel(`/routines/${a}`, jeton, { active: false }, "PUT")).statut).toBe(200);
    expect((await appel(`/routines/${b}`, jeton, { consigne: "Bonne nuit." }, "PUT")).statut).toBe(200);
    expect(await lancees(titulaire, b)).toEqual([]);
    expect((await appel(`/routines/${c}`, jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await lancees(titulaire, c)).toEqual([]);
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, a)).toMatchObject({ dernier_etat: null });
    expect(await routine(titulaire, b)).toMatchObject({ dernier_etat: null });
  });

  it("toute modification, une autre heure comprise, abandonne le lancement, même déjà sorti par l'alarme", async () => {
    const { jeton, titulaire } = await inscrire("lancer-heure@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    expect((await lancer(jeton, id)).statut).toBe(202);
    expect((await appel(`/routines/${id}`, jeton, { frequence: { jour: "10:30" } }, "PUT")).corps).toMatchObject({ lancee: false });
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(0);
    // Déjà sorti de son échéance : relu à maj_le, il ne part pas avec la routine changée.
    expect((await lancer(jeton, id)).statut).toBe(202);
    const [{ donnees }] = (await lancees(titulaire, id)) as { donnees: string }[];
    expect((await appel(`/routines/${id}`, jeton, { consigne: "Bonsoir." }, "PUT")).statut).toBe(200);
    await dans(titulaire, async (m) => m.sql(`INSERT INTO echeances (genre, quand, donnees) VALUES ('${LANCEE}', 0, ?)`, donnees));
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: null });
  });

  it("en vol, de la sortie de l'échéance à sa note : un second clic est refusé, la routine se dit lancée", async () => {
    const { jeton, titulaire } = await inscrire("lancer-vol@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    const rendre = await dans(titulaire, async (m) => prendreLancee(m as unknown as VraiMagasin, id));
    expect(await lancer(jeton, id)).toMatchObject({ statut: 409, corps: { champ: "id" } });
    expect(((await appel("/routines", jeton)).corps as Json[])[0]).toMatchObject({ lancee: true });
    await dans(titulaire, async () => rendre());
    expect(((await appel("/routines", jeton)).corps as Json[])[0]).toMatchObject({ lancee: false });
    expect((await lancer(jeton, id)).statut).toBe(202);
  });

  it("une occurrence mise de côté, recouverte par un lancement : la routine garde un horaire", async () => {
    const { jeton, titulaire } = await inscrire("lancer-marque@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    const prevue = Date.now() - 60_000;
    // L'alarme l'a mise de côté (le clone attendait) et l'a repoussée ; puis le clone repart sans relance de l'échéance.
    await dans(titulaire, async (x) => {
      const m = x as unknown as VraiMagasin;
      m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
      mettreDeCote(m, "attente", Date.now() + 86_400_000);
      m.sql("UPDATE echeances SET quand = ? WHERE genre = 'routine'", Date.now() + 86_400_000);
    });
    expect((await lancer(jeton, id)).statut).toBe(202);
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(1);
    // L'échéance mise de côté arrive : sa marque recouverte, elle est périmée, et la suivante est planifiée.
    await dans(titulaire, async (m) => m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'routine'"));
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(1);
    const [e] = (await horaire(titulaire, id)) as { quand: number }[];
    expect(e.quand).toBeGreaterThan(Date.now());
    expect((await routine(titulaire, id))!.prochaine).toBe(e.quand);
  });

  it("une coupure ou le clone qui attend : le lancement dû est abandonné, jamais remis à plus tard", async () => {
    const { jeton, titulaire } = await inscrire("lancer-coupure@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    expect((await lancer(jeton, id)).statut).toBe(202);
    await dans(titulaire, async (m) => mettreDeCote(m as unknown as VraiMagasin, "coupee", Date.now() + 3600_000));
    expect(await lancees(titulaire, id)).toEqual([]);
  });

  it("l'agent supprimé : ses lancements partent avec ses routines", async () => {
    const { jeton, titulaire } = await inscrire("lancer-agent@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { libre: "Comptabilité" } })).statut).toBe(201);
    const r = await appel("/routines", jeton, { agent: 2, consigne: "Bonjour.", frequence: { jour: "07:30" } });
    expect((await lancer(jeton, r.corps.id)).statut).toBe(202);
    expect((await appel("/agents/2", jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await lancees(titulaire, r.corps.id)).toEqual([]);
  });

  it("retenu plus d'une heure (l'instance redémarrée) : abandonné sans rien noter, et il n'empêche plus un nouveau clic", async () => {
    const { jeton, titulaire } = await inscrire("lancer-retard@exemple.fr");
    const id = await creer(jeton, "Bonjour.");
    expect((await lancer(jeton, id)).statut).toBe(202);
    const le = Date.now() - TOLERANCE_MS - 60_000;
    await dans(titulaire, async (m) => m.sql(`UPDATE echeances SET quand = ?, donnees = json_set(donnees, '$.le', ?) WHERE genre = '${LANCEE}'`, Date.now() + 86_400_000, le));
    expect(((await appel("/routines", jeton)).corps as Json[])[0]).toMatchObject({ lancee: false });
    expect((await lancer(jeton, id)).statut).toBe(202);
    expect(await lancees(titulaire, id)).toHaveLength(2);
    // La vieille échéance due, la nouvelle plus tard : la vieille est abandonnée.
    await dans(titulaire, async (m) => m.sql(`UPDATE echeances SET quand = CASE WHEN json_extract(donnees, '$.le') = ? THEN 0 ELSE ? END WHERE genre = '${LANCEE}'`, le, Date.now() + 86_400_000));
    await alarme(titulaire);
    expect(await taches(titulaire)).toBe(0);
    expect(await routine(titulaire, id)).toMatchObject({ dernier_etat: null, derniere: null });
  });
});
