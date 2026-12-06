import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { DetailVersion, Historique } from "@/components/admin/versions";
import { peut, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps, type ClientAtelier, type Version } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { estObjet } from "@/lib/admin/champs";
import { horsCloudflare, zoneClient } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";
import { TP } from "@/lib/admin/textes-parrainage";
import { numeroVersion } from "@/lib/admin/versions";
import { Essai } from "./essai";
import { Preparer } from "./preparer";
import { GestesVersion } from "./versions";

// L'onglet Versions d'un client (clients.voir) : l'historique (brouillon ou publiée, en service, préparée par MEGGA ou par le
// client : l'atelier ne garde que ce rôle, le membre se lit au journal) ; ?v= ouvre une version : ce qui change par rapport à
// celle en service, sa configuration lisible ; avec versions.preparer, l'essayer (un brouillon) et préparer un brouillon ;
// avec clients.piloter, la mettre en service, y revenir ou forcer. Un client jamais mis en service a ses brouillons.

type Client = ClientAtelier & { config: Record<string, unknown> | null };

/** Les rôles réglés d'une configuration, à proposer à l'essai ; sans rôles, tout le monde parle au même agent. */
function rolesDe(config: Record<string, unknown>): string[] {
  const roles = config.roles;
  return estObjet(roles) ? ["gestionnaire", "partenaire", "visiteur"].filter((r) => roles[r] != null) : [];
}

/** Une version ouverte (components/admin/versions.tsx) et ses gestes : piloter (clients.piloter), essayer un brouillon. */
function Ouverte({ a, c, v, ordre }: { a: Acces; c: Client; v: Version; ordre: boolean | null }) {
  const enService = c.version_en_service;
  const gestes = (
    <>
      {peut(a, "clients.piloter") && (
        <GestesVersion key={`gestes-${v.version}`} id={c.id} version={{ numero: v.version, etat: v.etat, essais: v.essais }} enService={enService}
          ecart={c.ecart === true} ordre={ordre} />
      )}
      {peut(a, "versions.preparer") && v.etat === "brouillon" && <Essai key={`essai-${v.version}`} id={c.id} numero={v.version} roles={rolesDe(v.config ?? {})} />}
    </>
  );
  return <DetailVersion v={v} enService={enService} configEnService={c.config} gestes={gestes} />;
}

export default async function PageVersions({ params, searchParams }: PageProps<"/admin/entreprises/[id]/versions">) {
  const { id } = await params;
  const a = await gardePage("clients.voir", id);
  const { v, parrainage } = await searchParams;
  const choisie = numeroVersion(Array.isArray(v) ? v[0] : v);
  const preparer = peut(a, "versions.preparer");
  const [c, h, catalogue] = await Promise.all([ouRefus(atelier.client(id)), ouRefus(atelier.versions(id)), ouRefus(atelier.catalogue())]);
  if (c instanceof RefusChamps) {
    if (c.statut === 404) notFound();
    return <Bandeau>{c.message}</Bandeau>;
  }
  if (h instanceof RefusChamps) return <Bandeau>{h.message}</Bandeau>;
  const [derniere, vue, gabarits] = await Promise.all([
    c.derniere_version != null ? ouRefus(atelier.version(id, c.derniere_version)) : null,
    choisie !== null ? ouRefus(atelier.version(id, choisie)) : null,
    preparer && !a.externe ? ouRefus(atelier.gabarits()) : null,
  ]);
  const lue = derniere instanceof RefusChamps ? null : derniere;
  const cat = catalogue instanceof RefusChamps ? null : catalogue;
  // Hors Cloudflare (la zone de la version en service, sinon de la dernière) : un ordre part à l'installation. Zone ou catalogue
  // inconnus : null, la confirmation dit alors les deux cas.
  const zone = zoneClient(c.config, lue?.config);
  const ordre = zone !== null && cat ? horsCloudflare(zone, cat.zones_porte) : null;
  // La base d'un brouillon : pour un externe, la version en service (sinon la dernière) ; pour un interne, la dernière.
  const base = a.externe && c.version_en_service != null && c.config
    ? { numero: c.version_en_service, config: c.config, enService: true }
    : lue?.config ? { numero: lue.version, config: lue.config, enService: lue.version === c.version_en_service } : null;
  return (
    <>
      {/* Juste après la création (clients.tsx) : ce qu'est devenu le code de parrainage donné. */}
      {parrainage === "rattache" && <Bandeau etat="faint">{TP.parrainageRattache}</Bandeau>}
      {parrainage === "ignore" && <Bandeau etat="warn">{TP.parrainageIgnore}</Bandeau>}
      {vue instanceof RefusChamps ? <Bandeau>{vue.message}</Bandeau> : vue && <Ouverte a={a} c={c} v={vue} ordre={ordre} />}
      <h2 className="m-0 text-[18px] font-extrabold">{TA.versions}</h2>
      <Historique versions={h.versions} enService={c.version_en_service} choisie={choisie}
        lien={(n) => `/admin/entreprises/${encodeURIComponent(id)}/versions?v=${n}`} />
      {preparer && (
        <Preparer
          id={id}
          externe={a.externe}
          gabarits={gabarits && !(gabarits instanceof RefusChamps) ? gabarits.gabarits.map((g) => ({ id: g.id, titre: g.titre, description: g.description })) : []}
          champsSimples={cat?.champs_client ?? null}
          base={base}
        />
      )}
    </>
  );
}

export const instant = false;
