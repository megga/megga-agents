import Link from "next/link";
import { notFound } from "next/navigation";
import { Icone } from "@/components/admin/icones";
import { ongletsClient, peut } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps, type ClientAtelier } from "@/lib/admin/atelier";
import { drapeau } from "@/lib/admin/drapeaux";
import { enPlus, lignesAlertes } from "@/lib/admin/causes";
import { carteDe, initiales } from "@/lib/admin/entreprises";
import { gardePage } from "@/lib/admin/garde";
import { paysTries } from "@/lib/admin/pays";
import { etatClient, horsCloudflare, zoneClient } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";
import { BadgeCause, BadgeEtat } from "../cadre";
import { FermerAuClavier } from "./fermer";
import { BasculerMain } from "./main";
import { OngletsClient } from "./onglets";
import { PuceLue } from "./pays";

/** La configuration de la dernière version, quand aucune n'est en service (pour sa zone) ; sinon rien à lire. */
async function derniereConfig(id: string, c: (ClientAtelier & { config: Record<string, unknown> | null }) | null) {
  if (!c || c.config || c.derniere_version == null) return null;
  const v = await ouRefus(atelier.version(id, c.derniere_version));
  return v instanceof RefusChamps ? null : (v.config ?? null);
}

// Le dossier d'une entreprise (toile, Entreprises.dc.html) : une grande fenêtre au-dessus de la liste (plein écran au
// téléphone, avec son retour). L'en-tête : le logo (sinon les initiales), le nom, le pays en puce (il se change dans Identité),
// « Tenu par MEGGA », l'état quand il y a un souci (un lien vers sa cause quand il en a une, causes.ts) ; reprendre ou rendre la main (clients.piloter). Puis les onglets en pilules et la
// page de l'onglet, qui défile dans le dossier. Hors périmètre ou inconnue de l'atelier : 404. L'atelier injoignable :
// l'en-tête se contente de l'identifiant, la page dit pourquoi.
export default async function DossierEntreprise({ children, params }: LayoutProps<"/admin/entreprises/[id]">) {
  const { id } = await params;
  const a = await gardePage("clients.voir", id);
  // Le catalogue et le relevé du jour (le même que la liste, gardé 20 s) se lisent pendant que le client arrive.
  const lectures = Promise.all([ouRefus(atelier.catalogue()), ouRefus(atelier.releves(1))]);
  const c = await ouRefus(atelier.client(id));
  if (c instanceof RefusChamps && c.statut === 404) notFound();
  const lu = c instanceof RefusChamps ? null : c;
  const [derniere, [catalogue, releves]] = await Promise.all([derniereConfig(id, lu), lectures]);
  // Hors Cloudflare : la zone de la version en service, sinon de la dernière, que la porte ne sert pas.
  const zone = zoneClient(lu?.config, derniere);
  const estHorsCloudflare = horsCloudflare(zone, catalogue instanceof RefusChamps ? null : catalogue.zones_porte);
  const nom = lu?.entreprise || id;
  const r = releves instanceof RefusChamps ? null : (releves.clients.find((x) => x.id === id) ?? null);
  const carte = lu ? carteDe(lu, r, new Date(), etatClient(lu).conteneur === "arrete") : null;
  const liste = paysTries().map((p) => ({ ...p, drap: drapeau(p.code) }));
  const pays = lu?.pays ? (liste.find((p) => p.code === lu.pays) ?? null) : null;
  // Un souci qui a une cause (un envoi refusé par Meta) : le badge mène au Suivi ; « +N », les autres alertes des 30 jours.
  const alertes = carte?.cause && lu?.version_en_service != null ? await ouRefus(atelier.alertes(id, 30)) : null;
  const lignes = alertes && !(alertes instanceof RefusChamps) ? lignesAlertes(alertes.alertes) : null;
  const aCause = carte?.etat === "souci" && carte.cause === true && (lignes === null || lignes.some((l) => l.cause));
  return (
    <section className="ken-detail" aria-label={nom}>
      <FermerAuClavier />
      <Link href="/admin/entreprises" scroll={false} className="ken-retour">
        <Icone nom="gauche" />
        {TA.entreprises}
      </Link>
      <header className="ken-dtete">
        {lu?.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- le logo de l'atelier, servi par la console, 64 px
          <img className="ken-ava ken-logo" src={`/api/admin/clients/${encodeURIComponent(id)}/logo/image?v=${encodeURIComponent(lu.logo.version)}`} alt="" />
        ) : (
          <span className="ken-ava" aria-hidden>
            {initiales(nom)}
          </span>
        )}
        <div className="ken-dtxt">
          <h2>{nom}</h2>
          {lu && (
            <div className="ken-puces">
              <PuceLue pays={pays} />
              {lu.gere_par_megga && (
                <span className="ken-puce" data-sans="">
                  {TA.tenuParMegga}
                </span>
              )}
              {carte && aCause ? (
                <BadgeCause id={id} carte={carte} plein enPlus={lignes ? enPlus(lignes) : 0} />
              ) : (
                carte && (carte.etat === "panne" || carte.etat === "souci" || carte.etat === "silence") && <BadgeEtat carte={carte} plein />
              )}
            </div>
          )}
        </div>
        {lu && peut(a, "clients.piloter") && (
          <div className="ken-actions">
            <BasculerMain id={id} gere={lu.gere_par_megga} entreprise={nom} agent={lu.nom_agent || nom} />
          </div>
        )}
        {/* Toile : la croix ferme le dossier (cachée au téléphone, où le retour en tient lieu). Le « … » de la toile (Relancer,
            Couper) attend ses routes : la console n'a aucun geste pour relancer ou couper le conteneur d'une entreprise. */}
        <Link href="/admin/entreprises" scroll={false} className="ko-rond ken-fermer" aria-label={TA.fermerDossier}>
          <Icone nom="fermer" className="size-[16px]" />
        </Link>
      </header>
      <div className="ken-onglets">
        <OngletsClient onglets={ongletsClient(a, id, estHorsCloudflare)} />
      </div>
      <div className="ken-dcorps">{children}</div>
    </section>
  );
}

export const instant = false;
