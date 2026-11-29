import { Tete } from "@/components/console/tete";
import { peutCreerClient } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { RetourListe } from "./cadre";
import { NouveauClient, type Creation } from "./clients";

// La place du dossier quand aucun client n'est choisi (la liste est dans clients/layout.tsx) : la tête de la console, calme,
// ou « Nouveau client » (?nouveau=1) pour qui peut créer : d'après un modèle par métier, ou d'une configuration entière.

/**
 * Ce que le formulaire du nouveau client propose. Les modèles ou les zones illisibles : seule la configuration collée est
 * offerte, avec un avertissement qui dit pourquoi.
 */
async function creation(): Promise<Creation> {
  const [g, c] = await Promise.all([ouRefus(atelier.gabarits()), ouRefus(atelier.catalogue())]);
  if (g instanceof RefusChamps || c instanceof RefusChamps) return { gabarits: [], zones: [], avertissement: TA.modelesIllisibles };
  return { gabarits: g.gabarits.map((x) => ({ id: x.id, titre: x.titre })), zones: c.zones, avertissement: null };
}

export default async function PageClients({ searchParams }: PageProps<"/admin/clients">) {
  const a = await gardePage("clients.voir");
  const nouveau = (await searchParams).nouveau === "1" && peutCreerClient(a);
  return (
    <article className="kd-entre flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-3xl bg-carte px-7 py-6 text-ink @max-[700px]:px-4 @max-[700px]:py-4">
      {nouveau ? (
        <>
          <RetourListe />
          <NouveauClient creation={await creation()} />
        </>
      ) : (
        <div className="m-auto">
          <Tete couleur={0} yeux={0} className="flotte w-[120px]" />
        </div>
      )}
    </article>
  );
}

export const instant = false;
