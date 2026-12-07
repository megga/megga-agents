import { peutCreerClient } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { drapeau } from "@/lib/admin/drapeaux";
import { gardePage } from "@/lib/admin/garde";
import { paysTries } from "@/lib/admin/pays";
import { TA } from "@/lib/admin/textes";
import type { Creation } from "./nouvelle";
import { NouvelleEntreprise, PrechargeNouvelle } from "./nouvelle-a-la-demande";

// La place du dossier quand aucune entreprise n'est choisie (la liste est dans layout.tsx) : rien, ou la fenêtre « Nouvelle
// entreprise » (?nouveau=1) pour qui peut créer.

/** Ce que la fenêtre propose. Les modèles ou les zones illisibles : seule la configuration collée est offerte, et l'on dit pourquoi. */
async function creation(): Promise<Creation> {
  const [g, c] = await Promise.all([ouRefus(atelier.gabarits()), ouRefus(atelier.catalogue())]);
  const pays = paysTries().map((p) => ({ ...p, drap: drapeau(p.code) }));
  if (g instanceof RefusChamps || c instanceof RefusChamps) return { gabarits: [], zones: [], pays, avertissement: TA.modelesIllisibles };
  return { gabarits: g.gabarits.map((x) => ({ id: x.id, titre: x.titre })), zones: c.zones, pays, avertissement: null };
}

// PrechargeNouvelle avant la garde, pour le préchargement de la barre ; NouvelleGardee revérifie le membre à la requête.
export default function PageEntreprises({ searchParams }: PageProps<"/admin/entreprises">) {
  return (
    <>
      <PrechargeNouvelle />
      <NouvelleGardee searchParams={searchParams} />
    </>
  );
}

async function NouvelleGardee({ searchParams }: Pick<PageProps<"/admin/entreprises">, "searchParams">) {
  const a = await gardePage("clients.voir");
  const nouveau = (await searchParams).nouveau === "1" && peutCreerClient(a);
  return nouveau ? <NouvelleEntreprise creation={await creation()} /> : null;
}

export const instant = false;
