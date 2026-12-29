import { arriveeDuClient, gardeSession } from "@/lib/admin/garde";
import { accepterInvitation } from "@/lib/admin/invitations";
import { accesDe } from "@/lib/admin/membres";
import { unParUn } from "@/lib/un-par-un";
import { entetes, versApp, versConsole } from "@/lib/hotes";

// Rejoindre l'admin par une invitation : une session au courriel invité suffit. Corps : { jeton }.
// Tout compte peut appeler cette route : le journal n'en garde que le jeton, masqué.
// arrivee : où aller ensuite, décidé ici avec l'accès tout juste donné : l'espace d'un client (app.megga.ai), sinon l'admin
// (console.megga.ai), absolue quand c'est l'autre adresse.
// Qui rejoint l'équipe de MEGGA (interne) prouve son adresse avant d'agir : ses sessions attendent le code reçu par e-mail,
// posé avec l'accès (lib/admin/invitations.ts, accepterInvitation).
const jetonDe = (corps: unknown) => (corps as { jeton?: unknown } | null)?.jeton;

export const POST = gardeSession({ action: "invitations.accepter", detail: (corps) => ({ jeton: jetonDe(corps) }) }, async ({ compte, corps, db }) => {
  const jeton = jetonDe(corps);
  // Jamais pendant la suppression du même compte (api/clone/effacer), qui le garde ou l'efface selon sa place.
  const membre = await unParUn(compte.id, () => accepterInvitation(db, typeof jeton === "string" ? jeton : "", compte));
  const acces = await accesDe(db, compte);
  const espace = acces ? arriveeDuClient(acces) : null;
  const h = await entetes();
  return { membre, arrivee: espace ? versApp(espace, h) : versConsole("/admin", h) };
});
