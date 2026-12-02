import Link from "next/link";
import { notFound } from "next/navigation";
import { PastillesEtat } from "@/components/admin/pastille";
import { initiale } from "@/components/console/avatar";
import { ongletsClient, peut } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps, type ClientAtelier } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { nomPays } from "@/lib/admin/pays";
import { TA } from "@/lib/admin/textes";
import { etatClient, horsCloudflare, zoneClient } from "@/lib/admin/suivi";
import { RetourListe } from "../cadre";
import { BasculerMain } from "./main";
import { OngletsClient } from "./onglets";

/** La configuration de la dernière version, quand aucune n'est en service (pour sa zone) ; sinon rien à lire. */
async function derniereConfig(id: string, c: (ClientAtelier & { config: Record<string, unknown> | null }) | null) {
  if (!c || c.config || c.derniere_version == null) return null;
  const v = await ouRefus(atelier.version(id, c.derniere_version));
  return v instanceof RefusChamps ? null : (v.config ?? null);
}

// Le dossier d'un client (modèle Dossiers, toile Console MEGGA) : son en-tête (l'initiale, l'entreprise, l'agent, l'identifiant,
// le pays, l'état ; reprendre ou rendre la main), ses onglets en pilules, la page de l'onglet qui défile dans le dossier. Le
// pays se change dans l'onglet Accès (lot D5). Hors périmètre ou inconnu de l'atelier : 404. L'atelier injoignable : l'en-tête
// se contente de l'identifiant, la page dit pourquoi.
export default async function DossierClient({ children, params }: LayoutProps<"/admin/clients/[id]">) {
  const { id } = await params;
  const a = await gardePage("clients.voir", id);
  // Le catalogue se lit pendant que le client, puis sa dernière version s'il le faut, arrivent.
  const lecture = ouRefus(atelier.catalogue());
  const c = await ouRefus(atelier.client(id));
  if (c instanceof RefusChamps && c.statut === 404) notFound();
  const lu = c instanceof RefusChamps ? null : c;
  const [derniere, catalogue] = await Promise.all([derniereConfig(id, lu), lecture]);
  // Hors Cloudflare : la zone de la version en service, sinon de la dernière, que la porte ne sert pas.
  const zone = zoneClient(lu?.config, derniere);
  const estHorsCloudflare = horsCloudflare(zone, catalogue instanceof RefusChamps ? null : catalogue.zones_porte);
  const nom = lu?.entreprise || id;
  return (
    <article aria-label={nom} className="kd-entre flex min-h-0 w-full flex-1 flex-col gap-4 rounded-3xl bg-carte px-7 pt-6 text-ink @max-[700px]:gap-3 @max-[700px]:px-4 @max-[700px]:pt-3">
      <RetourListe />
      <header className="flex flex-wrap items-center gap-4 @max-[700px]:gap-3">
        <span aria-hidden className="grid size-[60px] flex-none place-items-center rounded-full bg-ink text-[22px] font-[600] text-bg @max-[700px]:size-12 @max-[700px]:text-[18px]">
          {initiale(nom)}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="m-0 truncate text-[22px] leading-[28px] font-[500] tracking-[-0.5px] @max-[700px]:text-[19px] @max-[700px]:leading-[25px]">{nom}</h1>
          <p className="m-0 flex flex-wrap items-center gap-x-3 text-[14px] leading-[20px] text-muted-ink">
            {lu?.nom_agent && <span className="text-ink">{lu.nom_agent}</span>}
            <span>{id}</span>
            {lu?.pays && <span>{nomPays(lu.pays)}</span>}
          </p>
        </div>
        {lu && ((!estHorsCloudflare && peut(a, "versions.preparer")) || peut(a, "clients.piloter")) && (
          <div className="flex flex-wrap items-center gap-2 @max-[700px]:w-full">
            {!estHorsCloudflare && peut(a, "versions.preparer") && (
              <Link href={`/accueil/${encodeURIComponent(id)}`} className="flex h-9 flex-none items-center rounded-full bg-champ px-3.5 text-[13px] font-[500] text-ink hover:bg-side">
                {TA.accueilLien}
              </Link>
            )}
            {/* Qui tient l'agent (toile : en tête du dossier, lot D5) : reprendre la main, ou la rendre au client. */}
            {peut(a, "clients.piloter") && <BasculerMain id={id} gere={lu.gere_par_megga} />}
          </div>
        )}
      </header>
      {lu && <PastillesEtat etat={etatClient(lu)} />}
      <div className="flex flex-none [&>nav]:bg-bg">
        <OngletsClient onglets={ongletsClient(a, id, estHorsCloudflare)} />
      </div>
      <div className="-mx-7 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-7 pb-7 [scrollbar-width:thin] *:flex-none @max-[700px]:-mx-4 @max-[700px]:px-4">{children}</div>
    </article>
  );
}

export const instant = false;
