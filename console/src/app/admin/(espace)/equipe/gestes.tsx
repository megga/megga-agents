"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { perimetreDe, tousPossible } from "@/components/admin/formulaire";
import { Icone } from "@/components/admin/icones";
import { SecretUnique } from "@/components/admin/secret";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DROITS_EXTERNE, GROUPES_DE_DROITS, SUPERADMIN, type Droit } from "@/lib/admin/droits";
import { TA } from "@/lib/admin/textes";

// Les gestes de l'Équipe en Dossiers (toile Console MEGGA, C-Equipe, lot D4). Chacun passe par sa route, que la garde et la
// bibliothèque bornent (non-escalade) : l'écran ne propose que ce qu'elles laisseront passer. Ce qui retire se confirme ;
// changer un rôle, un périmètre ou une fin d'accès aussi (la question, puis Confirmer) ; cocher un droit s'applique au clic.

const PLEIN = "flex h-11 flex-none items-center justify-center rounded-full bg-marque px-5 text-[14px] font-[500] text-on-marque disabled:bg-champ disabled:text-faint";
const GRIS = "flex h-11 flex-none items-center justify-center rounded-full bg-champ px-5 text-[14px] font-[500] text-ink hover:bg-side";
const CHAMP = "h-[46px] w-full min-w-0 rounded-full bg-champ px-[18px] text-[15px] text-ink outline-none placeholder:text-faint";
const PILULE = "h-[38px] rounded-full bg-champ px-3.5 text-[13.5px] font-[500] text-ink hover:bg-hover aria-checked:bg-bleu aria-checked:text-on-bleu";
/** Une fenêtre comme celles de la toile (.fen) : sur l'élevé, 28 de marge, le titre en 22. */
const FENETRE = "gap-[22px] rounded-2xl bg-eleve p-7 shadow-doux sm:max-w-[400px]";
const TITRE = "text-[22px] leading-[28px] font-[500] tracking-[-0.6px]";
/** Un bouton gris de la tête d'un dossier (Retirer, Renommer, Supprimer), comme .btn2 de la toile. */
const TETE = "flex h-11 flex-none items-center rounded-full bg-champ px-5 text-[14px] font-[500] hover:bg-side";

/** Un geste envoyé, la liste relue ; un refus garde sa phrase pour l'écran. */
function useGeste() {
  const router = useRouter();
  const [erreur, setErreur] = useState<string | null>(null);
  async function faire(url: string, methode: "POST" | "PATCH" | "DELETE", corps?: unknown, puis?: () => void) {
    setErreur(null);
    try {
      await envoyer(url, methode, corps);
      puis?.();
      router.refresh();
      return true;
    } catch (e) {
      setErreur(refusDe(e).erreur);
      return false;
    }
  }
  return { erreur, setErreur, faire, router };
}

/** Le bas d'une fenêtre : Annuler à gauche du geste, le geste plein à droite. */
function Bas({ onAnnuler, bouton, pret = true, envoi = false }: { onAnnuler: () => void; bouton: string; pret?: boolean; envoi?: boolean }) {
  return (
    <div className="flex justify-end gap-2.5">
      <button type="button" onClick={onAnnuler} className={GRIS}>{TA.annuler}</button>
      <button type="submit" disabled={!pret || envoi} className={PLEIN}>{bouton}</button>
    </div>
  );
}

/** Un choix parmi quelques valeurs, en pilules (rôle, périmètre, fin d'accès). */
function Pilules<T extends string>({ nom, valeurs, valeur, onChoix }: { nom: string; valeurs: { id: T; nom: string; eteint?: boolean }[]; valeur: T; onChoix: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={nom} className="flex flex-wrap gap-2">
      {valeurs.map((v) => (
        <button key={v.id} type="button" role="radio" aria-checked={v.id === valeur} disabled={v.eteint} onClick={() => onChoix(v.id)} className={PILULE + " disabled:text-faint disabled:hover:bg-champ"}>
          {v.nom}
        </button>
      ))}
    </div>
  );
}

