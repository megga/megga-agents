import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone, IconeEntreprises } from "@/components/admin/icones";
import { peut } from "@/lib/admin/acces";
import { ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { atelierEntreprises } from "@/lib/admin/atelier-entreprises";
import { gardePage } from "@/lib/admin/garde";
import { TE } from "@/lib/admin/textes-entreprises";
import { Depliable } from "../../depliable";
import { GestesApplication } from "./lien";

// L'onglet Applications d'une entreprise (toile, Entreprises.dc.html) : les applications que MEGGA lui propose, connectées ou
// à connecter (atelier, GET /clients/{id}/outils) ; avec acces.gerer, le lien de connexion à lui envoyer. Aucune source de
// logos côté console : le nom tient leur place. Le service des connecteurs n'est jamais nommé.
export default async function PageApplications({ params }: PageProps<"/admin/entreprises/[id]/applications">) {
  const { id } = await params;
  const a = await gardePage("clients.voir", id);
  const r = await ouRefus(atelierEntreprises.applications(id));
  if (r instanceof RefusChamps && r.statut === 404) notFound();
  const gerer = peut(a, "acces.gerer");
  return (
    <div className="ken-gr">
      <section className="ken-panneau ken-large">
        <div className="ken-ph">
          <h3 className="ken-et">
            <Icone nom="vue" className="size-[18px]" />
            {TE.applications}
          </h3>
          {!(r instanceof RefusChamps) && <span>{r.length.toLocaleString("fr-CH")}</span>}
        </div>
        {r instanceof RefusChamps ? (
          <Bandeau>{r.message}</Bandeau>
        ) : r.length ? (
          <Depliable classe="flex flex-col">
            {r.map((x) => (
              <div key={x.id} className="ken-l">
                <span className="ken-l-txt">
                  <b>{x.titre}</b>
                  {x.description && <span>{x.description}</span>}
                </span>
                <span className="ken-etat" data-etat={x.connectee ? "forme" : "souci"} data-plein="">
                  {x.connectee ? <IconeEntreprises nom="cercleOk" className="size-[13px]" /> : <Icone nom="alerte" className="size-[13px]" />}
                  <span>{x.connectee ? TE.connectee : TE.aConnecter}</span>
                </span>
                {gerer && <GestesApplication id={id} outil={x.id} titre={x.titre} />}
              </div>
            ))}
          </Depliable>
        ) : (
          <p className="ken-vide">{TE.aucuneApplication}</p>
        )}
      </section>
    </div>
  );
}

export const instant = false;
