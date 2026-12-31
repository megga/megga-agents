// L'essai de charge (docs/clone-agent/08, C1 : « 10 000 puis 100 000 instances simulées, endormies et réveillées »).
// Hors de la CI : `CHARGE_N=10000 npm run charge`. Il fait naître N titulaires par la route de la console, endort
// toutes les instances, réveille chacune par sa session (lecture déchiffrée du portrait), puis fait travailler un
// échantillon en même temps. Il compte les erreurs, mesure les durées et vérifie qu'aucune instance ne répond pour
// une autre. Le moteur local ne mesure pas Cloudflare : il prouve que le code tient le nombre, sans fuite ni mélange.

import { env, evictAllDurableObjects, SELF } from "cloudflare:test";
import { expect, it } from "vitest";

// Les nombres viennent de l'environnement de `npm run charge`, passés par vitest.config.ts.
const reglage = env as unknown as Record<string, string>;
const N = Number(reglage.CHARGE_N);
const PARALLELE = Number(reglage.CHARGE_PARALLELE);
const ECHANTILLON = Math.min(N, Number(reglage.CHARGE_ECHANTILLON));
const JETON = "jeton-de-la-console-des-essais-32-caracteres-au-moins";

type Mesure = { nom: string; durees: number[]; erreurs: Record<string, number>; total: number };

const interne = (chemin: string, c: unknown) =>
  SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${JETON}` },
    body: JSON.stringify(c),
  });

const appel = (chemin: string, jeton: string, c?: unknown) =>
  SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: c === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${jeton}`, ...(c === undefined ? {} : { "content-type": "application/json" }) },
    body: c === undefined ? undefined : JSON.stringify(c),
  });

/**
 * Les instances éveillées à la fois, au plus : au-delà, toutes sont endormies. En ligne, Cloudflare endort lui-même une
 * instance inactive ; le moteur local, lui, garde chacune ouverte (trois fichiers SQLite) jusqu'à la limite de fichiers
 * d'un processus (61 440 sous macOS), atteinte vers 20 000 instances.
 */
const EVEILLEES = 5000;

/** Lancer `faire(i)` pour i de 0 à n-1, `PARALLELE` à la fois, par tranches de `EVEILLEES` ; chaque durée et chaque erreur sont notées. */
async function vague<T>(nom: string, n: number, faire: (i: number) => Promise<T>): Promise<{ m: Mesure; r: (T | undefined)[] }> {
  const m: Mesure = { nom, durees: [], erreurs: {}, total: 0 };
  const r: (T | undefined)[] = new Array(n);
  const debut = Date.now();
  for (let tranche = 0; tranche < n; tranche += EVEILLEES) {
    if (tranche) await evictAllDurableObjects();
    await tranchee(m, r, tranche, Math.min(n, tranche + EVEILLEES), faire);
  }
  m.total = Date.now() - debut;
  return { m, r };
}

async function tranchee<T>(m: Mesure, r: (T | undefined)[], de: number, a: number, faire: (i: number) => Promise<T>): Promise<void> {
  let suivant = de;
  const ouvrier = async () => {
    for (let i = suivant++; i < a; i = suivant++) {
      const t = performance.now();
      try {
        r[i] = await faire(i);
      } catch (e) {
        const cle = e instanceof Error ? e.message.slice(0, 80) : String(e);
        m.erreurs[cle] = (m.erreurs[cle] ?? 0) + 1;
      }
      m.durees.push(performance.now() - t);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLELE, a - de) }, ouvrier));
}

function rapport(m: Mesure): string {
  const d = [...m.durees].sort((a, b) => a - b);
  const q = (p: number) => Math.round(d[Math.min(d.length - 1, Math.floor(p * d.length))] ?? 0);
  const erreurs = Object.values(m.erreurs).reduce((a, b) => a + b, 0);
  const debit = Math.round((d.length / Math.max(1, m.total)) * 1000);
  return `${m.nom} : ${d.length} en ${(m.total / 1000).toFixed(1)} s (${debit} par seconde), médiane ${q(0.5)} ms, 95 % ${q(0.95)} ms, 99 % ${q(0.99)} ms, max ${q(1)} ms, erreurs ${erreurs}${erreurs ? ` ${JSON.stringify(m.erreurs)}` : ""}`;
}

