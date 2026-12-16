import { Icone } from "@/components/admin/icones";
import { Onglets } from "@/components/admin/onglets";
import { peut, type Acces } from "@/lib/admin/acces";
import { courrielDuTitulaire, demandeDeRelance, ficheClone, type Fiche } from "@/lib/admin/clones";
import { etatDuClone, jour, lignesActivite, nomDuPays, nomForfait } from "@/lib/admin/clones-ecran";
import { gestesDuClone } from "@/lib/admin/comptes";
import { TA } from "@/lib/admin/textes";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { TKE } from "@/lib/admin/textes-clones-ecran";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";
import { supportDuTitulaire } from "@/lib/clone-support";
import { ArgentDuTitulaire } from "./argent";
import { TeteFiche } from "./fiche-tete";

// Le dossier d'un clone (toile, K-Suivi et K-Argent) : sa tête, puis deux onglets pour qui voit les coûts (couts.voir) : Suivi
// (le compte, l'activité du relevé, en nombres) et Forfait (les crédits du mois, l'abonnement, les factures). Lecture n'a que
// Suivi : la barre d'onglets ne paraît pas pour un seul. Jamais une conversation, un portrait ni le journal du titulaire.
// La porte muette ou le clone introuvable chez elle : la tête reste (l'identifiant pour titre), avec les gestes sur le compte,
// lus dans la base de la console seule (un compte à suspendre n'attend pas la porte).

export async function FicheClone({ id, a, onglet }: { id: string; a: Acces; onglet: string | null }) {
  const b = await pret();
  const gerer = peut(a, "clones.gerer");
  const [lu, courriel, support, compte] = await Promise.all([
    ficheClone(id).then(
      (f): { f: Fiche | null; souci: string | null } => ({ f, souci: null }),
      (e: unknown) => ({ f: null, souci: e instanceof Refus ? e.message : TCA.porteMuette }),
    ),
    courrielDuTitulaire(b, id),
    supportDuTitulaire(b, id),
    peut(a, "comptes.gerer") ? gestesDuClone(b, a, id) : Promise.resolve(null),
  ]);
  const { f, souci } = lu;
  // Une demande ne compte que pour un clone encore coupé (une relance faite mais dont la réponse s'est perdue la laisse).
  const d = gerer && f?.coupe ? await demandeDeRelance(b, id) : null;
  const qui = d && d.par !== a.utilisateur ? await b.un<{ name: string | null; email: string }>('SELECT name, email FROM "user" WHERE id = ?', d.par) : null;
  const argent = peut(a, "couts.voir");
  const ici = `/admin/clones?id=${encodeURIComponent(id)}`;
  const vue = argent && onglet === "forfait" ? "forfait" : "suivi";
  const activite = f ? lignesActivite(f.releve) : [];
  return (
    <>
      <TeteFiche
        titulaire={id}
        courriel={courriel}
        pays={f ? nomDuPays(f.pays) : null}
        forfait={f ? nomForfait(f.offre) : null}
        etat={f ? etatDuClone(f.coupe, f.vu_le) : null}
        relance={d ? { qui: d.par === a.utilisateur ? TCA.vous : qui?.name || qui?.email || d.par, parMoi: d.par === a.utilisateur } : null}
        gerer={gerer}
        compte={compte && { id: compte.id, suspendu: compte.suspendu, sessions: compte.sessions, deuxFacteurs: compte.deuxFacteurs, main: compte.main, supprimer: compte.supprimer }}
      />
      {f && argent && (
        <div className="kk-onglets">
          <Onglets nom={TKE.dossier} onglets={[{ href: ici, texte: TAC.suivi }, { href: `${ici}&onglet=forfait`, texte: TA.forfait }]} actif={vue === "forfait" ? `${ici}&onglet=forfait` : ici} />
        </div>
      )}
      <div className="kk-dcorps">
        {!f ? (
          <p className="ko-texte-2">{souci ?? TCA.introuvable}</p>
        ) : vue === "forfait" ? (
          <ArgentDuTitulaire titulaire={id} nom={courriel ?? id} a={a} />
        ) : (
          <div className="ko-deux ko-entre">
            <div className="ko-panneau">
              <span className="ko-et kk-ei">
                <Icone nom="utilisateur" className="ko-ic" />
                {TA.compte}
              </span>
              <div className="ko-kv">
                <span>{TCA.inscritLe}</span>
                <b>{TA.instant(f.inscrit_le)}</b>
                <span>{TCA.vuLe}</span>
                <b>{f.vu_le ? jour(f.vu_le) : TCA.jamais}</b>
                {support && (
                  <>
                    <span>{TKE.codeSupport}</span>
                    <b className="mono" data-testid="identifiant-support">{support}</b>
                  </>
                )}
              </div>
            </div>
            <div className="ko-panneau">
              <span className="ko-et kk-ei">
                <Icone nom="activite" className="ko-ic" />
                {TKE.activite}
              </span>
              {activite.length ? (
                <div className="ko-kv">
                  {activite.map((r) => [<span key={r.nom + "n"}>{r.nom}</span>, <b key={r.nom + "v"}>{r.val}</b>])}
                </div>
              ) : (
                <p className="ko-texte-2">{TCA.releveVide}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
