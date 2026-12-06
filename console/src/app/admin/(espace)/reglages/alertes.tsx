"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { CaseLigne, EtatPlein, LigneBloc, type TonEtat } from "@/components/admin/dossiers";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, Case, CHAMP, ETIQUETTE, Fenetre, LIEN, PLEIN, useGeste } from "@/components/admin/gestes-dossier";
import { Liste } from "@/components/admin/liste";
import { useNote } from "@/components/admin/note";
import type { Destination, RegleAlerte } from "@/lib/admin/atelier";
import type { ChampErreur } from "@/lib/admin/champs";
import { genreDestination, idLibre, type EtatVu, type Mesures } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";
import { GenreEtAdresse } from "./destinations";

// Les règles des alertes envoyées dans les Réglages (toile Console MEGGA, Reglages.dc.html, R-Regle, R-Regle-Nouvelle,
// R-Regle-Supprimer) : une ligne par règle, son état en un mot de couleur ; avec alertes.regler sur un périmètre complet, un
// clic ouvre la règle dans une fenêtre, « Ajouter une règle » en ouvre une neuve. Enregistrer part sans question et se dit dans
// un toast ; l'atelier reçoit toujours la liste entière et la valide champ par champ. « Supprimer la règle », tout à gauche du
// bas de sa fenêtre, se confirme. Les clients visés d'une règle ne se changent pas ici : gardés tels quels (tous, par défaut). La mesure, la
// comparaison et le cas sans données se choisissent dans nos listes dessinées (lot D6).

type Ligne = Omit<RegleAlerte, "alerte" | "avertissement" | "fenetre_jours" | "rappel_heures"> & {
  alerte: string;
  avertissement: string;
  fenetre_jours: string;
  rappel_heures: string;
};

const COMPARAISONS = [">", ">=", "<", "<="] as const;
const texte = (n: number | null) => (n == null ? "" : String(n));
const nombre = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

const ligneDe = (r: RegleAlerte): Ligne => ({
  ...r,
  alerte: texte(r.alerte),
  avertissement: texte(r.avertissement),
  fenetre_jours: texte(r.fenetre_jours),
  rappel_heures: texte(r.rappel_heures),
});

const regleDe = (l: Ligne) => ({
  ...l,
  alerte: nombre(l.alerte),
  avertissement: nombre(l.avertissement),
  fenetre_jours: nombre(l.fenetre_jours) ?? 1,
  rappel_heures: nombre(l.rappel_heures) ?? 0,
});

/**
 * Une règle neuve : la première mesure, son libellé pour nom ; sans destination, rien ne part. Son identifiant se tire de la
 * mesure choisie au moment de l'enregistrer (listeAEnvoyer).
 */
function neuve(mesures: Mesures): Ligne {
  const mesure = Object.keys(mesures)[0] ?? "tours";
  return {
    id: "", nom: mesures[mesure]?.libelle ?? mesure, mesure, comparaison: ">=", alerte: "1",
    avertissement: "", fenetre_jours: "1", sans_donnees: "ok", clients: [], destinations: [], rappel_heures: "0", en_pause: false,
  };
}

type Contexte = { regles: RegleAlerte[]; mesures: Mesures; destinations: Destination[]; fenetreMax: number };

/**
 * La liste entière que l'atelier reçoit : la règle ouverte remplacée par ce que la fenêtre dit, ou la neuve ajoutée sous un
 * identifiant libre tiré de sa mesure, celle choisie dans la fenêtre (pas celle de l'ouverture).
 */
export function listeAEnvoyer(regles: readonly RegleAlerte[], ouverte: RegleAlerte | null, l: Ligne) {
  const r = regleDe(l);
  return ouverte ? regles.map((x) => (x.id === ouverte.id ? r : x)) : [...regles, { ...r, id: idLibre(l.mesure, regles.map((x) => x.id)) }];
}

/** Un champ de la fenêtre, son nom au-dessus. */
function Champ({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className={ETIQUETTE}>{titre}</span>
      {children}
    </label>
  );
}

/** Une liste de la fenêtre, son nom au-dessus : le bouton de la liste porte ce nom (une étiquette l'ouvrirait). */
function ChampListe<T extends string>({ titre, valeur, choix, onChoix }: { titre: string; valeur: T; choix: { valeur: T; nom: string }[]; onChoix: (v: T) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span aria-hidden className={ETIQUETTE}>{titre}</span>
      <Liste nom={titre} valeur={valeur} choix={choix} onChoix={onChoix} />
    </div>
  );
}

