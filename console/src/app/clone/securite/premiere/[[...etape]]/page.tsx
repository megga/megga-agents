import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { TS } from "@/lib/admin/textes-securite";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { facteurExige } from "@/lib/clone";
import { etapeClone, PAGE_SECURITE } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { vueDe } from "../adresses";

// Une adresse par temps de l'étape de sécurité (adresses.ts) : l'écran vit dans la mise en page (layout.tsx). La page refuse une
// adresse inconnue et mène plus loin un compte qui n'a rien à faire ici. Un compte qui a déjà un facteur va à Sécurité ; un
// clone d'entreprise dont la session vient de donner le sien (ou rouvert, déjà donné) va à son clone, qui mène à l'onboarding
// tant qu'il n'est pas fini. ?parrainage=ignore (docs/parrainage.md) : le code de parrainage n'a pas été reconnu, l'écran le dit.

/** Le nom de l'onglet avant l'écran, qui le tient ensuite. */
export async function generateMetadata(): Promise<Metadata> {
  const e = await etapeClone();
  return { title: { absolute: TC.onboarding.titreOnglet(e.etape === "a-proteger" && e.manque === "preuve" ? TS.preuveTitre : TC.onboarding.listeK[1]) } };
}

export default async function PageEtapeSecurite({ params }: PageProps<"/clone/securite/premiere/[[...etape]]">) {
  const { etape } = await params;
  if (!vueDe([PAGE_SECURITE, ...(etape ?? [])].join("/"))) notFound();
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  if (e.etape === "a-proteger") return null;
  const b = await pret();
  const facteurs = await facteursDe(b, e.utilisateur);
  if (facteurs.cle || facteurs.code) redirect((await facteurExige(b, e.utilisateur)) ? "/clone" : "/clone/securite");
  return null;
}

export const instant = false;
