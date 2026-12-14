"use client";

import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Bandeau, ErreursChamps, Fait } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { Tuile } from "@/components/admin/tuile";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TA } from "@/lib/admin/textes";
import type { ChampErreur } from "@/lib/admin/champs";
import { codeValable, LONGUEUR_CODE, normaliserCode, vueAtelier, type VueParrainageAtelier } from "@/lib/parrainage";
import { T } from "@/lib/textes";

// L'écran Parrainage de l'espace du client : la vue de l'atelier, tenue ici, que chaque geste remplace par celle que l'atelier
// rend (un nouveau code, le code d'une entreprise). Chaque geste se confirme ; un refus de l'atelier dit sa raison.

const nombre = (n: number | null) => (n === null ? TA.inconnu : TA.nombre(n));

export function EcranParrainage({ client, initial }: { client: string; initial: VueParrainageAtelier }) {
  const [vue, setVue] = useState(initial);
  const [fait, setFait] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  const [copieRatee, setCopieRatee] = useState(false);
  const [saisi, setSaisi] = useState("");
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const { avant, fenetre } = useDemande();
  const adresse = `/api/accueil/${encodeURIComponent(client)}/parrainage`;
  const { parrain, filleul } = vue.conversations;

  async function nouveauCode() {
    setFait(null);
    setVue(vueAtelier(await envoyer<unknown>(adresse, "POST", { geste: "code" })));
    setCopie(false);
    setFait(T.codePret);
  }

  async function saisir() {
    setRefus(null);
    try {
      setVue(vueAtelier(await envoyer<unknown>(adresse, "PUT", { code: saisi })));
      setSaisi("");
    } catch (e) {
      setRefus(refusDe(e));
    }
  }

  return (
    <>
      {!vue.actif && <Bandeau etat="faint">{T.parrainageEnPause}</Bandeau>}
      {vue.parrain && <Bandeau etat="faint">{T.etatsFilleul[vue.parrain.etat]}</Bandeau>}
      {vue.actif && parrain !== null && filleul !== null && (
        <p className="m-0 text-[14.5px] text-muted-ink">
          {T.parrainageGains(TA.nombre(parrain), TA.nombre(filleul))}
          {vue.plafond !== null && ` ${T.parrainagePlafond(TA.nombre(vue.plafond))}`}
        </p>
      )}
      {vue.suspendu && <Bandeau etat="warn">{T.codeSuspendu}</Bandeau>}
      {vue.actif && !vue.suspendu && (
        <section className={cadre}>
          <h2 className={titreBloc}>{T.votreCodeParrainage}</h2>
          {vue.code && <b className="text-[22px] font-extrabold tracking-[0.12em]">{vue.code}</b>}
          {vue.message && <p className="trait m-0 rounded-xl bg-side px-3.5 py-2.5 text-[14px] whitespace-pre-wrap text-ink select-all">{vue.message}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {vue.message && (
              <button
                type="button"
                className="rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque"
                onClick={() => {
                  navigator.clipboard.writeText(vue.message ?? "").then(() => setCopie(true), () => setCopieRatee(true));
                }}
              >
                {copie ? T.messageCopie : T.copierMessage}
              </button>
            )}
            <Confirmation
              titre={vue.code ? T.changerCodeTitre : T.creerCodeTitre}
              effet={vue.code ? T.changerCodeEffet : T.creerCodeEffet}
              bouton={vue.code ? T.changerCode : T.creerCode}
              onConfirmer={nouveauCode}
            >
              {vue.code ? T.changerCode : T.creerCode}
            </Confirmation>
          </div>
          <Fait texte={fait} />
          {copieRatee && !copie && <p role="status" className="m-0 text-[13.5px] text-muted-ink">{T.copierMessageALaMain}</p>}
        </section>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        <Tuile titre={T.parrainageInscrites} valeur={nombre(vue.inscrits)} />
        <Tuile titre={T.parrainageRecompenses} valeur={nombre(vue.recompenses)} />
        <Tuile titre={T.parrainageRestants} valeur={nombre(vue.annee.restants)} />
      </div>
      <p className="m-0 text-[13.5px] text-muted-ink">{T.parrainageConfidentialite}</p>
      {vue.peut_saisir && (
        <section className={cadre}>
          <h2 className={titreBloc}>{T.recommande}</h2>
          <form onSubmit={avant(T.enregistrerCodeQuestion, T.enregistrerCode, saisir)} className="flex flex-col gap-3">
            <div className="flex max-w-[320px] flex-col gap-1.5">
              <Label htmlFor="parrainage-code" className={etiquette}>{T.codeRecu}</Label>
              <Input id="parrainage-code" value={saisi} maxLength={LONGUEUR_CODE} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                onChange={(e) => setSaisi(normaliserCode(e.target.value))} className={champ + " tracking-[0.12em]"} />
            </div>
            <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
            <div>
              <button type="submit" disabled={!codeValable(saisi)} className="rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">
                {T.enregistrerCode}
              </button>
            </div>
          </form>
          {fenetre}
        </section>
      )}
    </>
  );
}
