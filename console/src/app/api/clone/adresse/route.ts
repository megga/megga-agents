import { origineAdmise } from "@/lib/admin/garde";
import { facteursDe } from "@/lib/auth";
import { parcoursAdresse } from "@/lib/adresse-parcours";
import { pret } from "@/lib/base";
import { changerCourrielALaPorte, cloneDe, revoquerClone, RefusPorte, themeCourrielDuTitulaire } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { sessionDuCompte } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { lienEspace } from "@/lib/courriel-modele";
import { recente } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Changer le courriel d'un clone (docs/clone-agent/24, décisions de Julien et de Thomas du 26.11.2026), geste par geste, par le
// parcours commun (lib/adresse-parcours.ts) :
// - « actuelle » : un code part à l'adresse actuelle. Un compte qui a une clé d'accès ou l'application donne d'abord sa preuve
//   d'identité (403 avec preuve: true) ; pour un compte sans l'une ni l'autre, ce code est la preuve.
// - « verifier-actuelle », « nouvelle », « verifier-nouvelle » : comme le parcours commun.
// - « confirmer » : la porte d'abord (l'annuaire, où l'adresse reste unique, puis l'instance), puis le compte ; si le compte
//   refuse, la porte reprend l'ancienne adresse. Puis les autres sessions se ferment, celles de la porte aussi ; un e-mail
//   prévient l'ancienne adresse (s-adresse), un autre la nouvelle (s-nouvelle).
// Le code perdu à l'ancienne adresse n'a pas de remplaçant : sans elle, le changement passe par MEGGA (décision de Thomas du
// 26.11.2026).

const refus = (statut: number, erreur: string) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

type Session = { user: { id: string; email: string }; session: { id: string; token: string; preuveLe?: unknown; forteLe?: unknown } };

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = (await sessionDuCompte(requete)) as Session | null;
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien) return refus(401, TC.erreurGenerale);
  const utilisateur = s.user.id;
  return parcoursAdresse({
    b,
    requete,
    session: s,
    corps: await jsonBorne(requete),
    // La preuve d'identité de moins de 10 minutes, pour un compte qui a une clé d'accès ou l'application (lib/preuve.ts).
    prouve: async () => {
      const f = await facteursDe(b, utilisateur);
      return (!f.cle && !f.code) || recente(s.session.preuveLe) || recente(s.session.forteLe);
    },
    // Le thème des e-mails du compte (2 secondes au plus, clair sinon).
    theme: () => themeCourrielDuTitulaire(lien.titulaire),
    ailleurs: {
      poser: async (nouvelle) => {
        try {
          await changerCourrielALaPorte(lien.titulaire, nouvelle);
          return null;
        } catch (e) {
          if (e instanceof RefusPorte && e.statut === 409) return refus(409, TC.adresseIndisponible);
          console.error("changement d'adresse à la porte :", e instanceof RefusPorte ? e.statut : "panne");
          return refus(503, TC.erreurGenerale);
        }
      },
      // Si la porte ne répond pas, c'est à reprendre à la main : le journal le dit.
      reprendre: (actuelle) => changerCourrielALaPorte(lien.titulaire, actuelle).catch(() => console.error("adresse à reprendre à la porte :", lien.titulaire)),
    },
    // Les sessions de la porte se ferment aussi ; l'activité le note.
    apres: async () => {
      await revoquerClone(b, utilisateur);
      await noterActivite(b, utilisateur, "courriel", contexteDe(requete.headers));
    },
    lien: lienEspace("/clone"),
  });
}
