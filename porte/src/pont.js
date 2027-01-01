// Le pont avec le clone d'un gestionnaire, côté porte de l'entreprise (docs/pont-agent-clone.md, partie 5c).
//
// Au déclencheur de 5 minutes (index.js, declencher), la porte demande au clone quelles entreprises ont un lien allumé ou une
// question en cours : les autres ne sont pas visitées, aucun conteneur ne se réveille pour rien. Puis l'objet de chaque
// entreprise fait son passage (passer) : effacer chez le clone les questions des visiteurs effacés, relever les réponses
// validées et les remettre au noyau, déposer les questions nouvelles, fermer celles qui ont eu leur réponse sur WhatsApp.
//
// Les règles tenues ici :
// - sans CLE_PONT (32 signes au moins) ou sans CLONE_URL (en https), rien ne se passe, sans erreur ;
// - une question ne part que vers un gestionnaire qui a allumé son lien : la porte le demande avant, avec les seules adresses ;
// - le numéro du visiteur ne part jamais au clone. L'objet n'en garde que l'empreinte du registre d'effacements, sous le `ref`
//   de sa question, pour retrouver ses questions le jour où il est effacé ;
// - un accusé de réception seulement quand le noyau a dit ce qu'il a fait de la réponse ; un envoi en échec se rapporte plus
//   tard, de plus en plus tard ;
// - ni question, ni réponse, ni adresse, ni numéro dans un journal ou une alerte : des comptes et des statuts.

import { lister } from "./annuaire.js";
import { empreinte } from "./effacements.js";
import { agentDe } from "./zones.js";

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;
/** Ce que le clone accepte par appel (clone/src/titulaire/pont.ts, BORNES_PONT.releve). */
const LOT = 50;
/** Une réponse que rien n'a pu remettre depuis trois jours se signale : le clone en efface le texte après neuf. */
const RETARD_MS = 3 * JOUR;
/** Une question oubliée ici après dix jours, comme dans l'index du clone, où son texte est parti après neuf. */
const GARDE_MS = 10 * JOUR;
/** Un dépôt sans réponse peut encore arriver au clone : un effacement est redemandé tant que le dépôt date de moins. */
const DEPOT_EN_ROUTE_MS = 2 * MINUTE;
const CLONE_MS = 20_000;
const NOYAU_MS = 60_000;
/** Les entreprises visitées en même temps. */
const DE_FRONT = 5;
const CLIENT = /^[a-z0-9][a-z0-9-]{0,63}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,39}$/;
/** Ce que le noyau dit d'une réponse remise : arrivée à sa fin, l'accusé peut partir (le tableau du contrat). */
const FINIES = new Set(["remise", "gardee", "deja"]);

const QUESTION = "pont_question:";
const EFFACER = "pont_effacer:";
const ATTENTE = "pont_attente:";
const LU = "pont_lu_le";
const PANNE = "pont_panne";
/** L'heure à laquelle relire les questions, même endormi : l'une d'elles attend (le plafond du jour, un clone injoignable). */
const RELIRE = "pont_relire";

/** L'attente après `n` échecs de suite : 5, 10, 20, 40, puis 60 minutes (moins une marge, le déclencheur n'est pas exact). */
export const attenteMs = (n) => Math.min(60, 5 * 2 ** (Math.max(1, n) - 1)) * MINUTE - 30_000;

/** Le pont est-il réglé ? L'adresse de la porte du clone et la clé, ou null : la porte ne fait alors rien. */
export function reglage(env) {
  const cle = env?.CLE_PONT;
  if (typeof cle !== "string" || cle.length < 32) return null;
  try {
    const url = new URL(env.CLONE_URL);
    return url.protocol === "https:" ? { origine: url.origin, cle } : null;
  } catch {
    return null;
  }
}