/** Le périmètre à choisir : Tous les clients (quand c'est permis) ou une liste d'identifiants. */
function ChoixPerimetre({ tous, mode, liste, onMode, onListe }: { tous: boolean; mode: "tous" | "liste"; liste: string; onMode: (m: "tous" | "liste") => void; onListe: (v: string) => void }) {
  const m = tous ? mode : "liste";
  return (
    <div className="flex flex-col gap-2.5">
      <Pilules nom={TA.perimetre} valeurs={[{ id: "tous", nom: TA.tousLesClients, eteint: !tous }, { id: "liste", nom: TA.uneListe }]} valeur={m} onChoix={onMode} />
      {m === "liste" && <input aria-label={TA.uneListe} value={liste} onChange={(e) => onListe(e.target.value)} className={CHAMP} />}
    </div>
  );
}

/** La fin d'accès à choisir : sans fin, ou un jour. */
function ChoixFin({ fin, onFin }: { fin: string | null; onFin: (v: string | null) => void }) {
  return (
    <div className="flex flex-col gap-2.5">
      <Pilules nom={TA.finAcces} valeurs={[{ id: "sans", nom: TA.sansFin }, { id: "jour", nom: TA.valableJusqua }]} valeur={fin === null ? "sans" : "jour"} onChoix={(v) => onFin(v === "sans" ? null : "")} />
      {fin !== null && <input type="date" aria-label={TA.finAcces} value={fin} onChange={(e) => onFin(e.target.value)} className={CHAMP} />}
    </div>
  );
}

/** « Inviter » en tête de la liste : l'e-mail, le rôle, et ce qui borne l'accès ; le lien n'est montré qu'une fois, puis oublié. */
export function Inviter({ roles, defaut, tousPermis, externePermis }: { roles: { id: string; nom: string }[]; defaut: string | undefined; tousPermis: boolean; externePermis: boolean }) {
  const { erreur, setErreur, router } = useGeste();
  const [ouvert, setOuvert] = useState(false);
  const [lien, setLien] = useState<string | null>(null);
  const [courriel, setCourriel] = useState("");
  const [externe, setExterne] = useState(false);
  const [role, setRole] = useState(defaut ?? roles[0]?.id ?? "");
  const [mode, setMode] = useState<"tous" | "liste">("tous");
  const [liste, setListe] = useState("");
  const [fin, setFin] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const proposes = externe ? roles.filter((r) => r.id !== SUPERADMIN) : roles;
  const roleChoisi = proposes.some((r) => r.id === role) ? role : (defaut && proposes.some((r) => r.id === defaut) ? defaut : (proposes[0]?.id ?? ""));
  const superadmin = roleChoisi === SUPERADMIN;
  const tous = tousPossible(externe, tousPermis);
  const pret = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel.trim()) && !!roleChoisi && fin !== "";

  function ouvrir() {
    setCourriel("");
    setExterne(false);
    setRole(defaut ?? roles[0]?.id ?? "");
    setMode("tous");
    setListe("");
    setFin(null);
    setErreur(null);
    setOuvert(true);
  }

  async function inviter(e: React.FormEvent) {
    e.preventDefault();
    if (!pret) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const corps = superadmin
        ? { courriel: courriel.trim(), role: roleChoisi, externe: false }
        : { courriel: courriel.trim(), role: roleChoisi, externe, perimetre: perimetreDe(tous ? mode : "liste", liste), finAcces: fin };
      const r = await envoyer<{ lien: string }>("/api/admin/equipe/invitations", "POST", corps);
      setOuvert(false);
      // Le lien d'un client est déjà complet (l'espace client) ; celui d'un membre est relatif à l'admin.
      setLien(/^https?:\/\//.test(r!.lien) ? r!.lien : window.location.origin + r!.lien);
      router.refresh();
    } catch (err) {
      setErreur(refusDe(err).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <button type="button" onClick={ouvrir} className="flex h-9 flex-none items-center rounded-full bg-marque px-3.5 text-[13px] font-[500] text-on-marque">
        {TA.inviter}
      </button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent showCloseButton={false} className={FENETRE}>
          <form onSubmit={inviter} className="flex flex-col gap-[22px]">
            <DialogTitle className={TITRE}>{TA.inviter}</DialogTitle>
            <DialogDescription className="sr-only">{TA.inviter}</DialogDescription>
            <input type="email" aria-label={TA.courriel} placeholder={TA.courriel} autoComplete="off" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP} />
            <Pilules nom={TA.role} valeurs={proposes.map((r) => ({ id: r.id, nom: r.nom }))} valeur={roleChoisi} onChoix={setRole} />
            {externePermis && (
              <button type="button" role="switch" aria-checked={externe} onClick={() => setExterne(!externe)} className="flex items-center gap-3 self-start text-[14px] text-ink">
                <span aria-hidden className={"grid size-[22px] flex-none place-items-center rounded-[7px] " + (externe ? "bg-bleu text-on-bleu" : "bg-champ text-transparent")}>
                  <Coche />
                </span>
                {TA.externeCase}
              </button>
            )}
            {externe && (
              <p className="m-0 text-[13.5px] text-muted-ink">
                {TA.externeGarde} {DROITS_EXTERNE.map((d) => TA.nomsDroits[d]).join(", ")}
              </p>
            )}
            {!superadmin && (
              <>
                <ChoixPerimetre tous={tous} mode={mode} liste={liste} onMode={setMode} onListe={setListe} />
                <ChoixFin fin={fin} onFin={setFin} />
              </>
            )}
            <ErreursChamps erreur={erreur} />
            <Bas onAnnuler={() => setOuvert(false)} bouton={TA.inviter} pret={pret} envoi={envoi} />
          </form>
        </DialogContent>
      </Dialog>
      <SecretUnique valeur={lien} onFermer={() => setLien(null)} />
    </>
  );
}

