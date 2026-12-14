import { connection } from "next/server";
import { etatRecopie, refusBase, releveConfirmations, sousRecopie } from "@/lib/donnees/recopie";
import { jetonInterneValide } from "@/lib/interne";

// La santé de la console, sans session : ce que le Worker megga-console attend avant de transmettre (console/hebergement).
// Elle dit que la console tourne et de quel commit vient l'image. Elle ne touche pas à la base : le Worker n'a pas besoin
// de réveiller Neon pour savoir que le conteneur est prêt.
// - La garde de la base refuse (src/lib/donnees/recopie.ts) : 503, état « refus » et la raison, le format que lit la
//   porte (porte/src/agent.js, Conteneur.demarrer) ; la console ne sert pas sans une base qui survive à son arrêt.
// - Sous l'option B seulement (MEGGA_RECOPIE=1), l'écart de recopie lu sur la socket de contrôle de Litestream. S'il se lit
//   mal, la console sert quand même : l'erreur est dite, sans plus (comme le noyau). Seulement pour l'objet de la console,
//   avec le jeton interne : la lecture force un POST /sync à Litestream, et ces chiffres ne regardent pas Internet, à qui
//   le Worker transmet cette route (relecture de la phase 6, point 4). Sans le jeton : que la console tourne.
// - Avec le même jeton, le relevé des confirmations de D3 (`confirmations` : des nombres par jour UTC, depuis le démarrage
//   du processus), que la veille de l'objet cumule dans son état (GET /admin/console/base, sli.confirmations) : le journal
//   des conteneurs n'arrive pas chez Cloudflare.
export async function GET(requete?: Request) {
  await connection(); // à la requête seulement : la révision est celle du conteneur, pas celle de la construction
  const entetes = { "cache-control": "no-store" };
  const revision = process.env.CONSOLE_REVISION ?? null;
  const refus = refusBase();
  if (refus) return Response.json({ ok: false, etat: "refus", raison: refus, revision }, { status: 503, headers: entetes });
  if (!sousRecopie() || !jetonInterneValide(requete?.headers.get("x-megga-interne"))) return Response.json({ ok: true, revision }, { headers: entetes });
  let base;
  try {
    base = await etatRecopie();
  } catch (e) {
    // Le code d'une erreur du système (ENOENT, ECONNREFUSED…) plutôt que son message, qui citerait un chemin.
    base = { erreur: (e as { code?: string }).code ?? (e instanceof Error ? e.message.slice(0, 80) : "illisible") };
  }
  return Response.json({ ok: true, revision, base, confirmations: releveConfirmations() }, { headers: entetes });
}
