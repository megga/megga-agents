import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { pret } from "@/lib/base";
import { etapeClone, PAGE_SECURITE } from "@/lib/clone-garde";
import { ouvertureDuClone } from "@/lib/deux-espaces";
import { attenteDe } from "@/lib/fournisseurs";
import { offreVoulue } from "@/lib/clone-paiement";
import { ENTETE_ECRAN, lireAdresse } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { GarderOffreVoulue } from "./offre-voulue";

// Une adresse par temps de l'inscription (/clone/inscription, /email, /accords, /code), que le proxy ramène toutes à cette page
// (proxy.ts) : le formulaire vit dans la mise en page (layout.tsx). La page refuse une adresse inconnue, mène plus loin un
// compte qui a déjà son clone, et garde l'offre venue du site (lot 3 de l'audit) dans le navigateur pour « Votre essai ».

const BASE = "/clone/inscription";
const ADRESSES = [BASE, `${BASE}/email`, `${BASE}/accords`, `${BASE}/code`];
const adresseDemandee = async () => lireAdresse((await headers()).get(ENTETE_ECRAN));

/**
 * Le nom de l'onglet : l'étape de la liste, comme le formulaire la place. Un compte né d'un fournisseur, pas encore fini, ou
 * celui d'une entreprise qui ouvre son clone, est à « Vos accords » ; sinon le code est « Votre e-mail » (le repli), le reste « Connexion ».
 */
export async function generateMetadata(): Promise<Metadata> {
  const e = await etapeClone();
  const compte = e.etape === "sans-clone" && ((await attenteDe(await pret(), e.utilisateur)) !== null || (await ouvertureDuClone()) !== null);
  const nom = compte ? TC.onboarding.listeK[1] : (await adresseDemandee()).chemin === `${BASE}/code` ? TC.onboarding.listeR[1] : TC.onboarding.listeK[0];
  return { title: { absolute: TC.onboarding.titreOnglet(nom) } };
}

export default async function PageInscriptionClone() {
  const { chemin, recherche } = await adresseDemandee();
  if (!ADRESSES.includes(chemin ?? BASE)) notFound();
  const offre = recherche.get("offre") ?? undefined;
  const rythme = recherche.get("rythme") ?? undefined;
  const e = await etapeClone();
  // Un compte qui a déjà son clone : l'offre venue du site va jusqu'à « Votre essai » (qui mène plus loin s'il n'a rien à choisir).
  if (e.etape === "pret") {
    const v = offreVoulue({ offre, rythme });
    redirect(v ? `/clone/essai?offre=${v.offre}&rythme=${v.rythme}` : "/clone");
  }
  if (e.etape === "a-proteger") redirect(PAGE_SECURITE);
  return <GarderOffreVoulue offre={offre} rythme={rythme} />;
}

export const instant = false;
