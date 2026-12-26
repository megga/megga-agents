import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { BASE_PREMIERS_PAS, cheminDecode, ENTETE_CONVERSATION, ENTETE_ECRAN } from "@/lib/clone-premiers-pas";

/** Les parcours dont tous les écrans sont une seule page ; chacun a sa ligne dans `matcher`. */
const PARCOURS = [BASE_PREMIERS_PAS, "/clone/inscription", "/clone/securite/premiere"];

// Un premier tri, sans base : sans cookie de session, direction la connexion, celle de l'équipe pour l'admin (qui mène à /admin).
// Passent : la page d'une invitation (avec son jeton, ou sans, au retour de la connexion), qu'on ouvre avant d'avoir un compte,
// et l'entrée de l'équipe avec son code (la double authentification), qu'on ouvre avant d'avoir une session.
// La vraie vérification se fait côté serveur, page par page et route par route (src/lib/admin/garde.ts).
export function proxy(requete: NextRequest) {
  const chemin = requete.nextUrl.pathname;
  // Le matcher compare l'adresse décodée : le clone se reconnaît de même, sans quoi /clone/%70remiers-pas irait à l'admin.
  const decode = cheminDecode(chemin);
  // La conversation du clone : un en-tête pour la mise en page du logiciel, qui y décide l'onboarding (lot 6). Elle vérifie la
  // session elle-même.
  if (decode === "/clone") {
    const entetes = new Headers(requete.headers);
    entetes.set(ENTETE_CONVERSATION, "1");
    return NextResponse.next({ request: { headers: entetes } });
  }
  // Les écrans d'un parcours (/clone/premiers-pas/metier, /clone/inscription/code…) : une seule page pour Next. Le parcours
  // change d'adresse dans le navigateur (history.pushState), et Next recopie alors l'arbre de la page chargée : avec un
  // paramètre par écran, l'arbre d'une entrée de l'historique ne disait plus son adresse, et Précédent après un rechargement
  // laissait l'écran vide ou rechargeait la page. La recherche (?offre=…) est dans cet arbre elle aussi : elle passe par
  // l'en-tête, comme l'écran.
  const parcours = PARCOURS.find((base) => decode === base || decode.startsWith(`${base}/`));
  if (parcours) {
    const entetes = new Headers(requete.headers);
    // Encodée : un en-tête ne porte pas tous les caractères.
    entetes.set(ENTETE_ECRAN, chemin + requete.nextUrl.search);
    const page = requete.nextUrl.clone();
    page.pathname = parcours;
    page.search = "";
    return NextResponse.rewrite(page, { request: { headers: entetes } });
  }
  const sous = (racine: string) => chemin === racine || chemin.startsWith(`${racine}/`);
  if (sous("/admin/invitation") || sous("/admin/connexion") || getSessionCookie(requete)) return NextResponse.next();
  return NextResponse.redirect(new URL(chemin === "/" ? "/connexion" : "/admin/connexion", requete.url));
}

export const config = { matcher: ["/", "/admin/:path*", "/clone", "/clone/premiers-pas/:path*", "/clone/inscription/:path*", "/clone/securite/premiere/:path*"] };