async function ok(r: Response): Promise<Record<string, unknown>> {
  if (!r.ok) throw new Error(`statut ${r.status}`);
  return (await r.json()) as Record<string, unknown>;
}

it(`${N} titulaires : nés, endormis, réveillés, sans erreur ni mélange`, async () => {
  const lignes: string[] = [];

  const debut = Date.now();

  // 1. Naissance : l'annuaire, l'instance et sa clé, puis une session.
  const naissance = await vague("naissance", N, async (i) => {
    const n = await ok(
      await interne("/interne/titulaires", { courriel: `charge-${i}@exemple.fr`, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } }),
    );
    if (typeof n.titulaire !== "string" || n.zone !== "europe") throw new Error("naissance incomplète");
    const s = await ok(await interne("/interne/session", { titulaire: n.titulaire }));
    return { titulaire: n.titulaire, jeton: String(s.jeton) };
  });
  lignes.push(rapport(naissance.m));
  console.log(lignes.at(-1));
  const titulaires = naissance.r.filter((x): x is { titulaire: string; jeton: string } => !!x);
  expect(titulaires).toHaveLength(N);
  expect(new Set(titulaires.map((t) => t.titulaire)).size).toBe(N);
  expect(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM titulaires").first("n")).toBe(N);

  // 2. Toutes endormies : plus rien en mémoire, chaque instance devra se relire.
  await evictAllDurableObjects();

  // 3. Réveil : chacune par sa session, son portrait déchiffré avec sa clé ; elle répond pour elle seule.
  const reveil = await vague("réveil", N, async (i) => {
    const t = titulaires[i];
    const moi = await ok(await appel("/moi", t.jeton));
    if (moi.titulaire !== t.titulaire) throw new Error("une instance a répondu pour une autre");
    await ok(await appel("/portrait", t.jeton));
  });
  lignes.push(rapport(reveil.m));

  // 4. Un échantillon travaille en même temps : une demande chacun, par la passerelle et le faux fournisseur.
  await evictAllDurableObjects();
  const pas = Math.max(1, Math.floor(N / ECHANTILLON));
  const travail = await vague("demande", ECHANTILLON, async (i) => {
    const t = titulaires[i * pas];
    // Une session de la console vit 15 minutes : elle la renouvelle en présentant la précédente, comme la console.
    if (Date.now() - debut > 10 * 60_000) t.jeton = String((await ok(await interne("/interne/session", { titulaire: t.titulaire, session: t.jeton }))).jeton);
    await ok(await appel("/messages", t.jeton, { texte: "Je préfère les réunions le matin." }));
  });
  lignes.push(rapport(travail.m));

  // 5. Une seconde nuit, puis un réveil de l'échantillon : la conversation de chacun est la sienne.
  await evictAllDurableObjects();
  const relecture = await vague("relecture", ECHANTILLON, async (i) => {
    const t = titulaires[i * pas];
    // Le mot d'accueil du clone, que l'instance ajoute à la conversation, mis à part.
    const tous = (await ok(await appel("/conversation", t.jeton))) as unknown as { texte: string }[];
    const echanges = Array.isArray(tous) ? tous.filter((x) => !x.texte.startsWith("Bonjour ")) : [];
    if (echanges.length !== 2 || echanges[0].texte !== "Je préfère les réunions le matin.")
      throw new Error("conversation inattendue");
  });
  lignes.push(rapport(relecture.m));

  console.log(`\nCharge, ${N} titulaires, ${PARALLELE} à la fois :\n${lignes.join("\n")}\n`);
  for (const m of [naissance.m, reveil.m, travail.m, relecture.m]) expect(m.erreurs, m.nom).toEqual({});
});
