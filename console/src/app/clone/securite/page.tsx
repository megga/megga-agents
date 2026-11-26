import { redirect } from "next/navigation";
import { CarteClone } from "@/components/clone/carte";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { DoubleAuthentification } from "@/components/admin/double-authentification";
import { ClesAcces } from "@/components/compte/cles-acces";
import { clesDe, facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { etapeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { PremiereFois } from "./premiere-fois";

// La sécurité d'un clone : ses clés d'accès (la connexion préférée) et sa double authentification. Juste après l'inscription,
// sans l'une ni l'autre, la carte les propose, la clé d'abord ; facultatives, on peut passer (décision de Julien du
// 22.11.2026). Dès qu'il en a une, l'écran les gère toutes les deux. Un engagement au plancher demande l'une ou l'autre
// (décision de Thomas du 26.11.2026).
export default async function PageSecuriteClone() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const db = await pret();
  const facteurs = await facteursDe(db, e.utilisateur);
  if (!facteurs.cle && !facteurs.code)
    return (
      <CarteClone titre={TC.securite}>
        <PremiereFois />
      </CarteClone>
    );
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.securite} />
      <CorpsEcran>
        <ClesAcces cles={await clesDe(db, e.utilisateur)} facteurs={facteurs} />
        <DoubleAuthentification active={facteurs.code} facteurs={facteurs} />
      </CorpsEcran>
    </main>
  );
}

export const instant = false;
