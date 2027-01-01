// L'export d'une entreprise (plan 26.E, E4) : ses tables, page par page, depuis un rang. Les textes et les identifiants y sont en clair ;
// une empreinte, une colonne chiffrée, une valeur détectée ou une trace d'effacement n'y sont jamais.
//
// Un export qui commence se compte et se signale à l'entreprise, dans la transaction de la lecture : qui tient la clé ne le fait pas en
// silence. Chaque page rend son rang et une suite tirée au hasard. Seul continue un export l'appel qui présente ensemble ceux de la dernière
// page rendue de sa table, sous la même version de la clé ; tout autre appel en commence un, et la dernière page le finit.

import { sha256, tirerSecret } from "../porte/routage";
import { epoqueDe, type Rang } from "./arrivee";
import type { Contexte } from "./envoi";
import { noter } from "./journal";
import { Depasse, type Ligne, type Magasin } from "./magasin";
import { compter } from "./plafonds";
import { signalCompte } from "./signaux";

/** Une page : ses lignes, et le JSON qu'elles pèsent, au plus. Une ligne seule part toujours. */
export const PAGE_LIGNES = 200;
export const PAGE_OCTETS = 512 * 1024;
/** Passé ce temps depuis son départ, la suite d'un export compte comme un départ. */
export const DEPART_MS = 24 * 3_600_000;
/** Par table, l'export en cours : son départ, la version de la clé, et de sa dernière page rendue, le rang et l'empreinte de la suite. */
const EXPORTS = "exports";
interface EnCours {
  le: number;
  cle: number;
  rang: number | null;
  suite: string | null;
}
const enCours = (m: Magasin): Partial<Record<TableExport, EnCours>> => JSON.parse(m.reglage(EXPORTS) ?? "{}") as Partial<Record<TableExport, EnCours>>;
/** Sans export, la table n'en a plus en cours. */
const suivre = (m: Magasin, table: TableExport, e?: EnCours): void => m.poser(EXPORTS, JSON.stringify({ ...enCours(m), [table]: e }));

interface Chiffre {
  colonne: string;
  nom: string;
  /** À quoi le texte est lié : ce qu'il faut redire pour le déchiffrer. */
  lien: (l: Ligne) => string;
  /** Un JSON que nous avons écrit, rendu comme tel. */
  json?: true;
}
interface Table {
  requete: string;
  chiffres?: Chiffre[];
  /** Lue pour déchiffrer, jamais rendue. */
  tues?: string[];
}
const dePersonne = (l: Ligne) => `personnes:${l.canal}:${l.identifiant_e}`;
const TABLES = {
  personnes: {
    requete: "SELECT id, canal, identifiant_e, identifiant_c, nom_c, role, langue, cree_le, vu_le FROM personnes WHERE id > ? ORDER BY id LIMIT ?",
    chiffres: [{ colonne: "identifiant_c", nom: "identifiant", lien: (l) => `${dePersonne(l)}:identifiant` }, { colonne: "nom_c", nom: "nom", lien: (l) => `${dePersonne(l)}:nom` }],
    tues: ["identifiant_e"],
  },
  conversations: { requete: "SELECT id, personne, compte, etat, main_raison, main_par, main_le, ouverte_le, entrant_le, dernier_le, close_le FROM conversations WHERE id > ? ORDER BY id LIMIT ?" },
  messages: {
    requete: "SELECT id, conversation, sens, auteur, auteur_ref, regle, genre, texte_c, etat, motif, marque, tour, le, canal_le FROM messages WHERE id > ? ORDER BY id LIMIT ?",
    chiffres: [{ colonne: "texte_c", nom: "texte", lien: (l) => `messages:${l.id}:texte` }],
  },
  passages: { requete: "SELECT id, conversation, de, vers, raison, par, le FROM passages WHERE id > ? ORDER BY id LIMIT ?" },
  tours: { requete: "SELECT id, conversation, personne, ouvert_le, clos_le, issue FROM tours WHERE id > ? ORDER BY id LIMIT ?" },
  appels_gestes: { requete: "SELECT id, tour, geste, le, duree_ms, issue FROM appels_gestes WHERE id > ? ORDER BY id LIMIT ?" },
  signaux: {
    requete: "SELECT id, genre, personne, conversation, message, donnees_c, etat, essais, alerte_le, cree_le, clos_le FROM signaux WHERE id > ? ORDER BY id LIMIT ?",
    chiffres: [{ colonne: "donnees_c", nom: "donnees", lien: (l) => `signaux:${l.id}:donnees`, json: true }],
  },
  envois_programmes: {
    requete: "SELECT id, cle, personne, compte, modele, langue, variables_c, quand, jusqu_a, etat, motif, message, recu_le, clos_le FROM envois_programmes WHERE id > ? ORDER BY id LIMIT ?",
    chiffres: [{ colonne: "variables_c", nom: "variables", lien: (l) => `envois_programmes:${l.cle}:variables` }],
  },
  // Un « stop » survit à l'effacement de sa personne : il n'en désigne alors plus aucune.
  stops: { requete: "SELECT s.id, s.canal, p.id AS personne, s.source, s.le, s.leve_le, s.leve_par FROM stops s LEFT JOIN personnes p ON p.canal = s.canal AND p.identifiant_e = s.identifiant_e WHERE s.id > ? ORDER BY s.id LIMIT ?" },
} satisfies Record<string, Table>;
export type TableExport = keyof typeof TABLES;
export const TABLES_EXPORT = Object.keys(TABLES) as TableExport[];
export const estTable = (v: unknown): v is TableExport => typeof v === "string" && Object.hasOwn(TABLES, v);

