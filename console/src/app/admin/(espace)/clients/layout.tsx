import { filtrerClients, peutCreerClient, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { agregerReleves, completer, type Sante } from "@/lib/admin/releves";
import { etatClient } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";
import { CadreClients, type LigneListe, type ListeClientsLue } from "./cadre";

// Les clients en Dossiers (toile Console MEGGA, 27.11.2026) : la liste à gauche, le dossier du client choisi à droite. La liste
// vient de l'atelier, bornée au périmètre côté serveur ; l'état de chacun, du relevé chiffré du jour (une seule lecture pour
// tous, aucun conteneur réveillé), complété comme dans la Vue d'ensemble pour les clients hors relevé (une installation
// révoquée ou silencieuse, un client absent de l'annuaire). Les soucis passent en tête, sans titre de section : la couleur du
// mot suffit. La liste se lit en même temps que le dossier, non avant lui (cadre.tsx).

/**
 * L'état d'un client dans la liste, avec les mots du dossier et de la vue d'ensemble : le pire d'abord ; en bonne santé, le
 * prénom de son agent. Un conteneur arrêté passe avant tout, même hors relevé (installation, client absent de l'annuaire).
 * rang : l'ordre de la liste.
 */
function etatListe(sante: Sante | null, arrete: boolean, c: { nom_agent: string | null; version_en_service: number | null; gere_par_megga: boolean; ecart?: boolean | null }): Omit<LigneListe, "id" | "nom" | "agent"> {
  if (arrete) return { etat: TA.conteneurArrete, classe: "text-rouge", rang: 0 };
  if (sante === "panne") return { etat: TA.santes.panne, classe: "text-rouge", rang: 0 };
  if (sante === "silencieux") return { etat: TA.santes.silencieux, classe: "text-faint", rang: 1 };
  if (sante === "soucis") return { etat: TA.santes.soucis, classe: "text-warn", rang: 2 };
  // l'écart se lit aussi dans l'atelier, quand le relevé manque
  if (sante === "ecart" || (sante === null && c.ecart === true)) return { etat: TA.santes.ecart, classe: "text-bleu-texte", rang: 3 };
  if (c.version_en_service == null) return { etat: TA.jamaisEnService, classe: "text-faint", rang: 4 };
  if (c.gere_par_megga) return { etat: TA.tenuParMegga, classe: "text-muted-ink", rang: 5 };
  return { etat: c.nom_agent ?? "", classe: "text-muted-ink", rang: 6 };
}

/** La liste, lue dans l'atelier et bornée au périmètre du membre. */
async function lireListe(a: Acces): Promise<ListeClientsLue> {
  const [r, releves] = await Promise.all([ouRefus(atelier.clients()), ouRefus(atelier.releves(1))]);
  const sante = new Map<string, Sante>();
  if (!(releves instanceof RefusChamps)) {
    const v = agregerReleves(releves, a);
    for (const l of (r instanceof RefusChamps ? v : completer(v, releves, r.clients, a)).lignes) sante.set(l.client, l.sante);
  }
  const lignes: LigneListe[] =
    r instanceof RefusChamps
      ? []
      : filtrerClients(a, r.clients)
          .map((c) => ({ id: c.id, nom: c.entreprise || c.id, agent: c.nom_agent, ...etatListe(sante.get(c.id) ?? null, etatClient(c).conteneur === "arrete", c) }))
          .sort((x, y) => x.rang - y.rang || x.nom.localeCompare(y.nom, "fr"));
  return { lignes, erreur: r instanceof RefusChamps ? r.message : null, porteMuette: !(r instanceof RefusChamps) && !r.porte };
}

export default async function ListeEtDossier({ children }: LayoutProps<"/admin/clients">) {
  const a = await gardePage("clients.voir");
  return (
    <CadreClients liste={lireListe(a)} peutCreer={peutCreerClient(a)}>
      {children}
    </CadreClients>
  );
}

export const instant = false;