function Coche() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** « Changer » sur une ligne du dossier : un petit bouton gris et sa flèche fine. */
function BoutonChanger({ nom, onClick }: { nom: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={nom} onClick={onClick} className="flex h-9 flex-none items-center gap-1.5 rounded-full bg-carte pr-2.5 pl-3.5 text-[13px] font-[500] text-ink hover:bg-champ">
      {TA.changer}
      <Icone nom="droite" className="size-4 text-faint" />
    </button>
  );
}

/** Le rôle d'un membre : notre liste (jamais celle du système), le rôle tenu en gras et coché ; le choix se confirme. */
export function ChangerRole({ membre, nom, actuel, roles }: { membre: string; nom: string; actuel: string; roles: { id: string; nom: string }[] }) {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  const [ouvert, setOuvert] = useState(false);
  return (
    <div className="relative">
      <BoutonChanger nom={TA.changerRole} onClick={() => setOuvert(!ouvert)} />
      {ouvert && (
        <>
          <button type="button" aria-label={TA.fermer} onClick={() => setOuvert(false)} className="fixed inset-0 z-[24] cursor-default" />
          <div role="listbox" aria-label={TA.role} className="kd-entre absolute top-11 right-0 z-[25] flex w-60 flex-col gap-0.5 rounded-2xl bg-eleve p-1.5 shadow-doux">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                role="option"
                aria-selected={r.id === actuel}
                onClick={() => {
                  setOuvert(false);
                  if (r.id !== actuel) demander(TA.donnerRoleQuestion(r.nom, nom), TA.confirmer, () => void faire(`/api/admin/equipe/membres/${encodeURIComponent(membre)}`, "PATCH", { role: r.id }));
                }}
                className="flex h-10 flex-none items-center gap-3 rounded-[10px] px-3 text-left text-[14px] text-ink hover:bg-champ aria-selected:font-[600]"
              >
                {r.nom}
                {r.id === actuel && <Icone nom="ok" className="ml-auto size-4" />}
              </button>
            ))}
          </div>
        </>
      )}
      {fenetre}
      {erreur && <p role="alert" className="absolute top-11 right-0 m-0 w-60 text-right text-[13px] font-[500] text-rouge">{erreur}</p>}
    </div>
  );
}

