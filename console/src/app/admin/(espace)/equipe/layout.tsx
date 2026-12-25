import { gardePage } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { pret } from "@/lib/base";
import { EcranEquipe, PrechargeEquipe } from "./cadre";
import { lireEquipe } from "./donnees";

// L'Équipe (toile Console MEGGA, Equipe.dc.html), equipe.gerer : le tableau (membres, invitations, rôles) et, quand l'adresse
// nomme une ligne (/admin/equipe/membres/<id>, /invitations/<id>, /roles/<id>), sa fiche glissée à droite. Le navigateur ne
// reçoit que ce que le tableau montre et les gestes que la bibliothèque laissera passer (donnees.ts).
// Le préchargement de la barre ne voit que ce qui se rend avant la garde : PrechargeEquipe y fait venir le code de l'écran, rien d'autre.
// La garde et les données restent dans EquipeGardee, rendu à chaque requête (gardePage revérifie la session et le droit).
export default function ListeEquipe({ children }: LayoutProps<"/admin/equipe">) {
  return (
    <>
      <PrechargeEquipe />
      <EquipeGardee>{children}</EquipeGardee>
    </>
  );
}

async function EquipeGardee({ children }: { children: React.ReactNode }) {
  const a = await gardePage("equipe.gerer");
  const e = await lireEquipe(await pret(), a);
  return (
    <EcranEquipe
      membres={e.membres.map((m) => ({
        id: m.utilisateur,
        nom: m.nom,
        courriel: m.courriel,
        role: m.role,
        roleNom: m.roleNom,
        vu: m.derniereConnexion,
        double: m.double,
        soi: m.soi,
        modifiable: m.modifiable,
      }))}
      invitations={e.invitations.map((i) => ({ id: i.id, courriel: i.courriel, roleNom: i.roleNom, envoyee: i.envoyee, valable: i.valableJour, expiree: i.expiree, retirable: i.retirable }))}
      roles={e.roles.map((r) => ({
        id: r.id,
        nom: r.nom,
        description: r.description,
        sous: r.membres ? TA.nombreMembres(r.membres) : r.systeme ? TA.roleFixeMarque : TA.aucunMembre,
        membres: r.membres,
        modifiable: r.modifiable,
        retirable: r.retirable,
      }))}
      inviter={{ roles: e.donnables, defaut: e.defaut, pourExterne: e.pourExterne, defautExterne: e.defautExterne, tousPermis: e.tousPermis, externePermis: e.externePermis }}
      peutCreerRole={e.peutCreerRole}
    >
      {children}
    </EcranEquipe>
  );
}

export const instant = false;
