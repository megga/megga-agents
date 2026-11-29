import { connection } from "next/server";
import { entetes, surApp } from "@/lib/hotes";
import { CadreInvitation } from "./cadre";
import { Reprise } from "./reprise";

// /admin/invitation, sans jeton : le retour de la connexion (retourSur). Le jeton n'est jamais dans l'adresse de retour ;
// la page du lien l'a rangé dans cet onglet, Reprise l'y relit. Le serveur ne lit que l'adresse, pour le cadre (cadre.tsx).
export default async function PageReprise() {
  await connection(); // à la requête seulement : le cadre suit l'adresse de la requête
  const equipe = !surApp(await entetes());
  return (
    <CadreInvitation equipe={equipe}>
      <Reprise equipe={equipe} />
    </CadreInvitation>
  );
}

export const instant = false;
