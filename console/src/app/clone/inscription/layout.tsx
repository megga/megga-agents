import { headers } from "next/headers";
import { connection } from "next/server";
import { PreuveCompte } from "@/components/admin/preuve-compte";
import { effacerCompteEnAttente, facteursDe, fournisseursActifs } from "@/lib/auth";
import { pret } from "@/lib/base";
import { courrielDe, etapeClone } from "@/lib/clone-garde";
import { ENTETE_ECRAN } from "@/lib/clone-premiers-pas";
import { contactSecurite } from "@/lib/courriel";
import { espaceDuCompte, ouvertureDuClone } from "@/lib/deux-espaces";
import { attenteDe, estFournisseur, purgerAuPassage } from "@/lib/fournisseurs";
import { paysTries } from "@/lib/pays-clone";
import { FormulaireClone } from "./formulaire";

// L'inscription d'un clone (lot C1.4b), dans la coquille de l'onboarding K (pré-production du 20.12.2026) : chaque temps a son
// adresse (page.tsx : /clone/inscription, /email le repli, /accords « Presque fini », /code), et le formulaire vit dans cette mise en page,
// qui reste d'un temps à l'autre (ses champs survivent au bouton Précédent et à la page relue). Un compte qui a déjà son clone
// va plus loin (la page le mène). Un compte né de Google, Microsoft ou Apple, pas encore fini, arrive à « Presque fini » avec
// son adresse et son prénom ; le client d'une entreprise qui ouvre son clone depuis son compte (lib/deux-espaces.ts) aussi, avec
// le code reçu à son adresse et, s'il a une clé d'accès ou l'application, « Confirmez votre identité » par l'une des deux. Les comptes pas finis depuis 24 heures partent au passage, ici et à la connexion
// (lib/fournisseurs.ts). Le code du lien d'un parrain (?parrain=CODE, docs/parrainage.md) part avec l'inscription, sans champ :
// le formulaire le garde le temps de l'aller-retour chez le fournisseur.
export default async function InscriptionMiseEnPage({ children }: LayoutProps<"/clone/inscription">) {
  const e = await etapeClone();
  if (e.etape === "pret" || e.etape === "a-proteger") return children;
  const adresse = (await headers()).get(ENTETE_ECRAN);
  const b = await pret();
  await connection(); // à la requête seulement : la purge se compare à l'heure du moment
  await purgerAuPassage(b, (u) => effacerCompteEnAttente(b, u, { purge: true }));
  // Le compte d'une entreprise d'abord : jamais l'état fournisseur (« Changer de compte », qui efface) pour lui.
  const ouverture = e.etape === "sans-clone" ? await ouvertureDuClone() : null;
  if (ouverture) {
    const [facteurs, espace] = await Promise.all([facteursDe(b, ouverture.utilisateur), espaceDuCompte().catch(() => null)]);
    return (
      <>
        {children}
        <PreuveCompte key={`entreprise-${ouverture.utilisateur}`} facteurs={facteurs} prouveJusqua={null} secours={false}>
          <FormulaireClone pays={paysTries()} adresse={adresse} compte={{ ...ouverture, fournisseur: null, entreprise: { espace } }} />
        </PreuveCompte>
      </>
    );
  }
  const attente = e.etape === "sans-clone" ? await attenteDe(b, e.utilisateur) : null;
  if (attente && e.etape === "sans-clone") {
    const nom = (await b.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', e.utilisateur))?.name ?? "";
    // Le prénom proposé : le premier mot du nom donné par le fournisseur, s'il est fait de lettres.
    const prenom = /^[\p{L}][\p{L}'-]{0,39}$/u.test(nom.trim().split(/\s+/)[0] ?? "") ? nom.trim().split(/\s+/)[0] : "";
    const compte = { utilisateur: e.utilisateur, courriel: await courrielDe(b, e.utilisateur), fournisseur: estFournisseur(attente.fournisseur) ? attente.fournisseur : null, prenom, garantie: attente.garantie };
    return (
      <>
        {children}
        <FormulaireClone key={`attente-${e.utilisateur}`} pays={paysTries()} adresse={adresse} compte={compte} />
      </>
    );
  }
  return (
    <>
      {children}
      <FormulaireClone key="libre" pays={paysTries()} adresse={adresse} fournisseurs={e.etape === "sans-session" ? fournisseursActifs() : []} contact={contactSecurite() ?? ""} />
    </>
  );
}

// Propre à chaque visiteur : rendue à la demande, après la vérification de la session.
export const instant = false;
