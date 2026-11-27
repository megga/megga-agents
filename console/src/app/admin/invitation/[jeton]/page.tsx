import { connection } from "next/server";
import { etatInvitation, lireInvitation } from "@/lib/admin/invitations";
import { session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { entetes, surApp } from "@/lib/hotes";
import { CadreInvitation } from "../cadre";
import { Rejoindre } from "./rejoindre";

// La page d'un lien d'invitation, ouverte à qui n'est pas encore membre (hors de la coquille et de sa garde).
// Ce qu'elle montre suit etatInvitation ; l'acceptation elle-même passe par POST /api/admin/invitation.
// Sur l'admin (le lien d'un membre de MEGGA), la DA de la console ; sur l'espace client (le lien d'un client), la sienne.
export default async function PageInvitation({ params }: PageProps<"/admin/invitation/[jeton]">) {
  await connection(); // à la requête seulement : une invitation expire à l'heure du moment
  const { jeton } = await params;
  const s = await session();
  const invitation = await lireInvitation(await pret(), jeton);
  const etat = etatInvitation(invitation, s?.user.email ?? null);
  const equipe = !surApp(await entetes());
  return (
    <CadreInvitation equipe={equipe}>
      <Rejoindre etat={etat} jeton={jeton} courriel={invitation?.courriel ?? ""} equipe={equipe} />
    </CadreInvitation>
  );
}

export const instant = false;