/** Le périmètre ou la fin d'accès d'un membre : une petite fenêtre, puis la question. */
export function ChangerAcces({ membre, nom, quoi, externe, tousPermis, perimetre, fin: finDepart }: {
  membre: string;
  nom: string;
  quoi: "perimetre" | "fin";
  externe: boolean;
  tousPermis: boolean;
  /** Le périmètre tel que le membre le voit : la liste ne reprend que les clients qu'il partage. */
  perimetre: "tous" | string[];
  fin: string | null;
}) {
  const { erreur, setErreur, faire } = useGeste();
  const { avant, fenetre } = useDemande();
  const [ouvert, setOuvert] = useState(false);
  const [mode, setMode] = useState<"tous" | "liste">(perimetre === "tous" ? "tous" : "liste");
  const [liste, setListe] = useState(perimetre === "tous" ? "" : perimetre.join(", "));
  const [fin, setFin] = useState<string | null>(finDepart);
  const tous = tousPossible(externe, tousPermis);
  const titre = quoi === "perimetre" ? TA.perimetre : TA.finAcces;
  const url = `/api/admin/equipe/membres/${encodeURIComponent(membre)}`;
  const corps = () => (quoi === "perimetre" ? { perimetre: perimetreDe(tous ? mode : "liste", liste) } : { finAcces: fin });
  return (
    <>
      <BoutonChanger
        nom={quoi === "perimetre" ? TA.changerPerimetre : TA.changerFinAcces}
        onClick={() => {
          setMode(perimetre === "tous" ? "tous" : "liste");
          setListe(perimetre === "tous" ? "" : perimetre.join(", "));
          setFin(finDepart);
          setErreur(null);
          setOuvert(true);
        }}
      />
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent showCloseButton={false} className={FENETRE}>
          <form onSubmit={avant(quoi === "perimetre" ? TA.perimetreQuestion(nom) : TA.finAccesQuestion(nom), TA.confirmer, () => void faire(url, "PATCH", corps(), () => setOuvert(false)))} className="flex flex-col gap-[22px]">
            <DialogTitle className={TITRE}>{titre}</DialogTitle>
            <DialogDescription className="sr-only">{titre}</DialogDescription>
            {quoi === "perimetre" ? <ChoixPerimetre tous={tous} mode={mode} liste={liste} onMode={setMode} onListe={setListe} /> : <ChoixFin fin={fin} onFin={setFin} />}
            <ErreursChamps erreur={erreur} />
            <Bas onAnnuler={() => setOuvert(false)} bouton={TA.enregistrer} pret={fin !== ""} />
          </form>
        </DialogContent>
      </Dialog>
      {fenetre}
    </>
  );
}

/** Un geste qui retire (un membre, une invitation, un rôle) : la question, puis le bouton rouge ; ensuite, la liste. */
export function Retirer({ texte, question, bouton, url, apres }: { texte: string; question: string; bouton: string; url: string; apres: string }) {
  const { erreur, faire, router } = useGeste();
  const { demander, fenetre } = useDemande();
  return (
    <div className="flex flex-col items-end gap-1 @max-[700px]:items-start">
      <button
        type="button"
        onClick={() => demander(question, bouton, () => void faire(url, "DELETE", undefined, () => router.push(apres)))}
        className={TETE + " text-rouge"}
      >
        {texte}
      </button>
      {erreur && <p role="alert" className="m-0 text-[13px] font-[500] text-rouge">{erreur}</p>}
      {fenetre}
    </div>
  );
}

