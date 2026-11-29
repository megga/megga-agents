import Link from "next/link";
import { redirect } from "next/navigation";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { DoubleAuthentification } from "@/components/admin/double-authentification";
import { cadre, titreBloc } from "@/components/admin/formulaire";
import { ClesAcces } from "@/components/compte/cles-acces";
import { estAnnulation } from "@/app/connexion/erreurs";
import { clesDe, facteursDe, fournisseursActifs } from "@/lib/auth";
import { pret } from "@/lib/base";
import { courrielDe, etapeClone } from "@/lib/clone-garde";
import { aUnMotDePasse, comptesLiesDe, estFournisseur, NOM_FOURNISSEUR } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { CodesSecours } from "./codes-secours";
import { ComptesLies } from "./comptes-lies";
import { ChangerMotDePasse } from "./mot-de-passe";
import { Prenom } from "./prenom";

// La sécurité d'un clone (docs/clone-agent/24, étape 1) : le prénom, le courriel, le mot de passe (à créer pour un compte né
// d'un fournisseur), les comptes liés (Google, Microsoft, Apple), les clés d'accès (la connexion préférée), la double
// authentification et ses codes de secours, puis l'activité et les appareils connectés.
// Chaque modification se confirme, attend la preuve d'identité (la clé, le code de l'application ou de secours ; un code reçu
// par courriel pour un compte sans l'une ni l'autre), s'écrit dans l'activité et part en courriel d'alerte. Un engagement au
// plancher demande la clé ou l'application (décision de Thomas du 26.11.2026). La carte de la première fois, juste après
// l'inscription, est /clone/securite/premiere.
export default async function PageSecuriteClone({ searchParams }: PageProps<"/clone/securite">) {
  const { lie, lien: retourLien, error } = await searchParams;
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const db = await pret();
  const facteurs = await facteursDe(db, e.utilisateur);
  const courriel = await courrielDe(db, e.utilisateur);
  const prenom = (await db.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', e.utilisateur))?.name ?? "";
  const motDePasse = await aUnMotDePasse(db, e.utilisateur);
  // Le retour de la page d'un fournisseur (Comptes liés) : lié, ou la phrase d'une erreur, jamais le texte reçu.
  const retour = estFournisseur(lie)
    ? { fait: TC.lienFait(NOM_FOURNISSEUR[lie]) }
    : retourLien === "erreur" && !estAnnulation(error)
      ? { erreur: error === "account_already_linked_to_different_user" ? TC.lienAutreCompte : TC.erreurGenerale }
      : null;
  const lien = (href: string, texte: string) => (
    <Link href={href} className="text-[13.5px] font-bold text-ink hover:underline">
      {texte}
    </Link>
  );
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.securite} />
      <CorpsEcran>
        <Prenom prenom={prenom} facteurs={facteurs} />
        <section className={cadre} data-testid="adresse">
          <h2 className={titreBloc}>{TC.adresseActuelle}</h2>
          <p className="m-0 text-[14.5px] text-ink">{courriel}</p>
          <div className="flex">{lien("/clone/securite/adresse", TC.adresseChanger)}</div>
        </section>
        <ChangerMotDePasse facteurs={facteurs} existe={motDePasse} />
        <ComptesLies lies={await comptesLiesDe(db, e.utilisateur)} actifs={fournisseursActifs()} facteurs={facteurs} retour={retour} />
        <ClesAcces cles={await clesDe(db, e.utilisateur)} facteurs={facteurs} parCourriel />
        <DoubleAuthentification active={facteurs.code} facteurs={facteurs} parCourriel motDePasse={motDePasse} />
        {facteurs.code && <CodesSecours facteurs={facteurs} />}
        <section className={cadre} data-testid="lien-activite">
          <h2 className={titreBloc}>{TC.activiteTitre}</h2>
          <div className="flex">{lien("/clone/securite/activite", TC.activiteTitre)}</div>
        </section>
      </CorpsEcran>
    </main>
  );
}

export const instant = false;
