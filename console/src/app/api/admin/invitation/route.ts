import { espaceDArrivee, gardeSession } from "@/lib/admin/garde";
import { accepterInvitation } from "@/lib/admin/invitations";
import { accesDe } from "@/lib/admin/membres";
import { auth } from "@/lib/auth";
import { entetes, versApp, versConsole } from "@/lib/hotes";

// Rejoindre l'admin par une invitation : une session au courriel invité suffit. Corps : { jeton }.
// Tout compte peut appeler cette route : le journal n'en garde que le jeton, masqué.
// arrivee : où aller ensuite, décidé ici avec l'accès tout juste donné : l'espace d'un client (app.megga.ai), sinon l'admin
// (console.megga.ai), absolue quand c'est l'autre adresse.
// Le lien d'invitation se transmet à la main et l'adresse du compte n'est pas vérifiée à l'inscription : qui rejoint l'équipe
// de MEGGA (interne) prouve donc son adresse avant d'agir. Sa session attend le code reçu par e-mail, comme après une entrée
// par le mot de passe seul (lib/auth.ts, attendCodeMail), sauf si elle s'est ouverte par un facteur fort (audit du 21.12.2026).
const jetonDe = (corps: unknown) => (corps as { jeton?: unknown } | null)?.jeton;

export const POST = gardeSession({ action: "invitations.accepter", detail: (corps) => ({ jeton: jetonDe(corps) }) }, async ({ compte, corps, db, session }) => {
  const jeton = jetonDe(corps);
  const membre = await accepterInvitation(db, typeof jeton === "string" ? jeton : "", compte);
  if (!membre.externe && !session.forteLe) {
    // Sans jeton de session à marquer, l'accès tout juste donné ne doit pas servir : mieux vaut une erreur qu'un membre sans preuve.
    if (!session.token) throw new Error("invitation acceptée sans session à marquer");
    await (await auth().$context).internalAdapter.updateSession(session.token, { codeAttendu: true });
  }
  const acces = await accesDe(db, compte);
  const espace = acces ? espaceDArrivee(acces) : null;
  const h = await entetes();
  return { membre, arrivee: espace ? versApp(espace, h) : versConsole("/admin", h) };
});
