import { pret } from "@/lib/base";
import { noterActivite } from "@/lib/clone-activite";
import { lireNotificationApple } from "@/lib/fournisseurs";
import { enMs } from "@/lib/preuve";
import { CORPS_ANONYME_MAX, lireJsonBorne } from "@/lib/corps";

// Les notifications d'Apple sur un compte « Se connecter avec Apple » (adresse inscrite par Julien dans l'App ID principal :
// https://app.megga.ai/api/clone/apple). Le corps est {"payload": "<JWT signé par Apple>"}, vérifié (lib/fournisseurs.ts).
// - consent-revoked (la personne retire MEGGA de son identifiant Apple) et account-delete (son compte Apple n'existe plus ; Apple
//   l'écrit aussi account-deleted) : Apple n'est plus lié ; l'activité du clone le note. Le compte MEGGA reste, avec ses autres
//   moyens de connexion. Un événement plus ancien que la liaison actuelle (Apple délié puis relié) ne touche à rien.
// - email-disabled, email-enabled : rien à garder (un e-mail vers un relais coupé revient en erreur chez Apple).
// La réponse ne dit rien de plus que reçu ou refusé.

/** Les événements qui coupent la liaison à Apple. */
const COUPURES = ["consent-revoked", "account-delete", "account-deleted"];

const repondre = (statut: number) => new Response(null, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  // Sans session ni origine (Apple appelle de serveur à serveur) : le corps est borné avant d'être lu.
  const lu = await lireJsonBorne(requete, CORPS_ANONYME_MAX);
  if (lu.tropGrand) return repondre(413);
  const c = lu.corps as { payload?: unknown } | null;
  const e = await lireNotificationApple(c?.payload);
  if (!e) return repondre(400);
  if (!COUPURES.includes(e.type)) return repondre(200);
  const b = await pret();
  const compte = await b.un<{ id: string; userId: string; createdAt: unknown }>(`SELECT id, "userId", "createdAt" FROM account WHERE "providerId" = 'apple' AND "accountId" = ?`, e.sub);
  if (!compte) return repondre(200);
  const lie = enMs(compte.createdAt);
  if (e.le !== undefined && lie !== undefined && e.le < lie) return repondre(200);
  await b.ecrire("DELETE FROM account WHERE id = ?", compte.id);
  await b.ecrire("DELETE FROM compte_fournisseur WHERE utilisateur = ? AND fournisseur = 'apple'", compte.userId);
  await noterActivite(b, compte.userId, "apple_delie");
  return repondre(200);
}
