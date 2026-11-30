import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { ENTETE_CONVERSATION } from "@/lib/clone-premiers-pas";

// Un premier tri, sans base : sans cookie de session, direction la connexion, celle de l'équipe pour l'admin (qui mène à /admin).
// Passent : la page d'une invitation (avec son jeton, ou sans, au retour de la connexion), qu'on ouvre avant d'avoir un compte,
// et l'entrée de l'équipe avec son code (la double authentification), qu'on ouvre avant d'avoir une session.
// La vraie vérification se fait côté serveur, page par page et route par route (src/lib/admin/garde.ts).
export function proxy(requete: NextRequest) {
  const chemin = requete.nextUrl.pathname;
  // La conversation du clone : un en-tête pour la mise en page du logiciel, qui y décide l'onboarding (lot 6). Elle vérifie la
  // session elle-même.
  if (chemin === "/clone") {
    const entetes = new Headers(requete.headers);
    entetes.set(ENTETE_CONVERSATION, "1");
    return NextResponse.next({ request: { headers: entetes } });
  }
  const sous = (racine: string) => chemin === racine || chemin.startsWith(`${racine}/`);
  if (sous("/admin/invitation") || sous("/admin/connexion") || getSessionCookie(requete)) return NextResponse.next();
  return NextResponse.redirect(new URL(chemin === "/" ? "/connexion" : "/admin/connexion", requete.url));
}

export const config = { matcher: ["/", "/admin/:path*", "/clone"] };
