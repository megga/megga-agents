import Link from "next/link";
import { notFound } from "next/navigation";
import { Pastille } from "@/components/admin/pastille";
import { PreuveCompte } from "@/components/admin/preuve-compte";
import { prouveJusquaDe } from "@/components/admin/preuve-session";
import { Tableau } from "@/components/admin/tableau";
import { ClesAcces } from "@/components/compte/cles-acces";
import { Avatar } from "@/components/console/avatar";
import { ChoixTheme, SeDeconnecter } from "@/components/console/gestes-compte";
import { IconeEspace } from "@/components/console/icones-espace";
import { espacesDuClient } from "@/lib/accueil";
import type { Acces } from "@/lib/admin/acces";
import { appareilsDe, motDePasseDe } from "@/lib/admin/compte";
import { externeAvecClone } from "@/lib/admin/preuve-equipe";
import { dateMotDePasse } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { clesDe, facteursDe, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDuCompte } from "@/lib/deux-espaces";
import { cheminEspace, CHOIX_ESPACE, lienDuCompte } from "@/lib/espace";
import { SITE_PUBLIC } from "@/lib/liens-legaux";
import { navigateurDe } from "@/lib/navigateur";
import { ROUTE_PREUVE_EQUIPE } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { AutresAppareils, MotDePasseCompte, NomCompte, PhotoCompte } from "./compte-formulaires";
import { DoubleAuthentification } from "./double-authentification";

// Mon compte dans l'espace d'une entreprise : la page (le profil, le thème, la sécurité, les autres espaces) et ses sous-pages,
// une par formulaire. Chaque geste passe par une route de /api/admin/compte, notée au journal. La double authentification
// (proposée depuis le lot C1.4c, à un compte qui a un mot de passe) passe par Better Auth, notée au journal par lib/auth.ts.
// Les clés d'accès (la connexion sans mot de passe) se posent et se retirent ici aussi. Un membre interne ne change rien sans
// une preuve d'identité de moins de 10 minutes (lib/admin/preuve-equipe.ts) : « Confirmez votre identité » s'ouvre alors,
// comme dans les Réglages (components/admin/preuve-compte.tsx), par sa clé, son application, ou un code reçu à son adresse
// quand il n'a ni l'une ni l'autre. Un externe qui a aussi un clone suit la même règle ; un autre externe, celle des autres
// comptes.

/** Les sous-pages, leur adresse et leur titre. */
const PARTIES = {
  profil: TA.profil,
  "mot-de-passe": TA.motDePasse,
  "cles-acces": TS.cles,
  "double-authentification": TS.titre,
  appareils: TA.appareilsConnectes,
};
export type PartieCompte = keyof typeof PARTIES;

export function titrePartie(partie: string): { partie: PartieCompte; texte: string } | null {
  return Object.hasOwn(PARTIES, partie) ? { partie: partie as PartieCompte, texte: PARTIES[partie as PartieCompte] } : null;
}

/** Ce que la base sait du compte : son nom, son adresse, sa photo, son mot de passe (jamais lui-même : ses dates). */
async function lireCompte(a: Acces) {
  const db = await pret();
  const u = await db.un<{ name: string | null; email: string; image: string | null; twoFactorEnabled: number | boolean | null }>(
    'SELECT name, email, image, "twoFactorEnabled" FROM "user" WHERE id = ?',
    a.utilisateur,
  );
  return { db, nom: u?.name ?? a.nom, courriel: u?.email ?? a.courriel, image: u?.image ?? null, double: !!u?.twoFactorEnabled, motDePasse: await motDePasseDe(db, a.utilisateur) };
}

/** Une ligne de Sécurité, ou un lien vers un autre espace : la ligne entière y mène. */
function LigneLien({ href, texte, valeur, ailleurs = false }: { href: string; texte: string; valeur?: string; ailleurs?: boolean }) {
  return (
    <Link href={href} prefetch={ailleurs ? false : undefined} className={"esp-ligne esp-lien" + (valeur ? " esp-a-valeur" : "")}>
      <span className="esp-txt">{texte}</span>
      {valeur && <span className="esp-val">{valeur}</span>}
      <IconeEspace nom="droite" taille={16} className="esp-fl" />
    </Link>
  );
}

