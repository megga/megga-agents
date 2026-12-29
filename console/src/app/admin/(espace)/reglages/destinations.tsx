"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { CaseLigne, CaseLogo, LigneBloc } from "@/components/admin/dossiers";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, ETIQUETTE, Fenetre, MenuPlus, PETIT, PLEIN, useGeste } from "@/components/admin/gestes-dossier";
import { Liste } from "@/components/admin/liste";
import { LogoSlack } from "@/components/logos/slack";
import { useNote } from "@/components/admin/note";
import { SecretUnique } from "@/components/admin/secret";
import type { Destination } from "@/lib/admin/atelier";
import type { ChampErreur } from "@/lib/admin/champs";
import { idLibre } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";

// Les destinations des alertes dans les Réglages (toile Console MEGGA, Reglages.dc.html, R-Destinations, R-Dest-Menu,
// R-Dest-Retirer, R-Dest-Nouvelle, R-Dest-Secret) : une ligne chacune, son genre et son adresse (masquée par l'atelier pour
// Slack et le web), les règles qui y envoient ; avec alertes.regler sur un périmètre complet, Essayer sur la ligne (confirmé)
// et Retirer dans son « … », qui paraît au survol (confirmé). Ajouter : le genre et l'adresse, sans question ; l'identifiant se
// tire du genre. La clé de signature d'une adresse web n'est montrée qu'une fois. Chaque geste se dit dans un toast.

/**
 * Une destination de la liste, telle que la ligne la dit : nom (« Genre, adresse ») pour les questions, genre et adresse pour
 * la ligne, type pour son icône.
 */
export type DestinationVue = { id: string; type: Destination["genre"]; nom: string; genre: string; adresse: string; sous: string };

/** L'icône d'une destination, selon son genre (toile, destsDepart) : l'avion pour l'e-mail, le vrai logo de Slack, le lien pour l'adresse web. */
function CaseDestination({ type }: { type: Destination["genre"] }) {
  if (type === "slack") return <CaseLogo><LogoSlack /></CaseLogo>;
  return <CaseLigne nom={type === "web" ? "lien" : "envoyer"} />;
}

/**
 * « Genre, adresse » sur une ligne : l'adresse ne se coupe jamais en son milieu. Trop longue pour suivre le genre (au
 * téléphone), elle passe d'un seul tenant à la ligne suivante, raccourcie par « … » seulement si elle dépasse encore (choix de
 * Julien, lot D6). Le texte reste celui de TA.genreEtAdresse : l'adresse prend la place qu'il lui donne.
 */
export function GenreEtAdresse({ genre, adresse }: { genre: string; adresse: string }) {
  const [avant, apres = ""] = TA.genreEtAdresse(genre, "\u0000").split("\u0000");
  return (
    <>
      {avant}
      <span className="inline-block max-w-full truncate align-bottom">{adresse}</span>
      {apres}
    </>
  );
}

export function LignesDestinations({ vues, modifiable }: { vues: DestinationVue[]; modifiable: boolean }) {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  const dire = useNote();
  const url = (id: string) => "/api/admin/alertes/destinations/" + encodeURIComponent(id);
  if (!vues.length) return <p className="m-0 py-2 text-[14px] text-faint">{TA.sansDestination}</p>;
  return (
    <>
      {vues.map((d) => (
        <LigneBloc key={d.id} gauche={<CaseDestination type={d.type} />} nom={<GenreEtAdresse genre={d.genre} adresse={d.adresse} />} sous={d.sous}>
          {modifiable && (
            <>
              <button
                type="button"
                onClick={() => demander(TA.confirmerEssai(d.nom), TA.envoyer, () => void faire(url(d.id) + "/essai", "POST", undefined, () => dire(TA.essaiParti)))}
                className={PETIT}
              >
                {TA.essayer}
              </button>
              <MenuPlus
                survol
                nom={TA.gestesPour(d.nom)}
                elements={[{
                  texte: TA.retirer,
                  rouge: true,
                  icone: "corbeille",
                  faire: () => demander(TA.confirmerRetraitDestination(d.nom), TA.retirer, () => void faire(url(d.id), "DELETE", undefined, () => dire(TA.destinationRetiree))),
                }]}
              />
            </>
          )}
        </LigneBloc>
      ))}
      {erreur && <p role="alert" className="m-0 text-[13px] leading-5 font-normal text-rouge">{erreur}</p>}
      {fenetre}
    </>
  );
}

/** « Ajouter », en tête du dossier : le genre et l'adresse, dans une fenêtre ; la question, puis la destination. */
export function AjouterDestination({ pris }: { pris: string[] }) {
  const { router } = useGeste();
  const dire = useNote();
  const [ouvert, setOuvert] = useState(false);
  const [genre, setGenre] = useState<Destination["genre"]>("courriel");
  const [adresse, setAdresse] = useState("");
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  function ouvrir() {
    setGenre("courriel");
    setAdresse("");
    setRefus(null);
    setOuvert(true);
  }

  async function ajouter() {
    setEnvoi(true);
    setRefus(null);
    try {
      const r = await envoyer<Destination & { secret?: string }>("/api/admin/alertes/destinations", "POST", { id: idLibre(genre, pris), genre, adresse: adresse.trim() });
      setOuvert(false);
      // Relu à la fermeture de la fenêtre de la clé : une relecture en panne retirerait l'écran, et la clé serait perdue.
      if (r?.secret) return setSecret(r.secret);
      dire(TA.destinationAjoutee);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <button type="button" onClick={ouvrir} className={PLEIN}>{TA.ajouter}</button>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TA.nouvelleDestination}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (adresse.trim() && !envoi) void ajouter();
          }}
          className="flex flex-col gap-5"
        >
          <div className="flex flex-col gap-1.5">
            <span aria-hidden className={ETIQUETTE}>{TA.genre}</span>
            <Liste nom={TA.genre} valeur={genre} onChoix={setGenre}
              choix={(Object.keys(TA.genresDestination) as Destination["genre"][]).map((k) => ({ valeur: k, nom: TA.genresDestination[k] }))} />
          </div>
          <label className="flex flex-col gap-1.5">
            <span className={ETIQUETTE}>{TA.adresse}</span>
            <input value={adresse} maxLength={500} autoComplete="off" onChange={(e) => setAdresse(e.target.value)} className={CHAMP} />
          </label>
          <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} fenetre />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.ajouterDestination} pret={!!adresse.trim()} envoi={envoi} />
        </form>
      </Fenetre>
      <SecretUnique valeur={secret} etiquette={TA.cleSignatureCourte} onFermer={() => (setSecret(null), router.refresh())} />
    </>
  );
}
