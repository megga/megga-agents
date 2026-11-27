import Link from "next/link";
import { Pastille } from "./pastille";
import { Tableau } from "./tableau";
import type { Alerte, Jours } from "@/lib/admin/atelier";
import { estEnCours, texteGenre } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";

// Le tableau des alertes, partagé par l'onglet Alertes d'un client et l'écran Alertes de l'espace du client (lot E4.1) : quoi
// (dit en clair, en cours ou résolue), quand, le client (avecClient), le détail (technique : à MEGGA seulement). Déjà triées
// par l'appelant. Côté serveur seulement (il lit suivi.ts). L'écran de tous les clients est retiré au lot D5 (Réglages, Alertes).

/** En cours : un souci qui dure ; résolue : une panne de conteneur, avec son heure ; un fait passé n'a pas d'état. */
function EtatAlerte({ alerte }: { alerte: Alerte }) {
  if (estEnCours(alerte)) return <Pastille etat="accent" texte={TA.enCours} />;
  if (alerte.resolue) return <Pastille etat="ok" texte={TA.resolueLe(TA.moment(alerte.resolue))} />;
  return null;
}

export function TableauAlertes({ alertes, jours, avecClient = false, avecDetail = true, libelle = texteGenre }: {
  alertes: (Alerte & { client: string; nom?: string })[];
  jours: Jours;
  /** La colonne du client (son nom montré, sinon son identifiant) : sur l'écran de tous seulement. */
  avecClient?: boolean;
  /** La colonne du détail, technique (l'annuaire, les jetons, les codes de Meta) : pas dans l'espace du client. */
  avecDetail?: boolean;
  /** Le genre dit en clair : les mots de l'admin, ceux du client dans son espace. */
  libelle?: (genre: string) => string;
}) {
  const colonnes = [TA.quoi, TA.quand, ...(avecClient ? [TA.client] : []), ...(avecDetail ? [TA.detail] : [])];
  return (
    <Tableau
      colonnes={colonnes}
      vide={TA.videAlertes}
      replier={colonnes.map((_, i) => i).slice(1)}
      lignes={alertes.map((a) => [
        <span key="quoi" className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <b className="font-bold">{libelle(a.genre)}</b>
          <EtatAlerte alerte={a} />
        </span>,
        <span key="quand" className="whitespace-nowrap">{TA.moment(a.quand)}</span>,
        ...(avecClient
          ? [
              <Link key="client" href={`/admin/clients/${encodeURIComponent(a.client)}/alertes?jours=${jours}`} className="font-semibold text-ink hover:underline">
                {a.nom ?? a.client}
              </Link>,
            ]
          : []),
        ...(avecDetail ? [<span key="detail" className="text-[13px] break-words text-muted-ink">{a.detail}</span>] : []),
      ])}
    />
  );
}