export async function MonCompte({ a, client }: { a: Acces; client: string }) {
  const { db, nom, courriel, image, double, motDePasse } = await lireCompte(a);
  const base = `${cheminEspace(client)}/compte`;
  const vers = (partie: PartieCompte) => `${base}/${partie}`;
  const lien = lienDuCompte(!a.externe, await cloneDuCompte(a.externe, a.utilisateur), TA.administration);
  return (
    <>
      <h1 className="esp-h1">{T.monCompte}</h1>
      <div className="esp-carte">
        <div className="esp-ligne esp-profil">
          <Avatar nom={nom || courriel} image={image} taille={48} rayon={24} lettre={16} habit="esp-initiale-claire" />
          <span className="esp-txt">
            {nom && <b>{nom}</b>}
            <span className={nom ? "esp-sous" : undefined}>{courriel}</span>
          </span>
          <span className="esp-actes">
            {/* L'équipe de MEGGA change son compte dans l'administration. */}
            {a.externe && <Link href={vers("profil")} className="esp-petit">{T.modifier}</Link>}
            <SeDeconnecter />
          </span>
        </div>
        <ChoixTheme systeme={TC.themes.systeme} />
      </div>
      {a.externe && (
        <section aria-labelledby="compte-securite" className="esp-section">
          <h2 id="compte-securite" className="esp-h2">{TA.securite}</h2>
          <div className="esp-carte">
            <LigneLien href={vers("mot-de-passe")} texte={TA.motDePasse} valeur={motDePasse ? dateMotDePasse(motDePasse.creeLe, motDePasse.majLe) : undefined} />
            <LigneLien href={vers("cles-acces")} texte={TS.cles} valeur={TA.nombre((await clesDe(db, a.utilisateur)).length)} />
            {motDePasse && <LigneLien href={vers("double-authentification")} texte={TS.titre} valeur={double ? TA.active : TA.inactive} />}
            <LigneLien href={vers("appareils")} texte={TA.appareilsConnectes} valeur={TA.nombre((await appareilsDe(db, a.utilisateur, null)).length)} />
          </div>
        </section>
      )}
      <div className="esp-carte">
        {lien && <LigneLien href={lien.href} texte={lien.texte} ailleurs />}
        {espacesDuClient(a).length > 1 && <LigneLien href={CHOIX_ESPACE} texte={T.changerEntreprise} ailleurs />}
        <a href={SITE_PUBLIC} target="_blank" rel="noopener noreferrer" className="esp-ligne esp-lien">
          <span className="esp-txt">{T.retourSite}</span>
          <IconeEspace nom="externe" taille={16} className="esp-fl" />
        </a>
      </div>
    </>
  );
}

/** Le formulaire d'une sous-page, sous la règle de la preuve d'identité du compte. */
export async function PartieDuCompte({ a, partie }: { a: Acces; partie: PartieCompte }) {
  const s = await session();
  const { db, nom, courriel, image, double, motDePasse } = await lireCompte(a);
  const facteurs = await facteursDe(db, a.utilisateur);
  const prouve = !a.externe || (await externeAvecClone(db, a));
  // Sans clé ni application, la preuve se donne par un code reçu à son adresse (api/admin/compte/preuve, ouverte à tout membre).
  const preuve = prouve ? { parCourriel: !facteurs.cle && !facteurs.code, routePreuve: ROUTE_PREUVE_EQUIPE } : {};
  let contenu: React.ReactNode;
  if (partie === "profil")
    contenu = (
      <>
        <PhotoCompte nom={nom || courriel} image={image} />
        <NomCompte nom={nom} courriel={courriel} />
      </>
    );
  else if (partie === "mot-de-passe") contenu = <MotDePasseCompte />;
  else if (partie === "cles-acces") contenu = <ClesAcces cles={await clesDe(db, a.utilisateur)} facteurs={facteurs} {...preuve} />;
  else if (partie === "double-authentification") {
    if (!motDePasse) notFound();
    contenu = <DoubleAuthentification active={double} facteurs={facteurs} {...preuve} />;
  } else {
    const appareils = await appareilsDe(db, a.utilisateur, s?.session.id ?? null);
    contenu = (
      <section className="esp-appareils">
        <Tableau
          colonnes={[TA.navigateur, TA.ouverteLe, TA.derniereActivite]}
          vide={TA.videSessions}
          replier={[1, 2]}
          lignes={appareils.map((x) => [
            <span key="navigateur" className="flex flex-wrap items-center gap-2">
              <b className="font-bold">{navigateurDe(x.agent)}</b>
              {x.courant && <Pastille etat="ok" texte={TA.cetAppareil} />}
            </span>,
            <span key="ouverte" className="whitespace-nowrap">{TA.instant(x.ouverteLe)}</span>,
            <span key="vue" className="whitespace-nowrap">{TA.instant(x.vueLe)}</span>,
          ])}
        />
        {appareils.some((x) => !x.courant) && <AutresAppareils />}
      </section>
    );
  }
  return prouve ? (
    <PreuveCompte facteurs={facteurs} prouveJusqua={prouveJusquaDe(s?.session)}>
      {contenu}
    </PreuveCompte>
  ) : (
    contenu
  );
}
