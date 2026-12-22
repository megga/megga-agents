import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Console } from "@/components/console/console";
import { espaceDArrivee } from "@/lib/accueil";
import { accesDe } from "@/lib/admin/membres";
import { lister } from "@/lib/agents";
import { codeMailAttendu, PAGE_CODE_MAIL, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe } from "@/lib/clone";
import { attenteDe } from "@/lib/fournisseurs";
import { entetes, surApp, versApp, versConsole } from "@/lib/hotes";
import { serveurAgents } from "@/lib/serveur-agents";

export default async function Accueil() {
  await connection(); // à la requête seulement : l'accès à l'admin se compare à l'heure du moment
  const h = await entetes();
  const app = surApp(h);
  // Sur l'admin sans équipe d'agents (en ligne) : l'admin seul. L'espace client passe d'abord par la session.
  if (!app && !serveurAgents()) redirect("/admin");
  const s = await session();
  if (!s) redirect("/connexion");
  // Un membre entré par son mot de passe seul : le code reçu par e-mail d'abord (sur l'adresse de l'admin).
  if (codeMailAttendu(s)) redirect(app ? versConsole(PAGE_CODE_MAIL, h) : PAGE_CODE_MAIL);
  // Membre de l'admin : exactement ceux à qui /admin s'ouvre (gardePage), pour que le menu ne mène jamais à une page 404.
  const b = await pret();
  const acces = await accesDe(b, s.user);
  // Un client (externe, une seule entreprise) : l'espace de son entreprise, sur app.megga.ai, comme depuis /admin. Qu'il ait
  // ou non son clone (docs/clones-et-agents.md, règle 7) : il arrive là où il arrivait, et « Votre clone » l'y attend dans le
  // menu du compte. Sinon, un clone ouvert sans finir ses premiers pas l'enfermerait dans un écran sans retour vers son espace.
  const espace = acces ? espaceDArrivee(acces) : null;
  if (espace) redirect(versApp(espace, h));
  // Le titulaire d'un clone : son clone, sur l'espace client.
  if (await cloneDe(b, s.user.id)) redirect(versApp("/clone", h));
  // Un compte né de Google, Microsoft ou Apple, pas encore fini : « Presque fini ».
  if (await attenteDe(b, s.user.id)) redirect(versApp("/clone/inscription", h));
  // Sur l'espace client, qui n'y a pas d'espace va à l'admin, sur console.megga.ai.
  if (app) redirect(versConsole("/admin", h));
  if (!serveurAgents()) redirect("/admin");
  const membre = acces !== undefined;
  return <Console entreprise={s.user.name || s.user.email} image={s.user.image ?? null} agentsInitiaux={await lister(b, s.user.id)} membre={membre} />;
}

// Page propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
