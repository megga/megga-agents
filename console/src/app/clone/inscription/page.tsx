import { redirect } from "next/navigation";
import { connection } from "next/server";
import { estAnnulation, messageErreur } from "@/app/connexion/erreurs";
import { effacerCompteEnAttente, fournisseursActifs } from "@/lib/auth";
import { pret } from "@/lib/base";
import { courrielDe, etapeClone } from "@/lib/clone-garde";
import { contactSecurite } from "@/lib/courriel";
import { attenteDe, estFournisseur, purgerAuPassage } from "@/lib/fournisseurs";
import { normaliserCode } from "@/lib/parrainage";
import { offreVoulue } from "@/lib/clone-paiement";
import { GarderOffreVoulue } from "./offre-voulue";
import { drapeau } from "@/lib/admin/drapeaux";
import { paysTries } from "@/lib/pays-clone";
import { FormulaireClone } from "./formulaire";

// L'inscription d'un clone (lot C1.4b), sur l'espace client (app.megga.ai), dans la nouvelle DA (formulaire.tsx : chaque temps
// a sa scène de la toile). Un compte qui a déjà son clone va plus loin. Un
// compte né de Google, Microsoft ou Apple, pas encore fini, arrive à « Presque fini » avec son adresse et son prénom.
// Les comptes pas finis depuis 24 heures partent au passage, ici et à la connexion (lib/fournisseurs.ts). Le lien d'un parrain
// (?parrain=CODE, docs/parrainage.md) préremplit le code de parrainage de « Presque fini », que le formulaire garde.
// Chaque pays avec l'adresse de son drapeau rond (maquette connexion, .drap), lue ici : drapeaux.ts reste côté serveur.
const paysVus = () => paysTries().map((p) => ({ ...p, drap: drapeau(p.code) }));

export default async function PageInscriptionClone({ searchParams }: PageProps<"/clone/inscription">) {
  const { error, parrain: p, offre, rythme } = await searchParams;
  // L'offre venue du site (lot 3 de l'audit), gardée dans le navigateur pour « Votre essai ».
  const voulue = <GarderOffreVoulue offre={typeof offre === "string" ? offre : undefined} rythme={typeof rythme === "string" ? rythme : undefined} />;
  const parrain = normaliserCode(Array.isArray(p) ? p[0] : p);
  // Au retour d'un fournisseur : une phrase pour le code de l'erreur, jamais le texte reçu ; rien pour une connexion annulée.
  const erreur = typeof error === "string" && error && !estAnnulation(error) ? messageErreur(error) : null;
  const e = await etapeClone();
  // Un compte qui a déjà son clone : l'offre venue du site va jusqu'à « Votre essai » (qui mène plus loin s'il n'a rien à choisir).
  if (e.etape === "pret") {
    const v = offreVoulue({ offre, rythme });
    redirect(v ? `/clone/essai?offre=${v.offre}&rythme=${v.rythme}` : "/clone");
  }
  const b = await pret();
  await connection(); // à la requête seulement : la purge se compare à l'heure du moment
  await purgerAuPassage(b, (u) => effacerCompteEnAttente(b, u, { purge: true }));
  const attente = e.etape === "sans-clone" ? await attenteDe(b, e.utilisateur) : null;
  if (attente && e.etape === "sans-clone") {
    const nom = (await b.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', e.utilisateur))?.name ?? "";
    // Le prénom proposé : le premier mot du nom donné par le fournisseur, s'il est fait de lettres.
    const prenom = /^[\p{L}][\p{L}'-]{0,39}$/u.test(nom.trim().split(/\s+/)[0] ?? "") ? nom.trim().split(/\s+/)[0] : "";
    const compte = { courriel: await courrielDe(b, e.utilisateur), fournisseur: estFournisseur(attente.fournisseur) ? attente.fournisseur : null, prenom, garantie: attente.garantie };
    return (
      <>
        {voulue}
        <FormulaireClone key="attente" pays={paysVus()} compte={compte} parrain={parrain} />
      </>
    );
  }
  return (
    <>
      {voulue}
      <FormulaireClone key="libre" pays={paysVus()} fournisseurs={e.etape === "sans-session" ? fournisseursActifs() : []} erreur={erreur} parrain={parrain} contact={contactSecurite() ?? ""} />
    </>
  );
}

export const instant = false;
