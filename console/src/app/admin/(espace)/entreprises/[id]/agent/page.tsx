import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone, IconeEntreprises } from "@/components/admin/icones";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { reglagesAgent, type GroupeReglages } from "@/lib/admin/entreprises";
import { gardePage } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// L'onglet Agent d'une entreprise (toile, Entreprises.dc.html), en lecture : les réglages de la version en service, groupés
// comme la toile (Réglages, Conduite, Photos et rappels, Modèles, Mémoire, Voix, Gestion du site). Les modèles n'y sont
// jamais nommés. Les changer passe par une version à préparer (onglet Versions).

const ICONES: Record<GroupeReglages["cle"], React.ReactNode> = {
  reglages: <Icone nom="reglages" className="size-[18px]" />,
  conduite: <IconeEntreprises nom="boussole" className="size-[18px]" />,
  photos: <Icone nom="calendrier" className="size-[18px]" />,
  modeles: <IconeEntreprises nom="puce" className="size-[18px]" />,
  memoire: <IconeEntreprises nom="cerveau" className="size-[18px]" />,
  voix: <IconeEntreprises nom="voix" className="size-[18px]" />,
  gestion: <IconeEntreprises nom="monde" className="size-[18px]" />,
};

export default async function PageAgent({ params }: PageProps<"/admin/entreprises/[id]/agent">) {
  const { id } = await params;
  await gardePage("clients.voir", id);
  const c = await ouRefus(atelier.client(id));
  if (c instanceof RefusChamps) {
    if (c.statut === 404) notFound();
    return <Bandeau>{c.message}</Bandeau>;
  }
  if (!c.config) return <Bandeau etat="faint">{TA.jamaisEnService}</Bandeau>;
  return (
    <div className="ken-gr">
      {reglagesAgent(c.config).map((g) => (
        <section key={g.cle} className="ken-panneau">
          <div className="ken-ph">
            <h3 className="ken-et">
              {ICONES[g.cle]}
              {g.titre}
            </h3>
          </div>
          <dl className="ken-kv">
            {g.lignes.map((l) => (
              <div key={l.cle} className="contents">
                <dt>{l.cle}</dt>
                <dd>{l.valeur}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export const instant = false;
