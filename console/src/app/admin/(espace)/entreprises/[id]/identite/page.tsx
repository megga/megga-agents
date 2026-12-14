import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { peut } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { atelierEntreprises } from "@/lib/admin/atelier-entreprises";
import { drapeau } from "@/lib/admin/drapeaux";
import { gardePage } from "@/lib/admin/garde";
import { valeursDe } from "@/lib/admin/identite";
import { paysTries } from "@/lib/admin/pays";
import { vueAtelier } from "@/lib/parrainage";
import { FormulaireIdentite } from "./formulaire";

// L'onglet Identité d'une entreprise (toile, Entreprises.dc.html, kid) : son logo, puis ce que Nouvelle entreprise a demandé,
// modifiable. La fiche (numéros, responsable, adresse, devise), le logo et le pays s'enregistrent tout de suite (clients.creer) ;
// l'entreprise, le prénom, la zone, la langue, le fuseau et le WhatsApp préparent une nouvelle version (versions.preparer),
// d'après la dernière. L'identifiant ne change pas (l'atelier le refuse) ; le code de parrainage se saisit tant que l'atelier
// le permet (avant tout paiement, sans parrain).
export default async function PageIdentite({ params }: PageProps<"/admin/entreprises/[id]/identite">) {
  const { id } = await params;
  const a = await gardePage("clients.voir", id);
  const [c, catalogue, parrainage] = await Promise.all([
    ouRefus(atelier.client(id)),
    ouRefus(atelier.catalogue()),
    ouRefus(atelierEntreprises.parrainage(id)),
  ]);
  if (c instanceof RefusChamps) {
    if (c.statut === 404) notFound();
    return <Bandeau>{c.message}</Bandeau>;
  }
  // La base des champs de l'agent : la dernière version (celle d'où partira la prochaine), sinon celle en service.
  const derniere = c.derniere_version != null && c.derniere_version !== c.version_en_service ? await ouRefus(atelier.version(id, c.derniere_version)) : null;
  const config = derniere && !(derniere instanceof RefusChamps) && derniere.config ? derniere.config : c.config;
  const base = c.derniere_version ?? c.version_en_service ?? null;
  const zones = catalogue instanceof RefusChamps ? [] : catalogue.zones;
  const pays = paysTries().map((p) => ({ ...p, drap: drapeau(p.code) }));
  const vue = parrainage instanceof RefusChamps ? null : vueAtelier(parrainage);
  const creer = peut(a, "clients.creer");
  // Un externe ne reçoit pas les coordonnées du responsable : il ne peut rien en faire ici (relecture de sécurité, PR 383).
  const ficheVue = a.externe && c.fiche ? { ...c.fiche, responsable_nom: null, responsable_email: null, responsable_telephone: null } : (c.fiche ?? null);
  return (
    <FormulaireIdentite
      id={id}
      valeurs={valeursDe(id, config ?? null, ficheVue, c.pays, c.devise)}
      deviseReglee={!!c.fiche?.devise}
      logo={c.logo ? { version: c.logo.version } : null}
      base={base}
      pays={pays}
      zones={zones}
      droits={{ fiche: creer, agent: base != null && peut(a, "versions.preparer"), parrain: peut(a, "tarifs.regler") && vue?.peut_saisir === true, devise: peut(a, "tarifs.regler") }}
    />
  );
}

export const instant = false;
