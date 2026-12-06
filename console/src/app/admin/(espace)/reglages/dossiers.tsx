import "server-only";
import { notFound } from "next/navigation";
import { Bloc, CaseIcone, CaseLigne, Dossier, HautBloc, LigneBloc, Visage } from "@/components/admin/dossiers";
import { Bandeau } from "@/components/admin/erreurs";
import { peutReglerAlertes, voitReglesAlertes, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { appareilsDe, motDePasseDe } from "@/lib/admin/compte";
import { dateMotDePasse, descriptionRegle, etatRegle, genreDestination, ilYa, nomDestination, reglesVers } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";
import { clesDe, facteursDe, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { navigateurDe } from "@/lib/navigateur";
import { enMs, PREUVE_MS, recente } from "@/lib/preuve";
import { AjouterRegle, LignesRegles } from "./alertes";
import { ChoixTheme } from "./apparence";
import { AutresAppareils, ClesLigne, DoubleAuthentificationLigne, MotDePasse, Profil } from "./compte";
import { AjouterDestination, LignesDestinations } from "./destinations";
import { PreuveCompte } from "./preuve-compte";

// Les dossiers des Réglages (toile Console MEGGA, C-Reglages, lot D5 ; sans sous-titre en tête, Julien 06.12.2026) : Mon
// compte, Apparence, Alertes, Destinations. Chacun
// relit ce qu'il montre côté serveur ; le navigateur ne reçoit que ce que l'écran dit (jamais un jeton, une adresse IP, ni
// l'adresse complète d'un webhook, que l'atelier masque).

const RETOUR = "/admin/reglages";

/** Mon compte : son visage, son nom et son rôle ; le profil, la sécurité, les appareils où il est connecté. */
export async function DossierCompte({ a, niveau }: { a: Acces; niveau: "h1" | "h2" }) {
  const s = await session();
  const db = await pret();
  const u = await db.un<{ name: string | null; email: string; image: string | null; twoFactorEnabled: number | boolean | null }>(
    'SELECT name, email, image, "twoFactorEnabled" FROM "user" WHERE id = ?',
    a.utilisateur,
  );
  const courriel = u?.email ?? a.courriel;
  const nom = u?.name || a.nom || courriel;
  const [mdp, appareils, facteurs, cles] = await Promise.all([
    motDePasseDe(db, a.utilisateur),
    appareilsDe(db, a.utilisateur, s?.session.id ?? null),
    facteursDe(db, a.utilisateur),
    clesDe(db, a.utilisateur),
  ]);
  const maintenant = new Date();
  // La preuve d'identité que la session porte déjà (preuve-compte.tsx) : jusqu'à quand elle ouvre les gestes sans la redemander.
  const marques = s?.session as { preuveLe?: unknown; forteLe?: unknown } | undefined;
  const preuveLe = [marques?.preuveLe, marques?.forteLe].filter((v) => recente(v, maintenant.getTime())).map((v) => enMs(v) ?? 0);
  const prouveJusqua = preuveLe.length ? Math.max(...preuveLe) + PREUVE_MS : null;
  return (
    <Dossier retour={RETOUR} retourTexte={TA.retourReglages} visuel={<Visage nom={nom} image={u?.image} grand />} nom={nom} sous="" niveau={niveau}>
      <PreuveCompte facteurs={facteurs} prouveJusqua={prouveJusqua}>
      <Bloc>
        <HautBloc titre={TA.profil} />
        <Profil nom={nom} image={u?.image ?? null} courriel={courriel} />
      </Bloc>
      <Bloc>
        <HautBloc titre={TA.securite} />
        {/* Sans mot de passe (Google, Microsoft), ni mot de passe à changer ni double authentification, comme avant. */}
        {mdp && <MotDePasse sous={dateMotDePasse(mdp.creeLe, mdp.majLe)} />}
        {mdp && <DoubleAuthentificationLigne active={!!u?.twoFactorEnabled} />}
        <ClesLigne cles={cles} />
      </Bloc>
      <Bloc>
        <HautBloc titre={TA.appareils}>{appareils.some((x) => !x.courant) && <AutresAppareils />}</HautBloc>
        {appareils.map((x) => (
          <LigneBloc
            key={x.id}
            gauche={<CaseLigne nom="lieu" />}
            nom={x.ville ? TA.appareilA(navigateurDe(x.agent), x.ville) : navigateurDe(x.agent)}
            sous={x.courant ? TA.maintenantCetAppareil : ilYa(x.vueLe, maintenant)}
          />
        ))}
      </Bloc>
      </PreuveCompte>
    </Dossier>
  );
}

/** Apparence : le thème de l'admin, dans ce navigateur. */
export function DossierApparence() {
  return (
    <Dossier retour={RETOUR} retourTexte={TA.retourReglages} visuel={<CaseIcone nom="palette" grand />} nom={TA.apparence} sous="" niveau="h1">
      <ChoixTheme />
    </Dossier>
  );
}

/** Les alertes envoyées, lues à l'atelier ; la devise des tarifs pour dire un seuil de coût. Hors d'un périmètre complet : 404. */
async function lireAlertes(a: Acces) {
  if (!voitReglesAlertes(a)) notFound();
  const [d, tarifs] = await Promise.all([ouRefus(atelier.alertesEnvoyees()), ouRefus(atelier.tarifs())]);
  return { d, devise: tarifs instanceof RefusChamps ? null : tarifs.devise };
}

/** Les règles des alertes, chacune avec son état ; les régler avec alertes.regler sur un périmètre complet. */
export async function DossierAlertes({ a }: { a: Acces }) {
  const { d, devise } = await lireAlertes(a);
  const regler = peutReglerAlertes(a);
  const lu = d instanceof RefusChamps ? null : d;
  const ctx = lu ? { regles: lu.regles, mesures: lu.mesures, destinations: lu.destinations, fenetreMax: lu.fenetre_max } : null;
  return (
    <Dossier
      retour={RETOUR}
      retourTexte={TA.retourReglages}
      visuel={<CaseIcone nom="alerte" grand />}
      nom={TA.alertes}
      sous=""
      niveau="h1"
      actions={ctx && regler ? <AjouterRegle ctx={ctx} /> : undefined}
    >
      {d instanceof RefusChamps && <Bandeau>{d.message}</Bandeau>}
      {lu?.proposees && <Bandeau etat="faint">{TA.reglesProposees}</Bandeau>}
      {lu && ctx && (
        <Bloc>
          <LignesRegles
            ctx={ctx}
            modifiable={regler}
            vues={lu.regles.map((r) => ({ regle: r, sous: descriptionRegle(r, lu.mesures, devise), etat: etatRegle(r, lu.etats) }))}
          />
        </Bloc>
      )}
    </Dossier>
  );
}

/** Les destinations des alertes : où elles partent, et quelles règles y envoient. */
export async function DossierDestinations({ a }: { a: Acces }) {
  const { d } = await lireAlertes(a);
  const regler = peutReglerAlertes(a);
  const lu = d instanceof RefusChamps ? null : d;
  return (
    <Dossier
      retour={RETOUR}
      retourTexte={TA.retourReglages}
      visuel={<CaseIcone nom="envoyer" grand />}
      nom={TA.destinations}
      sous=""
      niveau="h1"
      actions={lu && regler ? <AjouterDestination pris={lu.destinations.map((x) => x.id)} /> : undefined}
    >
      {d instanceof RefusChamps && <Bandeau>{d.message}</Bandeau>}
      {lu && (
        <Bloc>
          <LignesDestinations modifiable={regler} vues={lu.destinations.map((x) => ({ id: x.id, nom: nomDestination(x), genre: genreDestination(x), adresse: x.adresse, sous: reglesVers(x.id, lu.regles) }))} />
        </Bloc>
      )}
    </Dossier>
  );
}
