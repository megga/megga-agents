import { peutEcrireRole } from "@/lib/admin/acces";
import { DROITS } from "@/lib/admin/droits";
import { gardePage } from "@/lib/admin/garde";
import { invitationsEnAttente } from "@/lib/admin/invitations";
import { listerRoles, rolesDExternes } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import { pret } from "@/lib/base";
import { OngletsEquipe } from "../onglets";
import { Roles, type RoleVu } from "./roles";

// Les rôles : les droits cochés par groupe, le nombre de membres ; créer, modifier, retirer ce que la non-escalade permet.
export default async function PageRoles() {
  const a = await gardePage("equipe.gerer");
  const db = await pret();
  const nommes = new Set((await invitationsEnAttente(db)).map((i) => i.role));
  const dExternes = a.superadmin ? new Set<string>() : await rolesDExternes(db); // comme roleAEcrire
  const roles: RoleVu[] = (await listerRoles(db)).map((r) => {
    const modifiable = !r.systeme && peutEcrireRole(a, r.droits, r.id) && !dExternes.has(r.id);
    return {
      id: r.id,
      nom: r.nom,
      description: r.description,
      droits: r.droits,
      systeme: r.systeme,
      membres: r.membres,
      modifiable,
      retirable: modifiable && r.membres === 0 && !nommes.has(r.id),
    };
  });
  return (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{TA.equipe}</h1>
      <OngletsEquipe actif="/admin/equipe/roles" />
      <Roles roles={roles} peutCreer={peutEcrireRole(a, [], null)} permis={DROITS.filter((d) => a.droits.has(d))} />
    </>
  );
}

export const instant = false;
