// Un geste (plan 26.E, E3) et un signal (E4) de bout en bout : l'instance, le vrai relais par sa vraie liaison, et un serveur écrit d'après le contrat.
// Seule l'empreinte change en route : la liste du relais est fixe, et l'entreprise de l'essai se tire au hasard.
import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import { verifierEnveloppe } from "../../commun/enveloppe";
import { empreintesDe } from "../../entreprises/src/porte/routage";
import { empreinteRelais, LISTE_ESSAI } from "../relais-entreprises-reglages";
import { avecGestes, demande, M_PRIX } from "./avec-gestes";
import { admin, type Json } from "./outils";

const { adresse } = LISTE_ESSAI[2];

it("la liste se lit, s'accorde, le geste part signé et son prix arrive à la personne", async () => {
  const s = await avecGestes({ lectures: null, config: { roles: { visiteur: ["lire_prix"] } } });
  // Une version dont l'essai garde le secret, comme l'entreprise : la première est retirée.
  const { corps: cles } = await admin(s.e, "emettre", { entreprise: s.id, sens: "emis" });
  await admin(s.e, "retirer", { entreprise: s.id, sens: "emis", version: 1 });
  const { relais: entreprise } = await empreintesDe(s.e, s.id);
  await env.FAUX_RELAIS_ENTREPRISES.fetch("https://relais.essai/regler", { method: "POST", body: JSON.stringify({ entreprise, vrai: empreinteRelais("cabinet-serveur") }) });
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });

  const { corps: releve } = await s.relever();
  expect(releve).toMatchObject({ etat: "pause", absents: [], gestes: [{ nom: "lire_prix", genre: "lire", adresse }] });
  expect((await s.accorder(releve.attente, ["lire_prix"])).statut).toBe(200);
  await s.prevoir(demande([M_PRIX, { prestation: "révision" }]), { texte: "La révision coûte 90 EUR." });
  const { personne, lus } = await s.demander("Combien coûte une révision ?");
  expect([lus, await s.issues()]).toEqual([["La révision coûte 90 EUR."], ["lire_prix rendu"]]);

  // Ce que le serveur a reçu : la liste pour MEGGA, la liste relue avant le geste, puis le geste, tous signés pour lui.
  const recus = ((await (await env.FAUX.fetch("https://x/__journal")).json()) as Json[]).filter((x) => x.hote === new URL(adresse).host);
  expect(recus.map((x) => JSON.parse(x.corps).method)).toEqual(["tools/list", "tools/list", "tools/call"]);
  const lues = await Promise.all(recus.map((x) => verifierEnveloppe({ enveloppe: x.enveloppe, signature: x.signature, corps: new TextEncoder().encode(x.corps), methode: x.methode, chemin: x.chemin, destinataire: adresse, maintenant: s.heure, secrets: new Map([[cles.version, cles.secret]]) })));
  expect(lues).toMatchObject([{ enveloppe: { personne: "" } }, { enveloppe: { personne: "" } }, { enveloppe: { canal: "essai", personne, portee: "visiteur" } }]);
  expect(new Set(recus.map((x) => x.cle))).toEqual(new Set([`Bearer ${cles.cle}`]));
});

it("un signal part signé pour la route des signaux, et le relais le remet", async () => {
  const s = await avecGestes({ lectures: null, config: { roles: { visiteur: [] } } });
  const { corps: cles } = await admin(s.e, "emettre", { entreprise: s.id, sens: "emis" });
  await admin(s.e, "retirer", { entreprise: s.id, sens: "emis", version: 1 });
  const { relais: entreprise } = await empreintesDe(s.e, s.id);
  await env.FAUX_RELAIS_ENTREPRISES.fetch("https://relais.essai/regler", { method: "POST", body: JSON.stringify({ entreprise, vrai: empreinteRelais("cabinet-serveur") }) });
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });

  const { personne } = await s.ecrire("urgence");
  await s.passer();
  const recus = ((await (await env.FAUX.fetch("https://x/__journal")).json()) as Json[]).filter((x) => x.hote === new URL(adresse).host);
  expect(recus.map((x) => x.chemin)).toEqual([`${new URL(adresse).pathname}/signaux`]);
  const [x] = recus;
  expect(JSON.parse(x.corps)).toMatchObject({ genre: "main_a_prendre", canal: "essai", personne, details: { raison: "alerte" } });
  const lue = await verifierEnveloppe({ enveloppe: x.enveloppe, signature: x.signature, corps: new TextEncoder().encode(x.corps), methode: x.methode, chemin: x.chemin, destinataire: adresse, maintenant: s.heure, secrets: new Map([[cles.version, cles.secret]]) });
  expect(lue).toMatchObject({ enveloppe: { portee: "", canal: "", personne: "" } });
  expect(await s.sql("SELECT etat FROM signaux")).toEqual([{ etat: "remis" }]);
});
