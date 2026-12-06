import "server-only";
import type { Base } from "@/lib/donnees/base";
import { filtrerClients, peut, type Acces } from "./acces";
import { atelier, ouRefus, RefusChamps } from "./atelier";
import { lireGestes } from "./journal";
import { quandRelatif, surQuoi, type Noms } from "./journal-vue";
import { listerMembres } from "./membres";
import { listerRoles } from "./roles";
import { adresses } from "./sections";
import { TA } from "./textes";

// La recherche de la console (⌘K ; toile Console MEGGA, K-Recherche) : les entreprises par un bout de leur nom ou de leur
// agent, les membres de l'équipe, les gestes du Journal, chacun borné aux droits du membre (le rôle Lecture ne voit ni
// Membres ni Journal) et à son périmètre ; au plus 5 par groupe. Les clones ne s'y cherchent pas par morceaux : seulement par
// une valeur entière, dans le navigateur, par la route qui les note au journal (api/admin/clones/chercher). Les Réglages sont
// une liste fixe, dans le navigateur aussi.

/** Au plus, par groupe (toile). */
export const PAR_GROUPE = 5;

export type Resultat = { nom: string; sous: string; lien: string; ini?: string; icone?: "journal" };
export type Groupes = { entreprises: Resultat[]; membres: Resultat[]; journal: Resultat[] };

/** Sans accents ni capitales : « Mélèzes » se trouve par « melezes » (toile). */
export const sansAccents = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("fr");

/** Les initiales d'un nom (toile, K-Recherche) : la première lettre du premier et du dernier mot de plus de deux lettres. */
export function initiales(nom: string): string {
  const m = nom.split(/\s+/).filter((x) => x.length > 2);
  return ((m[0] || nom).charAt(0) + (m.length > 1 ? m[m.length - 1].charAt(0) : "")).toUpperCase();
}

const majusculeOte = (t: string) => t.charAt(0).toLocaleLowerCase("fr") + t.slice(1);

export async function chercher(db: Base, a: Acces, q: string, maintenant = new Date()): Promise<Groupes> {
  const vide: Groupes = { entreprises: [], membres: [], journal: [] };
  const texte = q.trim().slice(0, 100);
  if (!texte) return vide;
  const qa = sansAccents(texte);
  const a_ = (t: string | null | undefined) => !!t && sansAccents(t).includes(qa);

  const voitClients = peut(a, "clients.voir");
  const voitMembres = peut(a, "equipe.gerer");
  const voitJournal = peut(a, "journal.voir");
  const [lus, membres, roles] = await Promise.all([
    voitClients ? ouRefus(atelier.clients()) : Promise.resolve(null),
    voitMembres || voitJournal ? listerMembres(db) : Promise.resolve([]),
    voitMembres || voitJournal ? listerRoles(db) : Promise.resolve([]),
  ]);
  const clients = !lus || lus instanceof RefusChamps ? [] : filtrerClients(a, lus.clients);
  const nomsRoles = new Map(roles.map((r) => [r.id, r.nom]));

  const entreprises = clients
    .filter((c) => a_(c.entreprise ?? c.id) || a_(c.nom_agent))
    .slice(0, PAR_GROUPE)
    .map((c) => ({ ini: initiales(c.entreprise || c.id), nom: c.entreprise || c.id, sous: c.nom_agent ?? "", lien: adresses.entreprise(c.id) }));

  const equipe = voitMembres
    ? membres
        .filter((m) => a_(m.nom) || a_(m.courriel))
        .slice(0, PAR_GROUPE)
        .map((m) => {
          const nom = m.nom || m.courriel;
          return { ini: nom.charAt(0).toUpperCase(), nom, sous: nomsRoles.get(m.role) ?? m.role, lien: adresses.membre(m.utilisateur) };
        })
    : [];

  let journal: Resultat[] = [];
  if (voitJournal) {
    const texteJ = texte.toLocaleLowerCase("fr");
    const recherche = {
      texte: texteJ,
      actions: Object.entries(TA.actionsJournal).filter(([, v]) => a_(v)).map(([k]) => k),
      clients: clients.filter((c) => a_(c.entreprise)).map((c) => c.id),
    };
    const { lignes } = await lireGestes(db, a, { recherche, combien: PAR_GROUPE });
    const noms: Noms = {
      clients: new Map(clients.map((c) => [c.id, c.entreprise || c.id])),
      roles: nomsRoles,
      membres: new Map(membres.map((m) => [m.utilisateur, m.nom || m.courriel])),
      comptes: new Map(),
    };
    journal = lignes.map((l) => {
      const sur = surQuoi(l, noms);
      const quand = majusculeOte(quandRelatif(l.quand, maintenant));
      return { icone: "journal" as const, nom: TA.actionsJournal[l.action] ?? l.action, sous: sur ? `${sur}, ${quand}` : quand, lien: adresses.geste(l.id) };
    });
  }
  return { entreprises, membres: equipe, journal };
}
