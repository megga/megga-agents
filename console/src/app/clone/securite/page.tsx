import Link from "next/link";
import { redirect } from "next/navigation";
import { CarteClone } from "@/components/clone/carte";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { DoubleAuthentification } from "@/components/admin/double-authentification";
import { cadre, titreBloc } from "@/components/admin/formulaire";
import { ClesAcces } from "@/components/compte/cles-acces";
import { clesDe, facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { courrielDe, etapeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { PremiereFois } from "./premiere-fois";

// La sécurité d'un clone : ses clés d'accès (la connexion préférée) et sa double authentification. Juste après l'inscription,
// sans l'une ni l'autre, la carte les propose, la clé d'abord ; facultatives, on peut passer (décision de Julien du
// 22.11.2026). Dès qu'il en a une, l'écran les gère toutes les deux. Un engagement au plancher demande l'une ou l'autre
// (décision de Thomas du 26.11.2026). Le courriel du compte se change d'ici aussi (docs/clone-agent/24), avec ou sans facteur,
// et l'activité du compte et ses appareils connectés s'y lisent.
export default async function PageSecuriteClone() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const db = await pret();
  const facteurs = await facteursDe(db, e.utilisateur);
  const courriel = await courrielDe(db, e.utilisateur);
  const changer = (
    <Link href="/clone/securite/adresse" className="text-center text-[13.5px] font-bold text-ink hover:underline">
      {TC.adresseChanger}
    </Link>
  );
  const activite = (
    <Link href="/clone/securite/activite" className="text-center text-[13.5px] font-bold text-ink hover:underline">
      {TC.activiteTitre}
    </Link>
  );
  if (!facteurs.cle && !facteurs.code)
    return (
      <CarteClone titre={TC.securite}>
        <PremiereFois />
        <div className="mt-4 flex flex-col items-center gap-1 text-center">
          <p className="m-0 text-[13.5px] text-muted-ink">{courriel}</p>
          {changer}
          {activite}
        </div>
      </CarteClone>
    );
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.securite} />
      <CorpsEcran>
        <ClesAcces cles={await clesDe(db, e.utilisateur)} facteurs={facteurs} />
        <DoubleAuthentification active={facteurs.code} facteurs={facteurs} />
        <section className={cadre} data-testid="adresse">
          <h2 className={titreBloc}>{TC.adresseActuelle}</h2>
          <p className="m-0 text-[14.5px] text-ink">{courriel}</p>
          <div className="flex">{changer}</div>
        </section>
        <section className={cadre} data-testid="lien-activite">
          <h2 className={titreBloc}>{TC.activiteTitre}</h2>
          <div className="flex">{activite}</div>
        </section>
      </CorpsEcran>
    </main>
  );
}

export const instant = false;
