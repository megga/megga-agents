"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { CaseLigne, LigneBloc } from "@/components/admin/dossiers";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, ETIQUETTE, Fenetre, MenuPlus, PETIT, useGeste } from "@/components/admin/gestes-dossier";
import type { NomIcone } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import type { ChampErreur } from "@/lib/admin/champs";
import { actionsDe, avecApplication, avecVoix, sansApplication, sansVoix, type ApplicationProposee, type ReglagePropositions, type VoixProposee } from "@/lib/admin/propositions";
import { TA } from "@/lib/admin/textes";

// Les voix et les applications proposées à tous les clients, dans les Réglages : une ligne chacune ; avec clients.piloter sur un
// périmètre complet, Changer et Retirer (confirmé) dans son « … », et Ajouter en tête du bloc. L'atelier reçoit toujours les
// deux listes entières et les valide champ par champ. Sans ce droit, reglage est nul : le navigateur ne reçoit que ce que voit
// un client.

const ROUTE = "/api/admin/propositions";

/** Un champ de la fenêtre, son nom au-dessus. */
function Champ({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className={ETIQUETTE}>{titre}</span>
      {children}
    </label>
  );
}

/**
 * L'envoi d'une fenêtre : les deux listes entières ; accepté, elle se ferme et le toast le dit. Refusé, elle reste ouverte. La
 * page se relit dans les deux cas : si quelqu'un d'autre a changé les listes, le prochain envoi part de l'état du moment.
 */
function useEnvoi(fermer: () => void) {
  const { router } = useGeste();
  const dire = useNote();
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  async function partir(reglage: ReglagePropositions, fait: string) {
    setEnvoi(true);
    setRefus(null);
    try {
      await envoyer(ROUTE, "PUT", reglage);
      fermer();
      dire(fait);
    } catch (e) {
      setRefus(refusDe(e));
    } finally {
      setEnvoi(false);
      router.refresh();
    }
  }
  return { refus, envoi, partir };
}

/** Le retrait d'une ligne, une fois confirmé ; refusé, la page se relit aussi. */
function useRetrait() {
  const { erreur, faire, router } = useGeste();
  const dire = useNote();
  async function retirer(reglage: ReglagePropositions, fait: string) {
    if (!(await faire(ROUTE, "PUT", reglage, () => dire(fait)))) router.refresh();
  }
  return { erreur, retirer };
}

/** Une voix dans sa fenêtre : la changer ; neuve (voix nulle), l'ajouter. */
function FenetreVoix({ reglage, voix, fermer }: { reglage: ReglagePropositions; voix: VoixProposee | null; fermer: () => void }) {
  const [v, setV] = useState<VoixProposee>(voix ?? { id: "", nom: "", description: "" });
  const { refus, envoi, partir } = useEnvoi(fermer);
  const changer = (x: Partial<VoixProposee>) => setV((avant) => ({ ...avant, ...x }));
  const pret = !!v.nom.trim() && !!v.id.trim();
  return (
    <Fenetre ouvert onFermer={fermer} titre={voix ? voix.nom : TA.nouvelleVoix}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!pret || envoi) return;
          const propre = { id: v.id.trim(), nom: v.nom.trim(), description: v.description.trim() };
          void partir(avecVoix(reglage, voix?.id ?? null, propre), voix ? TA.voixModifiee : TA.voixAjoutee);
        }}
        className="flex flex-col gap-5"
      >
        <Champ titre={TA.champsPropositions.nom}>
          <input value={v.nom} maxLength={40} autoComplete="off" onChange={(e) => changer({ nom: e.target.value })} className={CHAMP} />
        </Champ>
        <Champ titre={TA.descriptionFacultative}>
          <input value={v.description} maxLength={120} autoComplete="off" onChange={(e) => changer({ description: e.target.value })} className={CHAMP} />
        </Champ>
        <Champ titre={TA.champsPropositions.identifiantVoix}>
          <input value={v.id} maxLength={40} autoComplete="off" spellCheck={false} onChange={(e) => changer({ id: e.target.value })} className={CHAMP + " font-mono text-[13px]"} />
        </Champ>
        <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} fenetre />
        <Bas onAnnuler={fermer} bouton={voix ? TA.enregistrer : TA.ajouter} pret={pret} envoi={envoi} />
      </form>
    </Fenetre>
  );
}

