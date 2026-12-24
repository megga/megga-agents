import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { fermerEffacesAuPassage } from "@/lib/admin/comptes";
import { adresseDeLEquipe } from "@/lib/admin/entree";
import { effacerCompteEnAttente, fournisseursActifs, inscriptionOuverte, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche } from "@/lib/clone";
import { contactSecurite } from "@/lib/courriel";
import { purgerAuPassage } from "@/lib/fournisseurs";
import { entetes, surApp } from "@/lib/hotes";
import { serveurAgents } from "@/lib/serveur-agents";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { Connexion } from "./connexion";
import { estAnnulation, messageErreur } from "./erreurs";
import { retourSur } from "./retour";

export const metadata: Metadata = { title: { absolute: TC.onboarding.titreOnglet(T.seConnecter) } };

// ?error= : le code d'une erreur au retour de Google, Microsoft ou Apple (un compte suspendu : BANNED_USER), dit par une phrase
// de T, jamais tel quel. Les fournisseurs ne servent que l'espace client : l'équipe a sa propre entrée (/admin/connexion).
export default async function PageConnexion({ searchParams }: PageProps<"/connexion">) {
  const p = await searchParams;
  // Sur l'adresse de l'équipe (console.megga.ai), aucun écran des clients : l'entrée de l'équipe, avec le retour d'une invitation.
  if (adresseDeLEquipe(await entetes())) {
    const vers = retourSur(p.retour) === "/admin/invitation" ? "/admin/connexion?retour=/admin/invitation" : "/admin/connexion";
    // Le code d'une erreur au retour de Google ou Microsoft suit, pour que l'entrée le dise.
    redirect(typeof p.error === "string" && p.error ? `${vers}${vers.includes("?") ? "&" : "?"}error=${encodeURIComponent(p.error)}` : vers);
  }
  // Sans équipe d'agents (en ligne), « / » ne fait que renvoyer à /admin : on y va directement, sans ce détour. Sur
  // l'espace client (app.megga.ai), « / » par défaut, qui mène à l'espace du client ; une invitation garde son retour.
  const retour = retourSur(p.retour, surApp(await entetes()) || serveurAgents() ? "/" : "/admin");
  if (await session()) redirect(retour);
  // ?error= vide, ou une connexion annulée chez le fournisseur : comme sans paramètre.
  const erreur = p.error === undefined || p.error === "" || estAnnulation(p.error) ? null : messageErreur(p.error);
  // Sur l'espace client, avec la porte du clone branchée : le lien vers l'inscription d'un clone.
  const clone = surApp(await entetes()) && cloneBranche();
  // Les comptes nés d'un fournisseur et pas finis depuis 24 heures partent au passage (lib/fournisseurs.ts).
  if (clone) {
    await connection(); // à la requête seulement : la purge se compare à l'heure du moment
    const b = await pret();
    await purgerAuPassage(b, (u) => effacerCompteEnAttente(b, u, { purge: true }));
    // Les comptes des titulaires que le clone a effacés au bout de douze mois, fermés ici (lib/admin/comptes.ts), derrière
    // FERMETURE_EFFACES : la page ne l'attend pas.
    void fermerEffacesAuPassage(b);
  }
  return <Connexion fournisseurs={fournisseursActifs()} retour={retour} erreur={erreur} inscription={inscriptionOuverte()} clone={clone} contact={contactSecurite()} />;
}

// Page propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