/** Une règle dans sa fenêtre : la changer, ou la supprimer ; neuve (regle null), l'ajouter. */
function FenetreRegle({ ctx, regle, ouvert, fermer }: { ctx: Contexte; regle: RegleAlerte | null; ouvert: boolean; fermer: () => void }) {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const dire = useNote();
  const [l, setL] = useState<Ligne>(() => (regle ? ligneDe(regle) : neuve(ctx.mesures)));
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const changer = (v: Partial<Ligne>) => setL((x) => ({ ...x, ...v }));

  async function envoyerListe(liste: unknown[], fait: string) {
    setEnvoi(true);
    setRefus(null);
    try {
      await envoyer("/api/admin/alertes/regles", "PUT", liste);
      fermer();
      dire(fait);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    } finally {
      setEnvoi(false);
    }
  }

  const enregistrer = () => envoyerListe(listeAEnvoyer(ctx.regles, regle, l), TA.reglesEnregistrees);
  const supprimer = () => envoyerListe(ctx.regles.filter((r) => r.id !== regle?.id), TA.regleSupprimee);

  return (
    <Fenetre ouvert={ouvert} onFermer={fermer} titre={regle ? regle.nom : TA.nouvelleRegle} large>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (l.nom.trim() && !envoi) void enregistrer();
        }}
        className="flex flex-col gap-5"
      >
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <div className="col-span-full">
            <Champ titre={TA.nomRegle}>
              <input value={l.nom} maxLength={80} onChange={(e) => changer({ nom: e.target.value })} className={CHAMP} />
            </Champ>
          </div>
          <div className="col-span-full">
            <ChampListe titre={TA.mesure} valeur={l.mesure} onChoix={(mesure) => changer({ mesure })}
              choix={Object.entries(ctx.mesures).map(([k, m]) => ({ valeur: k, nom: m.libelle }))} />
          </div>
          <ChampListe titre={TA.comparaison} valeur={l.comparaison} onChoix={(comparaison) => changer({ comparaison })}
            choix={COMPARAISONS.map((c) => ({ valeur: c, nom: TA.comparaisons[c] }))} />
          <Champ titre={TA.seuilAlerte}>
            <input inputMode="decimal" value={l.alerte} onChange={(e) => changer({ alerte: e.target.value })} className={CHAMP} />
          </Champ>
          <Champ titre={TA.seuilAvertissement}>
            <input inputMode="decimal" value={l.avertissement} onChange={(e) => changer({ avertissement: e.target.value })} className={CHAMP} />
          </Champ>
          <Champ titre={TA.joursFenetre}>
            <input type="number" min={1} max={ctx.fenetreMax} value={l.fenetre_jours} onChange={(e) => changer({ fenetre_jours: e.target.value })} className={CHAMP} />
          </Champ>
          <Champ titre={TA.rappelEnHeures}>
            <input type="number" min={0} max={168} value={l.rappel_heures} onChange={(e) => changer({ rappel_heures: e.target.value })} className={CHAMP} />
          </Champ>
          <ChampListe titre={TA.sansDonnees} valeur={l.sans_donnees} onChoix={(sans_donnees) => changer({ sans_donnees })}
            choix={(Object.keys(TA.sansDonneesChoix) as Ligne["sans_donnees"][]).map((k) => ({ valeur: k, nom: TA.sansDonneesChoix[k] }))} />
          <div className="flex items-end pb-[9px] max-sm:pb-0">
            <Case coche={l.en_pause} onChange={(v) => changer({ en_pause: v })}>{TA.enPause}</Case>
          </div>
        </div>
        {ctx.destinations.length > 0 && (
          <div role="group" aria-label={TA.destinations} className="flex flex-col gap-2.5">
            <span className={ETIQUETTE}>{TA.destinations}</span>
            {ctx.destinations.map((d) => (
              <Case key={d.id} coche={l.destinations.includes(d.id)} onChange={(v) => changer({ destinations: v ? [...l.destinations, d.id] : l.destinations.filter((x) => x !== d.id) })}>
                <span className="min-w-0">
                  <GenreEtAdresse genre={genreDestination(d)} adresse={d.adresse} />
                </span>
              </Case>
            ))}
          </div>
        )}
        <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} fenetre />
        <Bas
          onAnnuler={fermer}
          bouton={TA.enregistrer}
          pret={!!l.nom.trim()}
          envoi={envoi}
          gauche={regle ? (
            <button type="button" onClick={() => demander(TA.supprimerRegleQuestion(regle.nom), TA.supprimer, () => void supprimer())} className={LIEN}>
              {TA.supprimerRegle}
            </button>
          ) : undefined}
        />
      </form>
      {fenetre}
    </Fenetre>
  );
}

/** « Ajouter une règle », en tête du dossier. */
export function AjouterRegle({ ctx }: { ctx: Contexte }) {
  const [n, setN] = useState(0); // une règle neuve à chaque ouverture
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <button type="button" onClick={() => (setN(n + 1), setOuvert(true))} className={PLEIN}>{TA.ajouterRegle}</button>
      <FenetreRegle key={n} ctx={ctx} regle={null} ouvert={ouvert} fermer={() => setOuvert(false)} />
    </>
  );
}

/** L'état d'une règle en badge plein (toile : Alerte en panne, Avertissement en souci, Bon, En pause en silence), d'après sa classe. */
const TON_ETAT: Record<string, TonEtat> = { "text-ok": "bon", "text-warn": "souci", "text-rouge": "panne", "text-faint": "silence" };

/** Les règles : une ligne chacune, qui s'ouvre dans sa fenêtre pour qui peut les régler. */
export function LignesRegles({ ctx, vues, modifiable }: { ctx: Contexte; vues: { regle: RegleAlerte; sous: string; etat: EtatVu }[]; modifiable: boolean }) {
  const [ouverte, setOuverte] = useState<RegleAlerte | null>(null);
  const contenu = (v: (typeof vues)[number]) => (
    <LigneBloc
      element={modifiable ? "span" : "div"}
      gauche={<CaseLigne nom="activite" />}
      nom={v.regle.nom}
      sous={v.sous}
      droite={<EtatPlein ton={TON_ETAT[v.etat.classe] ?? "silence"}>{v.etat.texte}</EtatPlein>}
    />
  );
  if (!vues.length) return <p className="m-0 py-2 text-[14px] text-faint">{TA.videRegles}</p>;
  return (
    <>
      {vues.map((v) =>
        modifiable ? (
          <button key={v.regle.id} type="button" onClick={() => setOuverte(v.regle)} className="-mx-2.5 block rounded-[14px] px-2.5 text-left transition-colors hover:bg-carte">
            {contenu(v)}
          </button>
        ) : (
          <div key={v.regle.id}>{contenu(v)}</div>
        ),
      )}
      {ouverte && <FenetreRegle key={ouverte.id} ctx={ctx} regle={ouverte} ouvert fermer={() => setOuverte(null)} />}
    </>
  );
}
