import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { CARTE as cadre, TITRE_BLOC as titreBloc } from "@/components/clone/styles";
import { appareilsDe } from "@/lib/admin/compte";
import { TA } from "@/lib/admin/textes";
import { facteursDe, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { auClone } from "@/lib/clone";
import { gardeClone } from "@/lib/clone-garde";
import { aUnMotDePasse } from "@/lib/fournisseurs";
import { navigateurDe } from "@/lib/navigateur";
import { TC } from "@/lib/textes-clone";
import { AppareilsClone } from "./appareils";

// Activité et appareils (docs/clone-agent/24, étapes 1 et 3) : les appareils connectés, avec leur ville (vue par Cloudflare,
// gardée avec la session) ; déconnecter chacun des autres, ou tous, et « Ce n'était pas moi », suivi du changement de mot de
// passe, ou de sa création pour un compte né de Google, Microsoft ou Apple qui n'en a pas (lot 4 de l'audit, B4) ; puis
// l'activité récente, que l'instance du titulaire garde (GET /activite). Si la porte ne répond pas, les appareils restent,
// l'activité le dit.

type Activite = { le: string; genre: string; appareil: string | null; ville: string | null };

export default async function PageActivite() {
  const e = await gardeClone();
  const db = await pret();
  const s = await session();
  const appareils = await appareilsDe(db, e.utilisateur, s?.session.id ?? null);
  const villes = new Map(
    (await db.tous<{ id: string; ville: string | null }>('SELECT id, ville FROM session WHERE "userId" = ?', e.utilisateur)).map((l) => [l.id, l.ville]),
  );
  const activite = await auClone<Activite[]>(e.lien.titulaire, "/activite").catch(() => null);
  return (
    <>
      <EnTeteEcran titre={TC.activiteTitre} retour={{ href: "/clone/securite", nom: TC.securite }} />
      <CorpsEcran>
        <AppareilsClone
          facteurs={await facteursDe(db, e.utilisateur)}
          motDePasse={await aUnMotDePasse(db, e.utilisateur)}
          appareils={appareils.map((a) => ({ id: a.id, nom: navigateurDe(a.agent), ville: villes.get(a.id) ?? null, depuis: TA.instant(a.ouverteLe), courant: a.courant }))}
        />
        <section className={cadre} data-testid="activite-recente">
          <h2 className={titreBloc}>{TC.activiteRecente}</h2>
          {activite === null ? (
            <p className="m-0 text-[14px] text-muted-ink">{TC.activiteIndisponible}</p>
          ) : activite.length === 0 ? (
            <p className="m-0 text-[14px] text-muted-ink">{TC.activiteVide}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {activite.slice(0, 100).map((a, i) => (
                <li key={`${a.le}-${i}`} className="flex flex-col gap-0.5 rounded-xl px-3.5 py-2.5">
                  <b className="text-[14.5px] font-medium">{TC.activiteGenres[a.genre] ?? TC.activiteAutre}</b>
                  <span className="text-[13px] text-muted-ink">
                    {[TA.instant(a.le), a.appareil, a.ville ? TC.presDe(a.ville) : null].filter(Boolean).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </CorpsEcran>
    </>
  );
}

export const instant = false;