/** Un appel à la porte du clone. Lève si elle ne répond pas ; sinon { statut, corps }. */
async function clone({ origine, cle }, chemin, corps) {
  const r = await fetch(`${origine}${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${cle}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    // Une redirection emporterait la clé ailleurs : jamais suivie.
    redirect: "manual",
    signal: AbortSignal.timeout(CLONE_MS),
  });
  const texte = await r.text();
  let lu = null;
  try {
    lu = texte ? JSON.parse(texte) : null;
  } catch {
    lu = null;
  }
  return { statut: r.status, corps: lu };
}

const dire = (objet) => console.log(JSON.stringify({ evt: "pont", ...objet }));
const classe = (e) => String(e?.name ?? "erreur").slice(0, 60);

/** Le passage du déclencheur : les entreprises qui ont quelque chose à faire au pont, et elles seules. */
export async function passerLePont(env) {
  const r = reglage(env);
  if (!r) return null;
  try {
    const { statut, corps } = await clone(r, "/pont/liens");
    if (statut !== 200) {
      console.error("pont, porte du clone :", statut);
      return 0;
    }
    const ids = (l) => new Set((Array.isArray(l) ? l : []).filter((x) => typeof x === "string" && CLIENT.test(x)));
    const [liees, aRelever] = [ids(corps?.liees), ids(corps?.aRelever)];
    if (!liees.size && !aRelever.size) return 0;
    const clients = (await lister(env.ANNUAIRE)).filter((c) => liees.has(c.id) || aRelever.has(c.id));
    const suite = clients[Symbol.iterator]();
    const file = async () => {
      for (const c of suite)
        // Une entreprise en panne ne retient pas les autres.
        await Promise.resolve()
          // Désactivée, elle ne dépose ni ne relève plus rien : seuls ses effacements en attente partent encore.
          .then(() => agentDe(env, c)?.passerLePont({ liee: Boolean(c.actif) && liees.has(c.id), aRelever: Boolean(c.actif) && aRelever.has(c.id) }))
          .catch((e) => console.error("pont, passage d'une entreprise :", classe(e)));
    };
    await Promise.all(Array.from({ length: DE_FRONT }, file));
    return clients.length;
  } catch (e) {
    console.error("pont, passage :", classe(e));
    return 0;
  }
}

/** Le pont d'une entreprise, tenu par son objet (agent.js, AgentClient). */
export class Pont {
  /** `objet` : l'objet du client (stockage, conteneur, jeton interne, registre d'effacements, alertes). */
  constructor(objet) {
    this.objet = objet;
    this.stock = objet.ctx.storage;
    this.enCours = false;
  }

  /** Un passage. Un seul à la fois : ni deux dépôts de la même question, ni un effacement qui croise un dépôt. */
  async passer({ liee = false, aRelever = false } = {}) {
    const r = reglage(this.objet.env);
    if (!r || this.enCours) return null;
    this.enCours = true;
    try {
      const client = await this.objet.nom();
      if (!CLIENT.test(String(client ?? ""))) return null;
      await this.menage();
      const fait = { effacees: await this.effacerAuClone(r, client), relevees: 0, deposees: 0, fermees: 0 };
      // Une cellule gelée ne remet et ne lit rien : ses réponses attendent chez le clone.
      if (!(await this.objet.gel())) {
        if (aRelever) fait.relevees = await this.relever(r, client);
        if (liee && !(await this.enPanne())) Object.assign(fait, await this.deposer(r, client));
      }
      // Un visiteur effacé pendant ce passage : tout de suite, pas cinq minutes plus tard.
      fait.effacees += await this.effacerAuClone(r, client);
      if (Object.values(fait).some(Boolean)) dire({ client, ...fait });
      return fait;
    } finally {
      this.enCours = false;
    }
  }

  /**
   * Un visiteur est effacé (agent.js, effacerPersonne) : ses questions déposées sont à effacer chez le clone. Rangées d'abord :
   * le clone en panne, ou la cellule gelée, elles partent à un passage suivant. `e` : son empreinte au registre. Rend leur nombre.
   */
  async oublier(e) {
    let n = 0;
    for (const [k, q] of await this.stock.list({ prefix: QUESTION })) {
      if (q?.e !== e) continue;
      await this.stock.put(EFFACER + k.slice(QUESTION.length), { quand: Date.now(), depot: q.quand });
      n++;
    }
    const r = reglage(this.objet.env);
    // Un passage est en route : il efface lui-même avant de finir.
    if (n && r && !this.enCours) {
      this.enCours = true;
      try {
        await this.effacerAuClone(r, await this.objet.nom());
      } finally {
        this.enCours = false;
      }
    }
    return n;
  }

  /** Les effacements qui attendent, redemandés jusqu'à ce que le clone les ait faits. Rend ceux qui sont faits. */
  async effacerAuClone(r, client) {
    const attend = [...(await this.stock.list({ prefix: EFFACER }))].map(([k, v]) => ({ ref: k.slice(EFFACER.length), ...v }));
    let faits = 0;
    for (let i = 0; i < attend.length; i += LOT) {
      const lot = attend.slice(i, i + LOT);
      const statut = await clone(r, "/pont/questions/effacer", { client, refs: lot.map((x) => x.ref) }).then((x) => x.statut, () => 0);
      if (statut !== 204) {
        console.error("pont, effacement chez le clone à refaire :", statut);
        break;
      }
      for (const x of lot) {
        const q = await this.stock.get(QUESTION + x.ref);
        if (q) await this.stock.put(QUESTION + x.ref, { ...q, fini: true });
        await this.stock.delete(ATTENTE + x.ref);
        // Un dépôt parti il y a peu, dont la réponse s'est perdue, peut arriver après cet effacement : redemandé.
        if (Date.now() - (x.depot ?? 0) < DEPOT_EN_ROUTE_MS && q && !q.depose) continue;
        await this.stock.delete(EFFACER + x.ref);
        faits++;
      }
    }
    return faits;
  }

  /** Les réponses validées, remises au noyau, puis leur accusé de réception (le tableau du contrat). */
  async relever(r, client) {
    const { statut, corps } = await clone(r, `/pont/reponses?client=${encodeURIComponent(client)}`).catch(() => ({ statut: 0, corps: null }));
    if (statut !== 200 || !Array.isArray(corps?.reponses)) {
      console.error("pont, relevé :", statut);
      return 0;
    }
    const accuser = [];
    for (const x of corps.reponses.slice(0, LOT)) {
      if (!REF.test(String(x?.ref ?? ""))) continue;
      // Son visiteur vient d'être effacé : sa réponse ne part pas, son effacement chez le clone suit.
      if (await this.stock.get(EFFACER + x.ref)) continue;
      // Un état final sans réponse (écartée, expirée, fermée, indisponible) : rien à remettre.
      if (x.etat !== "repondue" || (await this.remettre(x.ref, x.reponse))) accuser.push(x.ref);
    }
    if (!accuser.length) return 0;
    const accuse = await clone(r, "/pont/reponses/acquitter", { client, refs: accuser }).then((x) => x.statut, () => 0);
    // Un accusé perdu : la réponse reviendra au prochain relevé, et le noyau dira « deja ». Rien ne part deux fois.
    if (accuse !== 204) {
      console.error("pont, accusé de réception à refaire :", accuse);
      return 0;
    }
    for (const ref of accuser) {
      await this.finir(ref);
      await this.stock.delete(ATTENTE + ref);
    }
    return accuser.length;
  }

  /** Une réponse, remise au noyau. Vrai : elle est arrivée à sa fin, l'accusé peut partir. */
  async remettre(ref, reponse) {
    const attente = await this.stock.get(ATTENTE + ref);
    if (attente && attente.jusqua > Date.now()) return false;
    let statut = 0;
    let corps = null;
    try {
      ({ statut, corps } = await this.noyau("/interne/pont/reponse", { ref, reponse: String(reponse ?? "") }));
    } catch (e) {
      console.error("pont, réponse à rapporter de nouveau :", classe(e));
    }
    if (statut === 200 && FINIES.has(corps?.etat)) return true;
    // Deux envois que WhatsApp n'a pas confirmés : le visiteur l'a peut-être reçue. Un troisième pourrait être une copie de plus.
    if (statut === 200 && corps?.etat === "incertaine") {
      await this.objet.noterAlerte("pont", "une réponse validée par un gestionnaire est peut-être arrivée : deux envois sans confirmation, elle ne repart plus");
      return true;
    }
    // Trop vieille (cinq jours d'envois en échec), ou sa question n'existe plus sous ce `ref` : validée, elle ne partira plus.
    if (statut === 200 && corps?.etat === "inconnue") {
      // Son visiteur, effacé pendant cet appel : rien n'est perdu.
      if (await this.stock.get(EFFACER + ref)) return true;
      await this.objet.noterAlerte("pont", "une réponse validée par un gestionnaire est abandonnée : sa question a plus de cinq jours, ou n'existe plus");
      return true;
    }
    // Elle ne partira jamais : l'accusé part, et quelqu'un doit le savoir. Un 404 sans le message du noyau n'en est pas un :
    // une image d'avant le pont, qui n'a pas la route, ne fait pas perdre une réponse validée.
    if (statut === 400 || (statut === 404 && typeof corps?.erreur === "string")) {
      await this.objet.noterAlerte("pont", `une réponse validée par un gestionnaire n'a pas pu être remise (${statut})`);
      return true;
    }
    // L'envoi a échoué (503), ou le noyau n'a pas répondu : plus tard, de plus en plus tard.
    const n = (attente?.n ?? 0) + 1;
    // Peut-être arrivée : son seul autre essai attend une heure, qu'une courte panne de WhatsApp ne prenne pas les deux.
    const delai = corps?.incertain === true ? 60 * MINUTE - 30_000 : attenteMs(n);
    const quand = attente?.quand ?? Date.now();
    const tard = quand < Date.now() - RETARD_MS;
    // Dit une fois : le noyau muet jusqu'au bout ne dirait jamais « inconnue ». Elle peut encore partir.
    if (tard && !attente?.dite) await this.objet.noterAlerte("pont", "une réponse validée par un gestionnaire n'a pas pu être remise depuis trois jours");
    await this.stock.put(ATTENTE + ref, { n, jusqua: Date.now() + delai, quand, ...(tard ? { dite: true } : {}) });
    return false;
  }

  /** Les questions nouvelles, déposées chez les seuls gestionnaires liés ; les questions réglées ailleurs, fermées. */
  async deposer(r, client) {
    const rien = { deposees: 0, fermees: 0 };
    // Endormi, et déjà lu depuis sa dernière conversation : aucune question n'a pu naître, le conteneur dort.
    const actif = (await this.stock.get("activite_le")) ?? 0;
    const attend = ((await this.stock.get(RELIRE)) ?? Infinity) <= Date.now();
    if (!this.objet.ctx.container?.running && !attend && actif <= ((await this.stock.get(LU)) ?? 0)) return rien;
    const debut = Date.now();
    let lu;
    try {
      lu = await this.noyau("/interne/pont/questions");
    } catch (e) {
      console.error("pont, lecture des questions :", classe(e));
      await this.panne();
      return rien;
    }
    // Une image d'avant le pont n'a pas la route : rien à déposer, ce n'est pas une panne.
    if (lu.statut === 404) {
      await this.stock.put(LU, debut);
      await this.stock.delete(RELIRE);
      return rien;
    }
    if (lu.statut !== 200) {
      await this.panne();
      return rien;
    }
    const nouvelles = [];
    let relire = Infinity;
    for (const q of Array.isArray(lu.corps?.ouvertes) ? lu.corps.ouvertes : []) {
      if (!REF.test(String(q?.ref ?? "")) || typeof q.gestionnaire !== "string" || typeof q.personne !== "string" || !q.personne) continue;
      const deja = await this.stock.get(QUESTION + q.ref);
      if (deja?.depose || deja?.fini) continue;
      if ((deja?.apres ?? 0) > debut) relire = Math.min(relire, deja.apres);
      else nouvelles.push(q);
    }
    let bien = true;
    let deposees = 0;
    if (nouvelles.length) {
      const lies = await this.lies(r, client, nouvelles);
      if (!lies) bien = false;
      else {
        // Un clone injoignable n'a pas dit s'il est lié : redemandé dans une demi-heure.
        if (lies.muets) relire = Math.min(relire, debut + 30 * MINUTE);
        for (const q of nouvelles) {
          if (!lies.has(q.gestionnaire)) continue;
          const issue = await this.deposerUne(r, client, q, debut);
          if (issue === "deposee") deposees++;
          if (issue === "plafond") relire = Math.min(relire, debut + 60 * MINUTE);
          if (issue === "panne") {
            bien = false; // le clone ne répond plus : les suivantes attendent le prochain passage
            break;
          }
        }
      }
    }
    const fermees = await this.fermer(r, client, Array.isArray(lu.corps?.closes) ? lu.corps.closes : []);
    if (bien && fermees !== null) {
      await this.stock.put(LU, debut);
      await this.stock.delete(PANNE);
      if (relire < Infinity) await this.stock.put(RELIRE, relire);
      else await this.stock.delete(RELIRE);
    } else await this.panne();
    return { deposees, fermees: fermees ?? 0 };
  }

  /** Les gestionnaires de ces questions qui ont allumé leur lien, ou null si le clone ne le dit pas : alors rien ne part. */
  async lies(r, client, questions) {
    const adresses = [...new Set(questions.map((q) => q.gestionnaire))];
    const lies = new Set();
    for (let i = 0; i < adresses.length; i += LOT) {
      const { statut, corps } = await clone(r, "/pont/liens", { client, gestionnaires: adresses.slice(i, i + LOT) }).catch(() => ({ statut: 0, corps: null }));
      if (statut !== 200 || !Array.isArray(corps?.lies)) {
        console.error("pont, liens :", statut);
        return null;
      }
      for (const x of corps.lies) lies.add(x);
      if (corps.muets > 0) lies.muets = true;
    }
    return lies;
  }

  /** Une question, déposée une fois. Son visiteur, sous son empreinte, est noté avant l'envoi : effacé, il la retrouve. */
  async deposerUne(r, client, q, lu) {
    const cle = QUESTION + q.ref;
    const note = { e: await empreinte(await this.objet.registre().cle(), q.personne), quand: Date.now() };
    await this.stock.put(cle, note);
    // Effacé depuis la lecture des questions : elle ne part pas. Relu après la note : un effacement qui vient ensuite la voit.
    if ((await this.objet.registre().effacesApres([q.personne], lu)).length) {
      await this.stock.put(cle, { ...note, fini: true });
      return "effacee";
    }
    // Champ par champ : jamais `personne`, ni un champ que le noyau ajouterait un jour.
    const depot = { client, gestionnaire: q.gestionnaire, ref: q.ref, question: q.question, nom: q.nom ?? "", sujet: q.sujet ?? "", langue: q.langue ?? "" };
    const statut = await clone(r, "/pont/questions", depot).then((x) => x.statut, () => 0);
    if (statut === 200 || statut === 202) {
      await this.stock.put(cle, { ...note, depose: true });
      return "deposee";
    }
    // 404, le lien vient de s'éteindre : la note reste, un dépôt d'avant a pu arriver sans que sa réponse revienne.
    if (statut === 404) return "refusee";
    if (statut === 400) await this.stock.put(cle, { ...note, fini: true }); // refusée pour de bon (un secret dans le texte)
    else if (statut === 429) {
      await this.stock.put(cle, { ...note, apres: lu + 60 * MINUTE }); // le plafond du jour
      return "plafond";
    } else {
      console.error("pont, dépôt à refaire :", statut);
      return "panne";
    }
    return "refusee";
  }

  /** Les questions réglées ailleurs, fermées chez le clone une fois : celles que la porte y a déposées. Null : à refaire. */
  async fermer(r, client, refs) {
    let n = 0;
    for (const ref of refs) {
      if (!REF.test(String(ref ?? ""))) continue;
      const q = await this.stock.get(QUESTION + ref);
      if (!q || q.fini) continue;
      const statut = await clone(r, "/pont/questions/fermer", { client, ref }).then((x) => x.statut, () => 0);
      if (statut !== 204) {
        console.error("pont, fermeture à refaire :", statut);
        return null;
      }
      await this.finir(ref);
      n++;
    }
    return n;
  }

  /** Une question arrivée à sa fin : gardée dix jours, pour qu'elle ne se dépose pas une seconde fois. */
  async finir(ref) {
    const q = await this.stock.get(QUESTION + ref);
    if (q) await this.stock.put(QUESTION + ref, { ...q, fini: true });
  }

  /** Ce qui date de plus de dix jours s'oublie : le clone n'en a plus rien. */
  async menage() {
    for (const prefix of [QUESTION, ATTENTE, EFFACER])
      for (const [k, v] of await this.stock.list({ prefix })) if (!((v?.quand ?? 0) > Date.now() - GARDE_MS)) await this.stock.delete(k);
  }

  async enPanne() {
    return ((await this.stock.get(PANNE))?.jusqua ?? 0) > Date.now();
  }

  /** Le noyau ou le clone ne répond pas : la lecture des questions s'espace, pour ne pas réveiller le conteneur sans fin. */
  async panne() {
    const n = ((await this.stock.get(PANNE))?.n ?? 0) + 1;
    await this.stock.put(PANNE, { n, jusqua: Date.now() + attenteMs(n) });
  }

  /** Une route interne du noyau, le conteneur éveillé s'il dort ; il n'est pas rendormi sous elle (agent.js, enVol). */
  async noyau(chemin, corps) {
    const o = this.objet;
    return o.pendantUnAppel(async () => {
      await o.pret();
      const rep = await o.ctx.container.getTcpPort(o.constructor.port).fetch(`http://container${chemin}`, {
        method: corps === undefined ? "GET" : "POST",
        headers: { "x-megga-interne": await o.jeton(), "content-type": "application/json" },
        ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
        signal: AbortSignal.timeout(NOYAU_MS),
      });
      const lu = await rep.json().catch(() => null);
      await o.veiller().catch(() => {});
      return { statut: rep.status, corps: lu };
    });
  }
}
