"use client";

import { Bell, CreditCard, Gift, History, House, MessagesSquare, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { RailEntrees } from "@/components/admin/rail";
import { TA } from "@/lib/admin/textes";
import { cheminEspace, entreeActive, entreesEspace, lienDuCompte, type Ecran } from "@/lib/espace";
import { T } from "@/lib/textes";
import { Compte } from "./compte";

// Le menu de l'espace du client (lot E4.1) : le cadre du rail de l'admin (RailEntrees), le nom de l'entreprise en titre, les
// écrans livrés (lib/espace.ts), le menu du compte en bas (Mon compte pour le client) ; un membre de l'équipe de MEGGA y
// retrouve l'administration.

const ICONES: Record<Ecran, LucideIcon> = { accueil: House, conversations: MessagesSquare, alertes: Bell, reglages: SlidersHorizontal, versions: History, abonnement: CreditCard, parrainage: Gift };

export function RailEspace({ client, entreprise, nom, image, megga, clone = false, monCompte }: {
  client: string;
  entreprise: string;
  nom: string;
  image: string | null;
  /** Un membre de l'équipe de MEGGA, pas un compte du client : son menu du compte mène à l'administration. */
  megga: boolean;
  /** Le compte a son clone, ou peut l'ouvrir d'ici (lib/deux-espaces.ts) : le menu du compte y mène. */
  clone?: boolean;
  /** Où mène « Mon compte », s'il n'est pas dans l'espace : les Réglages du clone, pour un compte qui a le sien. */
  monCompte?: string;
}) {
  const chemin = usePathname();
  return (
    <RailEntrees
      aria={T.espace}
      titre={entreprise}
      entrees={entreesEspace(client, megga).map((e) => ({ href: e.href, texte: e.texte, Icone: ICONES[e.ecran], on: entreeActive(chemin, e.ecran, e.href) }))}
      compte={<Compte entreprise={nom} image={image} lien={lienDuCompte(megga, clone, TA.administration)}
        monCompte={megga ? undefined : (monCompte ?? `${cheminEspace(client)}/compte`)} />}
    />
  );
}
