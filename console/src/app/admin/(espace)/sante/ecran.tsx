"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ERREUR_TEXTE } from "@/components/admin/erreurs";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { NotesDossier, useNote } from "@/components/admin/note";
import { BOUTON, BOUTON2 } from "@/components/admin/pieces";
import type { BriqueSante, Gravite, NomBrique, PointSante } from "@/lib/admin/sante";
import type { VueSolde } from "@/lib/admin/soldes-vue";
import { TV } from "@/lib/admin/textes-vue";
import { Soldes } from "./soldes";

// Santé (toile Console MEGGA, Sante.dc.html) : une ligne par brique, la plus mal en point ouverte d'abord ; ses points se
// déplient, le premier ouvert, cinq d'abord puis « Voir les N autres ». La fiche d'un point : ce qui se passe et son seuil,
// le lien vers son dossier (ou le Journal), ce qui est déjà fait, ce qui vient ensuite. Un point suivi par une règle d'alerte
// peut la mettre en pause (alertes.regler sur un périmètre complet) : la question dans la fiche, puis le toast qui l'annule.

/** Le même jeu que la carte d'Entreprises (toile) ; aucune icône pour « Fonctionne ». */
const ICONES: Record<Gravite, NomIcone> = { panne: "cercleCroix", silence: "commentaireBarre", ecart: "comparer", souci: "tendanceBaisse" };
const TEINTES = ["--c-hb-violet", "--c-hb-turquoise", "--c-hb-orange", "--bleu", "--c-hb-mauve", "--c-hb-rouge"];
const PAR_PAGE = 5;

