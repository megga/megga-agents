// Une personne écrit à son clone, avec ses mots (.essai/sim/demandes.json, ecrire-demandes.mjs) : quel workflow part, avec quelle
// entrée, et que répond le clone. Quand il pose une question, elle répond, deux fois au plus.

import { expect, it } from "vitest";
import toutes from "../.essai/sim/demandes.json";
import { type Cas, preparer } from "./jouer-workflow";
import { appel, dans, deciderTout, demander, type Json, laisserPasser, parGroupe, relever, viderJournaux } from "./outils";

type Demande = Pick<Cas, "cle" | "nom" | "langue" | "qui" | "mails" | "evenements" | "applications" | "cles" | "entree"> & { facon: string; message: string; manque: string | null; autre: string | null };
const NOMS: Record<string, string> = { fr: "French", de: "German", it: "Italian", en: "English" };

const lances = (titulaire: string) =>
  dans(titulaire, async (m) =>
    Promise.all(m.sql("SELECT w.id, w.workflow, w.etat FROM workflows w ORDER BY w.rowid").map(async (w) => ({ workflow: w.workflow, etat: w.etat }))),
  ) as Promise<Json[]>;
const outilsDe = (titulaire: string) =>
  dans(titulaire, async (m) => m.sql("SELECT genre, nom, decision FROM etapes WHERE genre = 'outil' ORDER BY rowid").map((e) => `${e.nom} ${e.decision}`)) as Promise<string[]>;

async function jouer(d: Demande): Promise<Json> {
  const debut = Date.now();
  const t = await preparer(d);
  const fil: { de: string; texte: string }[] = [];
  let texte = d.message;
  for (let tour = 0; tour < 3; tour++) {
    fil.push({ de: "titulaire", texte });
    const r = await appel("/messages", t.jeton, { texte });
    if (r.statut !== 200) {
      fil.push({ de: "erreur", texte: `${r.statut} ${JSON.stringify(r.corps)}` });
      break;
    }
    fil.push({ de: "clone", texte: r.corps.reponse ?? "", ...(r.corps.cartes?.length ? { cartes: r.corps.cartes.length } : {}), ...(r.corps.echec ? { echec: r.corps.echec } : {}) } as never);
    const l = await lances(t.titulaire);
    if (l.length || !/\?/.test(r.corps.reponse ?? "")) break;
    texte = await demander(fil.map((x) => `${x.de}: ${x.texte}`).join("\n\n"), {
      systeme: `You are ${d.qui}, answering your assistant's question on your phone. Write in ${NOMS[d.langue]}, one or two sentences, giving exactly what it asks, from: ${JSON.stringify(d.entree)}. If it asks for something you do not have, say you do not know. Only the message.`,
    });
    if (!texte.trim()) break;
  }
  await laisserPasser(t.titulaire);
  const decisions = await deciderTout(t.jeton, t.titulaire, "oui");
  return {
    cle: d.cle, nom: d.nom, langue: d.langue, facon: d.facon, manque: d.manque, autre: d.autre, applications: d.applications, attendu: d.entree, fil,
    lances: await lances(t.titulaire), outils: await outilsDe(t.titulaire), decisions: decisions.map(({ outil, entree, statut, erreur }) => ({ outil, entree, statut, erreur })), ms: Date.now() - debut,
  };
}

export function jouerPart(part: number, parts: number): void {
  it(`les demandes en langage courant, part ${part} sur ${parts}`, async () => {
    const l = (toutes as unknown as Demande[]).filter((_, i) => i % parts === part - 1);
    let faits = 0;
    await parGroupe(l, 8, async (d) => {
      await relever(await jouer(d).catch((e) => ({ cle: d.cle, nom: d.nom, facon: d.facon, langue: d.langue, erreur: String(e?.stack ?? e).slice(0, 600) })));
      if (++faits % 8 === 0) await viderJournaux();
    });
    expect(faits).toBe(l.length);
  });
}