/** Le nom et la description d'un rôle : pour le créer (le « + » de la liste) ou le renommer (son dossier). */
export function FenetreRole({ role }: { role: { id: string; nom: string; description: string } | null }) {
  const { erreur, setErreur, router } = useGeste();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState(role?.nom ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [envoi, setEnvoi] = useState(false);
  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      if (role) {
        await envoyer(`/api/admin/equipe/roles/${encodeURIComponent(role.id)}`, "PATCH", { nom, description });
        router.refresh();
      } else {
        const r = await envoyer<{ role: { id: string } }>("/api/admin/equipe/roles", "POST", { nom, description, droits: [] });
        router.push(`/admin/equipe/roles/${encodeURIComponent(r!.role.id)}`);
      }
      setOuvert(false);
    } catch (err) {
      setErreur(refusDe(err).erreur);
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <>
      {role ? (
        <button type="button" onClick={() => { setNom(role.nom); setDescription(role.description); setErreur(null); setOuvert(true); }} className={TETE + " text-ink"}>
          {TA.renommer}
        </button>
      ) : (
        <button type="button" aria-label={TA.nouveauRole} title={TA.nouveauRole} onClick={() => { setNom(""); setDescription(""); setErreur(null); setOuvert(true); }} className="-my-1 grid size-8 flex-none place-items-center rounded-full text-muted-ink hover:bg-champ hover:text-ink">
          <Icone nom="plus" className="size-[18px]" />
        </button>
      )}
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent showCloseButton={false} className={FENETRE}>
          <form onSubmit={enregistrer} className="flex flex-col gap-[22px]">
            <DialogTitle className={TITRE}>{role ? TA.renommer : TA.nouveauRole}</DialogTitle>
            <DialogDescription className="sr-only">{role ? TA.renommer : TA.nouveauRole}</DialogDescription>
            <input aria-label={TA.nomDuRole} placeholder={TA.nomDuRole} maxLength={60} value={nom} onChange={(e) => setNom(e.target.value)} className={CHAMP} />
            <input aria-label={TA.description} placeholder={TA.description} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} className={CHAMP} />
            <ErreursChamps erreur={erreur} />
            <Bas onAnnuler={() => setOuvert(false)} bouton={role ? TA.enregistrer : TA.creer} pret={!!nom.trim()} envoi={envoi} />
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Les droits d'un rôle, par groupe, en cases : un clic coche ou décoche et part aussitôt (un choix de réglage, sans question).
 * libres : les droits que le membre peut cocher (ceux qu'il a, sur un rôle qu'il peut écrire) ; les autres restent figés.
 */
export function DroitsDuRole({ role, droits: depart, libres }: { role: string; droits: Droit[]; libres: Droit[] }) {
  // Un rôle qu'on peut écrire : les droits qu'on n'a pas soi-même restent figés, en pâle ; un rôle en lecture seule, tel quel.
  const modifiable = libres.length > 0;
  const { erreur, faire } = useGeste();
  const [droits, setDroits] = useState(depart);
  const [envoi, setEnvoi] = useState(false);
  async function basculer(d: Droit) {
    const avant = droits;
    const apres = droits.includes(d) ? droits.filter((x) => x !== d) : [...droits, d];
    setDroits(apres);
    setEnvoi(true);
    if (!(await faire(`/api/admin/equipe/roles/${encodeURIComponent(role)}`, "PATCH", { droits: apres }))) setDroits(avant);
    setEnvoi(false);
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[18px] bg-bg px-3 py-3.5 @max-[700px]:px-2">
      {GROUPES_DE_DROITS.map((g) => (
        <div key={g.titre} className="flex flex-col gap-0.5">
          <span className="mt-2 mb-0.5 ml-2.5 text-[12.5px] font-[500] text-faint">{g.titre}</span>
          {g.droits.map((d) => {
            const libre = libres.includes(d);
            const coche = droits.includes(d);
            return (
              <button
                key={d}
                type="button"
                role="checkbox"
                aria-checked={coche}
                aria-disabled={!libre || envoi}
                onClick={() => libre && !envoi && basculer(d)}
                className={"flex min-h-10 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[14px] " + (libre ? "text-ink hover:bg-carte" : modifiable ? "cursor-default text-faint" : "cursor-default text-ink")}
              >
                <span aria-hidden className={"grid size-[22px] flex-none place-items-center rounded-[7px] transition-colors " + (coche ? "bg-bleu text-on-bleu" : "bg-champ text-transparent")}>
                  <Coche />
                </span>
                {TA.nomsDroits[d]}
              </button>
            );
          })}
        </div>
      ))}
      {erreur && <p role="alert" className="m-0 mt-1 ml-2.5 text-[13px] font-[500] text-rouge">{erreur}</p>}
    </div>
  );
}