/** Une application dans sa fenêtre : ce que lit le client, puis ce qui la branche ; neuve (application nulle), l'ajouter. */
function FenetreApplication({ reglage, application, fermer }: { reglage: ReglagePropositions; application: ApplicationProposee | null; fermer: () => void }) {
  const [x, setX] = useState({
    titre: application?.titre ?? "",
    description: application?.description ?? "",
    auth_config: application?.auth_config ?? "",
    boite: application?.boite ?? "",
    actions: application?.outils.join("\n") ?? "",
  });
  const { refus, envoi, partir } = useEnvoi(fermer);
  const changer = (y: Partial<typeof x>) => setX((avant) => ({ ...avant, ...y }));
  const pret = [x.titre, x.description, x.auth_config, x.boite, x.actions].every((t) => !!t.trim());
  const code = " font-mono text-[13px]";
  return (
    <Fenetre ouvert onFermer={fermer} titre={application ? application.titre : TA.nouvelleApplication}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!pret || envoi) return;
          const propre = { titre: x.titre.trim(), description: x.description.trim(), auth_config: x.auth_config.trim(), boite: x.boite.trim(), outils: actionsDe(x.actions) };
          void partir(avecApplication(reglage, application?.id ?? null, propre), application ? TA.applicationModifiee : TA.applicationAjoutee);
        }}
        className="flex flex-col gap-5"
      >
        <Champ titre={TA.champsPropositions.nom}>
          <input value={x.titre} maxLength={40} autoComplete="off" onChange={(e) => changer({ titre: e.target.value })} className={CHAMP} />
        </Champ>
        <Champ titre={TA.descriptionLueParLeClient}>
          <input value={x.description} maxLength={160} autoComplete="off" onChange={(e) => changer({ description: e.target.value })} className={CHAMP} />
        </Champ>
        <Champ titre={TA.champsPropositions.connexion}>
          <input value={x.auth_config} maxLength={63} autoComplete="off" spellCheck={false} placeholder={TA.exempleConnexion} onChange={(e) => changer({ auth_config: e.target.value })} className={CHAMP + code} />
        </Champ>
        <Champ titre={TA.champsPropositions.service}>
          <input value={x.boite} maxLength={40} autoComplete="off" spellCheck={false} placeholder={TA.exempleService} onChange={(e) => changer({ boite: e.target.value })} className={CHAMP + code} />
        </Champ>
        <Champ titre={TA.actionsUneParLigne}>
          <textarea value={x.actions} spellCheck={false} placeholder={TA.exempleAction} aria-describedby="actions-aide" onChange={(e) => changer({ actions: e.target.value })} className={CHAMP + " h-24 flex-none resize-none py-2.5" + code} />
          <span id="actions-aide" className="text-[13px] leading-5 text-muted-ink">{TA.actionsAide}</span>
        </Champ>
        <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} fenetre />
        <Bas onAnnuler={fermer} bouton={application ? TA.enregistrer : TA.ajouter} pret={pret} envoi={envoi} />
      </form>
    </Fenetre>
  );
}

/** Une ligne et son « … » : Changer, puis Retirer (confirmé) quand elle peut l'être. */
function Ligne({ icone, nom, sous, modifier, retirer }: { icone: NomIcone; nom: string; sous: string; modifier?: () => void; retirer?: () => void }) {
  return (
    <LigneBloc gauche={<CaseLigne nom={icone} />} nom={nom} sous={sous || undefined}>
      {modifier && (
        <MenuPlus
          survol
          nom={TA.gestesPour(nom)}
          elements={[{ texte: TA.changer, icone: "modifier", faire: modifier }, ...(retirer ? [{ texte: TA.retirer, rouge: true, icone: "corbeille" as const, faire: retirer }] : [])]}
        />
      )}
    </LigneBloc>
  );
}

const ERREUR = "m-0 text-[13px] leading-5 font-normal text-rouge";

/** Les voix : la dernière ne se retire pas (un client en a toujours une à choisir). */
export function LignesVoix({ voix, reglage }: { voix: VoixProposee[]; reglage: ReglagePropositions | null }) {
  const { erreur, retirer } = useRetrait();
  const { demander, fenetre } = useDemande();
  const [ouverte, setOuverte] = useState<VoixProposee | null>(null);
  return (
    <>
      {voix.map((v) => (
        <Ligne
          key={v.id}
          icone="utilisateur"
          nom={v.nom}
          sous={v.description}
          modifier={reglage ? () => setOuverte(v) : undefined}
          retirer={reglage && reglage.voix.length > 1
            ? () => demander(TA.retirerVoixQuestion(v.nom), TA.retirer, () => void retirer(sansVoix(reglage, v.id), TA.voixRetiree))
            : undefined}
        />
      ))}
      {erreur && <p role="alert" className={ERREUR}>{erreur}</p>}
      {reglage && ouverte && reglage.voix.some((v) => v.id === ouverte.id) && <FenetreVoix key={ouverte.id} reglage={reglage} voix={ouverte} fermer={() => setOuverte(null)} />}
      {fenetre}
    </>
  );
}

/** Les applications : leur titre et ce qu'en lit le client. */
export function LignesApplications({ applications, reglage }: { applications: { id: string; titre: string; description: string }[]; reglage: ReglagePropositions | null }) {
  const { erreur, retirer } = useRetrait();
  const { demander, fenetre } = useDemande();
  const [ouverte, setOuverte] = useState<string | null>(null);
  const application = reglage?.outils.find((x) => x.id === ouverte) ?? null;
  return (
    <>
      {!applications.length && <p className="m-0 py-2 text-[14px] text-faint">{TA.aucuneApplicationProposee}</p>}
      {applications.map((x) => (
        <Ligne
          key={x.id}
          icone="vue"
          nom={x.titre}
          sous={x.description}
          modifier={reglage ? () => setOuverte(x.id) : undefined}
          retirer={reglage
            ? () => demander(TA.retirerApplicationQuestion(x.titre), TA.retirer, () => void retirer(sansApplication(reglage, x.id), TA.applicationRetiree))
            : undefined}
        />
      ))}
      {erreur && <p role="alert" className={ERREUR}>{erreur}</p>}
      {reglage && application && <FenetreApplication key={application.id} reglage={reglage} application={application} fermer={() => setOuverte(null)} />}
      {fenetre}
    </>
  );
}

/** « Ajouter », en tête de chaque bloc : la fenêtre s'ouvre vide à chaque fois. */
export function AjouterProposition({ reglage, quoi }: { reglage: ReglagePropositions; quoi: "voix" | "application" }) {
  const [ouvert, setOuvert] = useState(false);
  const fermer = () => setOuvert(false);
  return (
    <>
      <button type="button" aria-label={quoi === "voix" ? TA.ajouterVoix : TA.ajouterApplication} onClick={() => setOuvert(true)} className={PETIT}>{TA.ajouter}</button>
      {ouvert && (quoi === "voix" ? <FenetreVoix reglage={reglage} voix={null} fermer={fermer} /> : <FenetreApplication reglage={reglage} application={null} fermer={fermer} />)}
    </>
  );
}
