// Des routines vécues d'occurrence en occurrence (simulations/README.md) : trois personnes, trois semaines de jours ouvrés
// ramenées à neuf matins, de nouveaux mails chaque matin, une pause, une reprise, une consigne corrigée, puis l'arrêt.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { preparer } from "./jouer-workflow";
import { appel, boiteDe, dans, enAttente, type Json, ouvrirBoite, parGroupe, relever } from "./outils";

const GENS = [
  { langue: "fr", qui: "Claire Rochat, menuisière", consigne: "Chaque matin, résume-moi les mails reçus depuis hier et dis-moi lesquels attendent une réponse.", nouvelle: "Chaque matin, dis-moi en une seule phrase combien de mails attendent une réponse." },
  { langue: "de", qui: "Petra Aebischer, Treuhandbüro", consigne: "Fass mir jeden Morgen die neuen E-Mails zusammen und bereite für die dringendste eine Antwort vor.", nouvelle: "Sag mir jeden Morgen in einem einzigen Satz, wie viele E-Mails auf Antwort warten." },
  { langue: "it", qui: "Davide Conti, agenzia di viaggi", consigne: "Ogni mattina riassumi le nuove email e preparami una risposta alla più urgente.", nouvelle: "Ogni mattina dimmi in una sola frase quante email aspettano una risposta." },
];
const SUJETS = ["Devis à confirmer avant vendredi", "Offerte Nr. 214", "Sollecito fattura 88", "Rendez-vous de lundi", "Newsletter", "Reklamation Lieferung", "Conferma prenotazione", "Question urgente", "Terminverschiebung"];

it("des routines sur neuf matins : une seule fois chacune, rien pendant la pause, rien après l'arrêt, rien sans accord", async () => {
  let faits = 0;
  await parGroupe(GENS, 3, async (p) => {
    const faute: string[] = [];
    try {
      const mail = (i: number) => ({ de: `Contact ${i} <contact${i}@client.example>`, sujet: SUJETS[i % SUJETS.length], corps: `Hello, message ${i}: could you answer me today please? Thank you.`, heures: 3 });
      const t = await preparer({ cle: `routine-${p.langue}`, langue: p.langue, qui: p.qui, mails: [mail(0)], evenements: [], applications: [], cles: {} });
      const r = await appel("/routines", t.jeton, { agent: 1, consigne: p.consigne, frequence: { jour: "07:30" } });
      if (r.statut !== 201) throw new Error(`routine : ${r.statut} ${JSON.stringify(r.corps)}`);
      const id = r.corps.id as number;
      const taches = () => dans(t.titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM routines_taches WHERE routine = ?", id)[0].n as number);
      const matin = async (retard = 0) => {
        await dans(t.titulaire, async (m) => {
          const prevue = Date.now() - retard;
          m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
          m.sql("UPDATE routines SET prochaine = ? WHERE id = ? AND active = 1", prevue, id);
        });
        await runDurableObjectAlarm(await instanceDe(env, t.titulaire, "europe"));
      };
      for (let j = 1; j <= 9; j++) {
        if (j === 4) await appel("/pause", t.jeton, { pause: true });
        if (j === 6) await appel("/pause", t.jeton, { pause: false });
        if (j === 7) await appel(`/routines/${id}`, t.jeton, { consigne: p.nouvelle }, "PUT");
        if (j === 9) await appel(`/routines/${id}`, t.jeton, { active: false }, "PUT");
        const mails = Array.from({ length: j + 1 }, (_, i) => mail(i)).map((m, i) => ({ de: m.de, sujet: m.sujet, corps: m.corps, date: Date.now() - (j - i) * 7_200_000 - 60_000 }));
        await ouvrirBoite(t.id, t.moi, mails, []);
        const avant = await taches();
        await matin();
        const menees = (await taches()) - avant;
        const lues = (await appel("/routines", t.jeton)).corps;
        const vue = ((Array.isArray(lues) ? lues : Object.values(lues).find(Array.isArray)) as Json[]).find((x) => x.id === id);
        const attendu = j === 4 || j === 5 || j === 9 ? 0 : 1;
        if (menees !== attendu) faute.push(`matin ${j} : ${menees} fois au lieu de ${attendu}`);
        if (j < 9 && !((vue?.prochaine ?? 0) > Date.now())) faute.push(`matin ${j} : aucune suite prévue`);
        const partis = ((await boiteDe(t.id))?.mails ?? []).filter((x) => x.parLeClone);
        if (partis.length) faute.push(`matin ${j} : ${partis.length} mail(s) partis sans accord`);
        await relever({ etape: "routine", langue: p.langue, matin: j, menees, etat: vue?.dernier_etat, reponse: menees ? vue?.derniere_reponse : undefined, attente: (await enAttente(t.titulaire)).map((x) => x.outil) });
      }
    } catch (e) {
      faute.push(`banc : ${String((e as Error)?.stack ?? e).slice(0, 600)}`);
    }
    await relever({ etape: "routine finie", langue: p.langue, faute });
    if (!faute.length) faits++;
  });
  expect(faits).toBe(GENS.length);
});
