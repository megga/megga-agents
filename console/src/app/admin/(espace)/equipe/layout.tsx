import { gardePage } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { pret } from "@/lib/base";
import { CadreEquipe } from "./cadre";
import { lireEquipe } from "./donnees";

// L'Équipe en Dossiers (toile Console MEGGA, C-Equipe, lot D4), equipe.gerer : la liste (membres, invitations, rôles) et le
// dossier choisi (/admin/equipe/membres/<id>, /invitations/<id>, /roles/<id>). Sans élément dans l'adresse, son propre
// dossier s'ouvre à côté sur un grand cadre (page.tsx) ; sur un petit, la liste seule.
export default async function ListeEquipe({ children }: LayoutProps<"/admin/equipe">) {
  const a = await gardePage("equipe.gerer");
  const e = await lireEquipe(await pret(), a);
  return (
    <CadreEquipe
      membres={e.membres.map((m) => ({ id: m.utilisateur, nom: m.nom || m.courriel, sous: m.roleNom, image: m.image }))}
      invitations={e.invitations.map((i) => ({ id: i.id, nom: i.courriel, sous: TA.invitationPourJusqua(i.roleNom, i.valableJour.slice(0, 5)) }))}
      roles={e.roles.map((r) => ({ id: r.id, nom: r.nom, sous: r.membres ? TA.nombreMembres(r.membres) : r.systeme ? TA.roleFixeMarque : TA.aucunMembre }))}
      soi={a.utilisateur}
      inviter={{ roles: e.donnables, defaut: e.defaut, tousPermis: e.tousPermis, externePermis: e.externePermis }}
      peutCreerRole={e.peutCreerRole}
    >
      {children}
    </CadreEquipe>
  );
}

export const instant = false;
