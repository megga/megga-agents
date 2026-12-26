"use client";

import { Bell, CreditCard, Gift, History, House, KeyRound, LayoutGrid, MessagesSquare, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { RailEntrees } from "@/components/admin/rail";
import { TA } from "@/lib/admin/textes";
import { cheminEspace, CHOIX_ESPACE, entreeActive, entreesEspace, lienDuCompte, type CloneDuCompte, type Ecran } from "@/lib/espace";
import { T } from "@/lib/textes";
import { Compte } from "./compte";

// Le menu de l'espace du client (lot E4.1) : le cadre du rail de l'admin (RailEntrees), le nom de l'entreprise en titre, les
// écrans livrés (lib/espace.ts), le menu du compte en bas (Mon compte et Aide pour le client) ; un membre de l'équipe de MEGGA y
// retrouve l'administration.

const ICONES: Record<Ecran, LucideIcon> = { accueil: House, conversations: MessagesSquare, alertes: Bell, reglages: SlidersHorizontal, applications: LayoutGrid, versions: History, abonnement: CreditCard, parrainage: Gift, cles: KeyRound };

export function RailEspace({ client, entreprise, nom, image, megga, clone = null, plusieurs = false }: {
  client: string;
  entreprise: string;
  nom: string;
  image: string | null;
  /** Un membre de l'équipe de MEGGA, pas un compte du client : son menu du compte mène à l'administration. */
  megga: boolean;
  /** Son clone, ouvert ou à ouvrir (lib/deux-espaces.ts) : le menu du compte y mène. */
  clone?: CloneDuCompte;
  /** Un client de plusieurs entreprises : le menu du compte mène à la page où il en choisit une autre. */
  plusieurs?: boolean;
}) {
  const chemin = usePathname();
  return (
    <RailEntrees
      aria={T.espace}
      titre={entreprise}
      entrees={entreesEspace(client, megga).map((e) => ({ href: e.href, texte: e.texte, Icone: ICONES[e.ecran], on: entreeActive(chemin, e.ecran, e.href) }))}
      compte={<Compte entreprise={nom} image={image} lien={lienDuCompte(megga, clone, TA.administration)} choix={plusieurs ? CHOIX_ESPACE : undefined}
        monCompte={megga ? undefined : `${cheminEspace(client)}/compte`} aide={megga ? undefined : `${cheminEspace(client)}/aide`} />}
    />
  );
}