/** Une ligne en clair, et le nombre de ses valeurs qui ne se déchiffrent pas : elles sont rendues vides, sans arrêter l'export. */
async function enClair(m: Magasin, { chiffres = [], tues = [] }: Table, l: Ligne): Promise<{ ligne: Record<string, unknown>; abimees: number }> {
  let abimees = 0;
  const lus = await Promise.all(
    chiffres.map(async ({ colonne, nom, lien, json }): Promise<[string, [string, unknown]]> => {
      const c = l[colonne];
      if (c === null) return [colonne, [nom, null]];
      try {
        const clair = await m.d(String(c), lien(l));
        return [colonne, [nom, json ? JSON.parse(clair) : clair]];
      } catch {
        abimees++;
        return [colonne, [nom, null]];
      }
    }),
  );
  const noms = new Map(lus);
  return { ligne: Object.fromEntries(Object.entries(l).flatMap(([k, v]) => (tues.includes(k) ? [] : [noms.get(k) ?? [k, v]]))), abimees };
}

export interface Page {
  table: TableExport;
  lignes: Record<string, unknown>[];
  /** À présenter pour la page suivante. */
  rang: Rang;
  /** À présenter avec le rang ; nulle à la fin. Seule son empreinte est gardée. */
  suite: string | null;
  /** Cette table est finie. */
  fin: boolean;
}

/** `appel` : l'identifiant de l'appel signé, et la version de la clé qui l'a signé, pour que l'entreprise retrouve qui a demandé. */
export async function exporter(x: Contexte, e: { table: TableExport; rang: Rang | null; suite: string | null; appel: string; cle: number }): Promise<Page> {
  const { m, horloge } = x;
  const epoque = epoqueDe(m);
  const depuis = e.rang?.epoque === epoque ? e.rang.numero : 0;
  const table: Table = TABLES[e.table];
  const presentee = e.suite === null ? null : await sha256(e.suite);
  const part = () => {
    const c = enCours(m)[e.table];
    return !depuis || !presentee || c?.rang !== depuis || c.suite !== presentee || c.cle !== e.cle || horloge() - c.le > DEPART_MS;
  };
  const depart = signalCompte(x, "export_commence", { appel: e.appel, cle: e.cle, table: e.table });
  let commence = false;
  const lues = await m.ecrire(
    async () => ((commence = part()) ? [await depart.preparer()] : []),
    ([signal]) => {
      if (part() !== commence) throw new Depasse();
      if (commence) {
        const maintenant = horloge();
        depart.poser(signal, maintenant);
        compter(m, maintenant, "export", "");
        suivre(m, e.table, { le: maintenant, cle: e.cle, rang: null, suite: null });
      }
      return m.sql(table.requete, depuis, PAGE_LIGNES + 1);
    },
  );
  const claires = await Promise.all(lues.slice(0, PAGE_LIGNES).map((l) => enClair(m, table, l)));
  const lignes: Record<string, unknown>[] = [];
  // Les crochets, puis chaque ligne et sa virgule.
  let octets = 2;
  for (const { ligne } of claires) {
    octets += new TextEncoder().encode(JSON.stringify(ligne)).length + 1;
    if (lignes.length && octets > PAGE_OCTETS) break;
    lignes.push(ligne);
  }
  const abimees = claires.slice(0, lignes.length).reduce((n, c) => n + c.abimees, 0);
  if (abimees) await noter(x, "export-illisible", { table: e.table, valeurs: abimees });
  const numero = (lignes.at(-1)?.id as number | undefined) ?? depuis;
  const fin = lignes.length === lues.length;
  const suite = fin ? null : tirerSecret();
  const empreinte = suite && (await sha256(suite));
  // Coupée entre-temps, la page ne sera pas rendue (appels.ts) : la suite reste où elle était.
  const c = m.coupee() ? undefined : enCours(m)[e.table];
  if (c) suivre(m, e.table, fin ? undefined : { ...c, rang: numero, suite: empreinte });
  return { table: e.table, lignes, rang: { epoque, numero }, suite, fin };
}
