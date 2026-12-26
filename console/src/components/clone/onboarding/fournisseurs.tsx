import { LogoFournisseur } from "@/components/connexion/fournisseurs";
import type { Fournisseur } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { Bouton, Fa } from "./coquille";

/** Un bouton de la grille : un fournisseur, ou la clé d'accès (la connexion seulement). */
export type Depart = Fournisseur | "cle";

/**
 * Les boutons des fournisseurs (pré-production, .fourn), à l'inscription et à la connexion : deux par ligne, le dernier sur
 * toute la largeur quand ils sont en nombre impair ; le logo officiel en couleurs et le nom. `cle` : la clé d'accès, en
 * dernier. Le bouton cliqué montre le mouvement (.mvt) à la place de son logo et de son nom, qu'il garde pour les lecteurs
 * d'écran ; un départ à la fois. Le bouton d'un retour en erreur porte un contour rouge (.err).
 */
export function Fournisseurs({ fournisseurs, part, enErreur, partir, cle }: {
  fournisseurs: Fournisseur[];
  part: Depart | null;
  enErreur: Depart | null;
  partir: (f: Fournisseur) => void;
  cle?: () => void;
}) {
  const boutons: Depart[] = cle ? [...fournisseurs, "cle"] : fournisseurs;
  return (
    <div className="ob-fourn">
      {boutons.map((f, i) => {
        const nom = f === "cle" ? TC.premiereCle : TC.onboarding.fournisseurs[f];
        const classes = [boutons.length % 2 === 1 && i === boutons.length - 1 ? "ob-tout" : "", enErreur === f && part !== f ? "ob-err" : ""].filter(Boolean).join(" ");
        return (
          <Bouton key={f} second occupe={part === f} aria-label={part === f ? nom : undefined} className={classes || undefined} onClick={() => (f === "cle" ? cle?.() : partir(f))}>
            {part === f ? (
              <span className="ob-mvt" aria-hidden="true">
                <i />
              </span>
            ) : (
              <>
                {f === "cle" ? <Fa nom="cle" className="ob-cle" /> : <LogoFournisseur fournisseur={f} className="size-[18px] flex-none" />}
                {nom}
              </>
            )}
          </Bouton>
        );
      })}
    </div>
  );
}
