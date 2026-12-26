import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icone } from "@/components/admin/icones";
import { Avatar } from "@/components/console/avatar";
import { BoutonSortir } from "@/components/console/sortir";
import { espacesDuClient, ficheDuRendu } from "@/lib/accueil";
import { ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardeMembrePage } from "@/lib/admin/garde";
import { cheminEspace } from "@/lib/espace";
import { T } from "@/lib/textes";

// Un client de plusieurs entreprises choisit celle dont il ouvre l'espace (arriveeDuClient, lib/admin/garde.ts, l'y mène). La
// liste vient de son seul périmètre, et chaque espace revérifie sa règle à l'ouverture (gardeEspace). Pour tout autre compte,
// l'équipe de MEGGA comprise, la page n'existe pas.

/** Le nom d'une entreprise ; son identifiant si l'atelier ne répond pas ; null si elle n'existe plus. */
async function entreprise(id: string): Promise<{ id: string; nom: string } | null> {
  const c = await ouRefus(ficheDuRendu(id));
  if (c instanceof RefusChamps) return c.statut === 404 ? null : { id, nom: id };
  return { id, nom: c.entreprise || id };
}

export default async function ChoixEntreprise() {
  const siens = espacesDuClient(await gardeMembrePage("clients.voir"));
  if (!siens.length) notFound();
  if (siens.length === 1) redirect(cheminEspace(siens[0]));
  const entreprises = (await Promise.all(siens.map(entreprise))).filter((e) => e !== null).sort((x, y) => x.nom.localeCompare(y.nom, "fr"));
  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4 py-10">
      <div className="trait w-full max-w-[400px] rounded-[28px] bg-bg px-4 pt-7 pb-4 shadow-doux">
        <h1 className="mx-3 mt-0 mb-4 text-[24px] font-extrabold tracking-[-0.02em]">{T.choisirEntreprise}</h1>
        {!entreprises.length && (
          <div className="flex flex-col gap-4 px-3 pb-3">
            <p className="m-0 text-[14px] text-muted-ink">{T.aucuneEntreprise}</p>
            <BoutonSortir />
          </div>
        )}
        <ul className="m-0 flex list-none flex-col p-0">
          {entreprises.map((e) => (
            <li key={e.id}>
              <Link href={cheminEspace(e.id)} className="flex min-h-14 items-center gap-3 rounded-[14px] px-3 py-2 text-ink no-underline hover:bg-hover">
                <Avatar nom={e.nom} taille={36} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{e.nom}</span>
                <Icone nom="droite" className="size-4 flex-none text-muted-ink" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}

// Propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
