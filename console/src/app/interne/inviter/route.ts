import { timingSafeEqual } from "node:crypto";
import { inviterParLaCommande } from "@/lib/admin/commande";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";

// L'invitation d'un superadmin en ligne (npm run admin:inviter, avec CONSOLE_ADMIN_URL ; phase 6, lot 3) : la commande
// demande au Worker megga-console (POST /admin/console/inviter, son jeton d'administration), dont l'objet appelle cette
// route avec le jeton interne du conteneur. Sans lui, la route n'existe pas (404). Le Worker refuse aussi tout /interne/…
// venu d'Internet. La base est celle de la console, où qu'elle soit (Neon, ou le fichier de l'option B).

/** Le jeton interne présenté, comparé en temps constant à INTERNE_TOKEN (que l'objet remet au conteneur). */
function jetonInterne(presente: string | null): boolean {
  const attendu = process.env.INTERNE_TOKEN;
  if (!attendu || !presente) return false;
  const a = Buffer.from(presente);
  const b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}

const SANS_CACHE = { "cache-control": "no-store" };

export async function POST(requete: Request) {
  if (!jetonInterne(requete.headers.get("x-megga-interne"))) return new Response(null, { status: 404 });
  const corps = (await requete.json().catch(() => null)) as { courriel?: unknown } | null;
  const courriel = typeof corps?.courriel === "string" ? corps.courriel : "";
  try {
    const lien = await inviterParLaCommande(await pret(), courriel, process.env.BETTER_AUTH_URL || "http://localhost:3000");
    return Response.json({ lien }, { headers: SANS_CACHE });
  } catch (e) {
    if (e instanceof Refus) return Response.json({ erreur: e.message }, { status: 400, headers: SANS_CACHE });
    throw e;
  }
}
