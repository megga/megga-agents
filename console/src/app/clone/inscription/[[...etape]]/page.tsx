import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { pret } from "@/lib/base";
import { etapeClone, PAGE_SECURITE } from "@/lib/clone-garde";
import { ouvertureDuClone } from "@/lib/deux-espaces";
import { attenteDe } from "@/lib/fournisseurs";
import { offreVoulue } from "@/lib/clone-paiement";
import { TC } from "@/lib/textes-clone";
import { GarderOffreVoulue } from "../offre-voulue";

// Une adresse par temps de l'inscription (/clone/inscription, /email, /accords, /code) : le formulaire vit dans la mise en page
// (layout.tsx). La page refuse une adresse inconnue, mène plus loin un compte qui a déjà son clone, et garde l'offre venue du
// site (lot 3 de l'audit) dans le navigateur pour « Votre essai ».

const VUES = ["email", "accords", "code"];

/**
 * Le nom de l'onglet : l'étape de la liste, comme le formulaire la place. Un compte né d'un fournisseur, pas encore fini, ou
 * celui d'une entreprise qui ouvre son clone, est à « Vos accords » ; sinon le code est « Votre e-mail » (le repli), le reste « Connexion ».
 */
export async function generateMetadata({ params }: PageProps<"/clone/inscription/[[...etape]]">): Promise<Metadata> {
  const { etape } = await params;
  const e = await etapeClone();
  const compte = e.etape === "sans-clone" && ((await attenteDe(await pret(), e.utilisateur)) !== null || (await ouvertureDuClone()) !== null);
  const nom = compte ? TC.onboarding.listeK[1] : etape?.[0] === "code" ? TC.onboarding.listeR[1] : TC.onboarding.listeK[0];
  return { title: { absolute: TC.onboarding.titreOnglet(nom) } };
}

export default async function PageInscriptionClone({ params, searchParams }: PageProps<"/clone/inscription/[[...etape]]">) {
  const { etape } = await params;
  if (etape && (etape.length > 1 || !VUES.includes(etape[0]))) notFound();
  const { offre, rythme } = await searchParams;
  const e = await etapeClone();
  // Un compte qui a déjà son clone : l'offre venue du site va jusqu'à « Votre essai » (qui mène plus loin s'il n'a rien à choisir).
  if (e.etape === "pret") {
    const v = offreVoulue({ offre, rythme });
    redirect(v ? `/clone/essai?offre=${v.offre}&rythme=${v.rythme}` : "/clone");
  }
  if (e.etape === "a-proteger") redirect(PAGE_SECURITE);
  return <GarderOffreVoulue offre={typeof offre === "string" ? offre : undefined} rythme={typeof rythme === "string" ? rythme : undefined} />;
}

export const instant = false;
