import { redirect } from "next/navigation";
import { estAnnulation, messageErreur } from "@/app/connexion/erreurs";
import { CarteClone } from "@/components/clone/carte";
import { fournisseursActifs } from "@/lib/auth";
import { pret } from "@/lib/base";
import { effacerCompte } from "@/lib/clone";
import { courrielDe, etapeClone } from "@/lib/clone-garde";
import { attenteDe, estFournisseur, purgerAttentes } from "@/lib/fournisseurs";
import { paysTries } from "@/lib/pays-clone";
import { FormulaireClone } from "./formulaire";

// L'inscription d'un clone (lot C1.4b), sur l'espace client (app.megga.ai). Un compte qui a déjà son clone va plus loin. Un
// compte né de Google, Microsoft ou Apple, pas encore fini, arrive à « Presque fini » avec son adresse et son prénom.
// Les comptes pas finis depuis 24 heures partent ici (lib/fournisseurs.ts).
export default async function PageInscriptionClone({ searchParams }: PageProps<"/clone/inscription">) {
  const { error } = await searchParams;
  // Au retour d'un fournisseur : une phrase pour le code de l'erreur, jamais le texte reçu ; rien pour une connexion annulée.
  const erreur = typeof error === "string" && error && !estAnnulation(error) ? messageErreur(error) : null;
  const e = await etapeClone();
  if (e.etape === "pret") redirect("/clone");
  const b = await pret();
  await purgerAttentes(b, (u) => effacerCompte(b, u)).catch(() => console.error("comptes pas finis : purge en panne"));
  const attente = e.etape === "sans-clone" ? await attenteDe(b, e.utilisateur) : null;
  if (attente && e.etape === "sans-clone") {
    const nom = (await b.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', e.utilisateur))?.name ?? "";
    // Le prénom proposé : le premier mot du nom donné par le fournisseur, s'il est fait de lettres.
    const prenom = /^[\p{L}][\p{L}'-]{0,39}$/u.test(nom.trim().split(/\s+/)[0] ?? "") ? nom.trim().split(/\s+/)[0] : "";
    const compte = { courriel: await courrielDe(b, e.utilisateur), fournisseur: estFournisseur(attente.fournisseur) ? attente.fournisseur : null, prenom, garantie: attente.garantie };
    return (
      <CarteClone>
        <FormulaireClone key="attente" pays={paysTries()} compte={compte} />
      </CarteClone>
    );
  }
  return (
    <CarteClone>
      <FormulaireClone key="libre" pays={paysTries()} fournisseurs={e.etape === "sans-session" ? fournisseursActifs() : []} erreur={erreur} />
    </CarteClone>
  );
}

export const instant = false;
