import { connection } from "next/server";
import { accueil } from "@/lib/accueil";
import { ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { etatInvitation, lireInvitation, type Invitation } from "@/lib/admin/invitations";
import { TA } from "@/lib/admin/textes";
import { session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { entetes, surApp } from "@/lib/hotes";
import { CadreInvitation } from "../cadre";
import { Rejoindre } from "./rejoindre";

// La page d'un lien d'invitation, ouverte à qui n'est pas encore membre (hors de la coquille et de sa garde).
// Ce qu'elle montre suit etatInvitation ; l'acceptation elle-même passe par POST /api/admin/invitation.
// Sur l'admin (le lien d'un membre de MEGGA), la DA de la console ; sur l'espace client (le lien d'un client), la sienne.

/**
 * Le titre d'une invitation : l'admin pour un membre de MEGGA, son espace pour une entreprise, nommée quand elle est seule. Le nom
 * n'est lu qu'avec une invitation en attente, donc pour qui en a le lien ; sans réponse de l'atelier dans ATTENTE_NOM_MS, le titre
 * s'en passe.
 */
const ATTENTE_NOM_MS = 2_000;

async function titreDe(i: Invitation): Promise<string> {
  if (!i.externe) return TA.invitationTitre;
  if (i.perimetre === "tous" || i.perimetre.length !== 1) return TA.invitationTitreClient();
  const c = await ouRefus(accueil.client(i.perimetre[0], ATTENTE_NOM_MS));
  return TA.invitationTitreClient(c instanceof RefusChamps ? null : c.entreprise);
}

export default async function PageInvitation({ params }: PageProps<"/admin/invitation/[jeton]">) {
  await connection(); // à la requête seulement : une invitation expire à l'heure du moment
  const { jeton } = await params;
  const s = await session();
  const invitation = await lireInvitation(await pret(), jeton);
  const etat = etatInvitation(invitation, s?.user.email ?? null);
  const equipe = !surApp(await entetes());
  return (
    <CadreInvitation equipe={equipe} titre={invitation && (await titreDe(invitation))}>
      <Rejoindre etat={etat} jeton={jeton} courriel={invitation?.courriel ?? ""} equipe={equipe} />
    </CadreInvitation>
  );
}

export const instant = false;
