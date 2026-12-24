import { cadre, titreBloc } from "@/components/admin/formulaire";
import { Pastille } from "@/components/admin/pastille";
import { Tableau } from "@/components/admin/tableau";
import { appareilsDe } from "@/lib/admin/compte";
import type { Acces } from "@/lib/admin/acces";
import { TA } from "@/lib/admin/textes";
import { ClesAcces } from "@/components/compte/cles-acces";
import { PreuveCompte } from "@/components/admin/preuve-compte";
import { ROUTE_PREUVE_EQUIPE } from "@/lib/preuve";
import { externeAvecClone } from "@/lib/admin/preuve-equipe";
import { prouveJusquaDe } from "@/components/admin/preuve-session";
import { clesDe, facteursDe, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { navigateurDe } from "@/lib/navigateur";
import { T } from "@/lib/textes";
import { AutresAppareils, MotDePasseCompte, NomCompte, PhotoCompte } from "./compte-formulaires";
import { DoubleAuthentification } from "./double-authentification";

// Mon compte, le même dans l'admin et dans l'espace du client : sa photo, son nom, son mot de passe, ses appareils connectés ;
// le courriel se lit sans se changer. Chaque geste passe par une route de /api/admin/compte, notée au journal. La double
// authentification (proposée depuis le lot C1.4c, à un compte qui a un mot de passe) passe par Better Auth, notée au journal
// par lib/auth.ts. Les clés d'accès (la connexion sans mot de passe) se posent et se retirent ici aussi. Un membre interne ne
// change rien sans une preuve d'identité de moins de 10 minutes (lib/admin/preuve-equipe.ts) : « Confirmez votre identité »
// s'ouvre alors, comme dans les Réglages (components/admin/preuve-compte.tsx), par sa clé, son application, ou un code reçu à
// son adresse quand il n'a ni l'une ni l'autre. Un externe qui a aussi un clone suit la même règle ; un autre externe, celle
// des autres comptes.
export async function MonCompte({ a }: { a: Acces }) {
  const s = await session();
  const db = await pret();
  const u = await db.un<{ name: string | null; email: string; image: string | null; twoFactorEnabled: number | boolean | null }>(
    'SELECT name, email, image, "twoFactorEnabled" FROM "user" WHERE id = ?',
    a.utilisateur,
  );
  const avecMotDePasse = !!(await db.un("SELECT id FROM account WHERE \"userId\" = ? AND \"providerId\" = 'credential'", a.utilisateur));
  const nom = u?.name ?? a.nom;
  const courriel = u?.email ?? a.courriel;
  const appareils = await appareilsDe(db, a.utilisateur, s?.session.id ?? null);
  const facteurs = await facteursDe(db, a.utilisateur);
  const cles = await clesDe(db, a.utilisateur);
  const prouve = !a.externe || (await externeAvecClone(db, a));
  // Sans clé ni application, la preuve se donne par un code reçu à son adresse (api/admin/compte/preuve, ouverte à tout membre).
  const preuve = prouve ? { parCourriel: !facteurs.cle && !facteurs.code, routePreuve: ROUTE_PREUVE_EQUIPE } : {};
  const contenu = (
    <>
      <header className="flex min-w-0 flex-col gap-1.5">
        <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.monCompte}</h1>
        <p className="m-0 text-[14px] text-muted-ink">{TA.monCompteSousTitre}</p>
      </header>
      <div className="grid gap-5 min-[1000px]:grid-cols-2">
        <PhotoCompte nom={nom || courriel} image={u?.image ?? null} />
        <NomCompte nom={nom} courriel={courriel} />
      </div>
      <MotDePasseCompte />
      <ClesAcces cles={cles} facteurs={facteurs} {...preuve} />
      {avecMotDePasse && <DoubleAuthentification active={!!u?.twoFactorEnabled} facteurs={facteurs} {...preuve} />}
      <section className={cadre}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={titreBloc}>{TA.appareilsConnectes}</h2>
          {appareils.some((x) => !x.courant) && <AutresAppareils />}
        </div>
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
      </section>
    </>
  );
  return prouve ? (
    <PreuveCompte facteurs={facteurs} prouveJusqua={prouveJusquaDe(s?.session)}>
      {contenu}
    </PreuveCompte>
  ) : (
    contenu
  );
}
