"use client";

import Link from "next/link";
import { useSearchParams, useSelectedLayoutSegment } from "next/navigation";
import { use, useState } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone } from "@/components/admin/icones";
import { actifSi, EnRoute, FournirBarre, useActif } from "@/components/admin/lien-en-route";
import { MarqueDossierOuvert, MarquePagePleine } from "@/components/admin/rail-dossiers";
import { initiale } from "@/components/console/avatar";
import { TA } from "@/lib/admin/textes";

// La liste des clients et la place du dossier. Large (1000 de cadre et plus) : les deux côte à côte. Plus étroit : l'un ou
// l'autre ; la liste tant qu'aucun client n'est choisi, le dossier dès qu'il l'est (avec son retour). La recherche se fait ici,
// dans le navigateur, sur une liste déjà bornée au périmètre. La liste arrive en promesse (layout.tsx) : lue en même temps que
// le dossier, et non avant lui ; le cadre attend les deux ensemble, sans attente propre qui retarderait la liste (Suspense).
// Le client cliqué prend l'allure du choisi tout de suite (EnRoute, data-actif) ; aria-current reste au dossier affiché ; rien
// n'est préchargé.

export type LigneListe = { id: string; nom: string; agent: string | null; etat: string; classe: string; rang: number };
/** La liste lue dans l'atelier (layout.tsx) ; erreur : l'atelier n'a pas répondu ; porteMuette : la porte non plus. */
export type ListeClientsLue = { lignes: LigneListe[]; erreur: string | null; porteMuette: boolean };

export function CadreClients({ liste, peutCreer, children }: { liste: Promise<ListeClientsLue>; peutCreer: boolean; children: React.ReactNode }) {
  const { lignes, erreur, porteMuette } = use(liste);
  const segment = useSelectedLayoutSegment();
  const nouveau = useSearchParams().get("nouveau") === "1";
  const choisi = segment ? decodeURIComponent(segment) : null;
  const ouvert = choisi !== null || (nouveau && peutCreer);
  const [recherche, setRecherche] = useState("");
  const [montre, signaler] = useActif<string>(choisi);
  const q = recherche.trim().toLocaleLowerCase("fr");
  const vues = q ? lignes.filter((l) => [l.nom, l.agent, l.id, l.etat].some((v) => v?.toLocaleLowerCase("fr").includes(q))) : lignes;
  const Titre = choisi ? "h2" : "h1";
  return (
    <div className="flex h-full min-h-0 w-full">
      <section aria-label={TA.clients} className={"flex min-h-0 w-[344px] flex-none flex-col gap-3 px-3 pt-[22px] pb-3 @max-[1000px]:w-full " + (ouvert ? "@max-[1000px]:hidden" : "")}>
        <div className="flex min-h-10 items-center gap-2 pr-1 pl-2.5 @max-[700px]:pr-[52px]">
          <Titre className="m-0 min-w-0 flex-1 truncate text-[28px] leading-[35px] font-[500] tracking-[-0.84px] text-ink @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{TA.clients}</Titre>
          <span className="text-[14px] text-faint tabular-nums">{lignes.length}</span>
          {peutCreer && (
            <Link href="/admin/clients?nouveau=1" aria-label={TA.nouveauClient} title={TA.nouveauClient} className="grid size-10 flex-none place-items-center rounded-full text-muted-ink hover:bg-champ hover:text-ink">
              <Icone nom="plus" />
            </Link>
          )}
        </div>
        <label className="mx-1 flex h-[42px] flex-none items-center gap-2 rounded-full bg-carte px-3.5 text-faint">
          <Icone nom="chercher" className="size-[18px]" />
          <input
            type="search"
            aria-label={TA.rechercherClient}
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            className="h-full min-w-0 flex-1 border-0 bg-transparent text-[14px] text-ink outline-none"
          />
        </label>
        {erreur && <Bandeau>{erreur}</Bandeau>}
        {porteMuette && <Bandeau etat="warn">{TA.porteMuette}</Bandeau>}
        <FournirBarre value={signaler}>
          <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin]">
            {vues.map((l, i) => (
              <Link
                key={l.id}
                href={`/admin/clients/${encodeURIComponent(l.id)}`}
                prefetch={false}
                aria-label={l.nom}
                aria-describedby={`kd-etat-${i}`}
                aria-current={l.id === choisi ? "page" : undefined}
                data-actif={actifSi(l.id === montre)}
                className="flex flex-none items-center gap-3.5 rounded-[14px] px-3 py-[11px] text-left transition-colors hover:bg-carte data-actif:bg-champ @max-[1000px]:aria-[current=page]:data-actif:bg-transparent"
              >
                <EnRoute cle={l.id} />
                <span aria-hidden className="grid size-10 flex-none place-items-center rounded-full bg-ink text-[15px] font-[600] text-bg">{initiale(l.nom)}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate text-[15px] leading-[22px] font-[500] text-ink">{l.nom}</b>
                  <span id={`kd-etat-${i}`} className={"truncate text-[13px] leading-[18px] " + l.classe}>{l.etat}</span>
                </span>
              </Link>
            ))}
            {!erreur && vues.length === 0 && <p className="m-0 px-3 py-2 text-[14px] text-faint">{lignes.length ? TA.aucunClientTrouve : TA.videClients}</p>}
          </div>
        </FournirBarre>
      </section>
      <div className={"flex min-h-0 min-w-0 flex-1 py-3 pr-3 @max-[1000px]:px-2 @max-[700px]:py-1.5 " + (ouvert ? "" : "@max-[1000px]:hidden")}>
        {ouvert && <MarqueDossierOuvert />}
        {children}
      </div>
      <MarquePagePleine />
    </div>
  );
}

/** Le retour à la liste, quand le cadre est trop étroit pour les montrer côte à côte. */
export function RetourListe() {
  return (
    <Link href="/admin/clients" className="-mb-1.5 -ml-2 hidden h-[38px] flex-none items-center gap-0.5 self-start rounded-full pr-3 pl-0.5 text-[15px] font-[500] text-ink hover:bg-champ @max-[1000px]:flex">
      <Icone nom="gauche" />
      {TA.retourClients}
    </Link>
  );
}