/** Les initiales d'un nom, comme la toile : la première et la dernière lettre des mots qui comptent, ou les deux premières. */
export function initiales(nom: string): string {
  const mots = nom.split("@")[0].split(/[\s.\-]+/).filter((x) => x && !/^(le|la|les|du|des|de|d’|d')$/i.test(x));
  const brut = mots.length > 1 ? mots[0][0] + mots[mots.length - 1][0] : (mots[0] || "?").slice(0, 2);
  return brut.toUpperCase().slice(0, 2);
}

/** La couleur du rond d'un nom, toujours la même pour lui (toile). */
export function teinte(nom: string): string {
  return `var(${TEINTES[[...nom].reduce((s, c) => s + c.charCodeAt(0), 0) % TEINTES.length]})`;
}

function Etat({ gravite, texte, nombre, classe }: { gravite: Gravite | null; texte: string; nombre?: number; classe: "sl-et" | "sl-e" }) {
  return (
    <span className={`${classe} ${gravite ?? "bon"}`}>
      {gravite && <Icone nom={ICONES[gravite]} className="size-3.5" />}
      {texte}
      {nombre !== undefined && nombre > 1 && <span className="sl-nb">{TV.nombrePoints(nombre)}</span>}
    </span>
  );
}

/** soldes : les soldes des fournisseurs, sous la phrase et avant les briques (null : ils ne sont pas montrés, hors d'un périmètre complet). */
export function EcranSante({ soldes, recharge, ...briques }: { briques: BriqueSante[]; ouverte: NomBrique | null; pause: boolean; soldes: VueSolde[] | null; recharge: boolean }) {
  return (
    <NotesDossier>
      {soldes && <Soldes vues={soldes} peutRecharger={recharge} />}
      <Briques {...briques} />
    </NotesDossier>
  );
}

function Briques({ briques, ouverte, pause }: { briques: BriqueSante[]; ouverte: NomBrique | null; pause: boolean }) {
  const [sel, setSel] = useState<NomBrique | null>(ouverte);
  const [pt, setPt] = useState<string | null>(null);
  const [plus, setPlus] = useState(false);
  return (
    <>
      {briques.map((b) => {
        const ouvert = sel === b.nom;
        const vus = plus ? b.points : b.points.slice(0, PAR_PAGE);
        const etat = b.gravite ? TV.gravites[b.gravite] : TV.fonctionne;
        return (
          <div key={b.nom}>
            <button
              type="button"
              className="sl-l"
              aria-expanded={ouvert}
              onClick={() => {
                setSel(ouvert ? null : b.nom);
                setPt(null);
                setPlus(false);
              }}
            >
              <b>{TV.briques[b.nom]}</b>
              <Etat gravite={b.gravite} texte={etat} nombre={b.points.length} classe="sl-et" />
            </button>
            {ouvert && (
              <div className="sl-det">
                {b.points.length === 0 && <p className="sl-rien">{TV.rienARegarder}</p>}
                {vus.map((p, i) => {
                  const montre = pt === null ? i === 0 : pt === p.cle;
                  return <Point key={p.cle} p={p} ouvert={montre} basculer={() => setPt(montre ? "" : p.cle)} pause={pause} />;
                })}
                {b.points.length > PAR_PAGE && (
                  <button type="button" className="sl-plus" onClick={() => setPlus(!plus)}>
                    {plus ? TV.reduire : TV.voirAutres(b.points.length - PAR_PAGE)}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function Point({ p, ouvert, basculer, pause }: { p: PointSante; ouvert: boolean; basculer: () => void; pause: boolean }) {
  return (
    <div>
      <button type="button" className="sl-p" aria-expanded={ouvert} onClick={basculer}>
        <span className="sl-n">
          <span className="sl-lg" style={{ background: teinte(p.nom) }} aria-hidden>
            {initiales(p.nom)}
          </span>
          <span className="sl-t">
            <b>{p.nom}</b>
            <span>{TV.types[p.type]}</span>
          </span>
        </span>
        <span className="sl-c">{p.cause}</span>
        <Etat gravite={p.gravite} texte={TV.gravites[p.gravite]} classe="sl-e" />
      </button>
      {ouvert && <Fiche p={p} pause={pause} />}
    </div>
  );
}

function Fiche({ p, pause }: { p: PointSante; pause: boolean }) {
  const dire = useNote();
  const router = useRouter();
  const [question, setQuestion] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const regle = p.regle;

  async function mettre(enPause: boolean): Promise<boolean> {
    if (!regle) return false;
    setEnvoi(true);
    setErreur(null);
    try {
      await envoyer("/api/admin/sante/pause", "POST", { regle: regle.id, pause: enPause });
      router.refresh();
      return true;
    } catch (e) {
      setErreur(refusDe(e).erreur);
      return false;
    } finally {
      setEnvoi(false);
    }
  }

  async function confirmer() {
    setQuestion(false);
    if (await mettre(true)) dire(TV.reglePause, () => void mettre(false));
  }

  return (
    <div className="sl-fiche">
      <p className="sl-q">{p.quoi}</p>
      <div className="sl-a">
        {question && regle ? (
          <>
            <span className="sl-conf">{TV.confirmerPause(p.nom)}</span>
            <button type="button" className={BOUTON2} onClick={() => setQuestion(false)}>
              {TV.annuler}
            </button>
            <button type="button" className={BOUTON} onClick={() => void confirmer()} disabled={envoi}>
              {TV.mettreEnPause}
            </button>
          </>
        ) : (
          <>
            {p.lien && (
              <Link href={p.lien.href} className={BOUTON2}>
                {p.lien.texte}
              </Link>
            )}
            {pause && regle && !regle.enPause && (
              <button type="button" className={BOUTON} onClick={() => setQuestion(true)} disabled={envoi}>
                {TV.mettreEnPauseRegle}
              </button>
            )}
          </>
        )}
        {erreur && <p className={"m-0 w-full text-right " + ERREUR_TEXTE}>{erreur}</p>}
      </div>
      {p.fait.length > 0 && <Lignes titre={TV.dejaFait} lignes={p.fait} />}
      {p.ensuite.length > 0 && <Lignes titre={TV.ensuite} lignes={p.ensuite} />}
    </div>
  );
}

function Lignes({ titre, lignes }: { titre: string; lignes: PointSante["fait"] }) {
  return (
    <div className="sl-bloc">
      <h3>{titre}</h3>
      <dl>
        {lignes.map((l, i) => (
          <div key={i} className="contents">
            <dt>{l.quand}</dt>
            <dd>{l.texte}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
