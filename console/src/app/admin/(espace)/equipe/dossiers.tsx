import "server-only";
import { notFound } from "next/navigation";
import { Bloc, CaseIcone, CleValeur, Dossier, Visage } from "@/components/admin/dossiers";
import { PerimetreVu } from "@/components/admin/formulaire";
import { MenuCompte } from "@/components/admin/gestes-compte";
import { peut, type Acces } from "@/lib/admin/acces";
import { compteVu } from "@/lib/admin/comptes";
import { SUPERADMIN } from "@/lib/admin/droits";
import { TA } from "@/lib/admin/textes";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { lireEquipe } from "./donnees";
import { ChangerAcces, ChangerRole, DroitsDuRole, FenetreRole, Retirer } from "./gestes";

// Les dossiers de l'Équipe (toile Console MEGGA, C-Equipe, lot D4) : un membre, une invitation en attente, un rôle. Chacun
// relit l'équipe telle que le membre la voit (donnees.ts) ; inconnu, il donne la page introuvable.

const RETOUR = "/admin/equipe";

export async function DossierMembre({ a, id, niveau }: { a: Acces; id: string; niveau: "h1" | "h2" }) {
  const db = await pret();
  const e = await lireEquipe(db, a);
  const m = e.membres.find((x) => x.utilisateur === id);
  if (!m) notFound();
  const f = await facteursDe(db, m.utilisateur);
  const nom = m.nom || m.courriel;
  const superadmin = m.role === SUPERADMIN;
  // Le périmètre se change en entier : seulement quand le membre le voit en entier (sans clients hors de son propre périmètre).
  const perimetre = m.perimetre === "tous" ? "tous" : m.perimetre.clients;
  const perimetreEntier = m.perimetre === "tous" || m.perimetre.autres === 0;
  const roles = m.externe ? e.donnables.filter((r) => r.id !== SUPERADMIN) : e.donnables;
  // Les gestes sur son compte (lot D5, l'écran Comptes fondu) : pour un membre de l'équipe ; ceux d'un externe sont dans
  // l'onglet Accès de son client.
  const c = !m.externe && peut(a, "comptes.gerer") ? await compteVu(db, a, { ...m, derniereConnexion: null }) : null;
  const gestes = c && (c.main || c.deuxFacteurs) ? <MenuCompte c={c} /> : null;
  const retirer = m.modifiable ? <Retirer texte={TA.retirerDeLEquipe} question={TA.retirerQuestion(nom)} bouton={TA.retirer} url={`/api/admin/equipe/membres/${encodeURIComponent(m.utilisateur)}`} apres={RETOUR} /> : null;
  return (
    <Dossier
      retour={RETOUR}
      retourTexte={TA.retourEquipe}
      visuel={<Visage nom={nom} image={m.image} grand />}
      nom={nom}
      sous={m.soi ? TA.vous : m.nom ? m.courriel : ""}
      niveau={niveau}
      actions={retirer || gestes ? <>{retirer}{gestes}</> : undefined}
    >
      <Bloc>
        <CleValeur ample cle={TA.role} geste={m.modifiable && roles.length > 0 ? <ChangerRole membre={m.utilisateur} nom={nom} actuel={m.role} roles={roles} /> : undefined}>
          {m.roleNom}
        </CleValeur>
        <CleValeur ample cle={TA.statut}>{m.externe ? TA.externe : TA.interne}</CleValeur>
        <CleValeur
          ample
          cle={TA.perimetre}
          geste={m.modifiable && !superadmin && perimetreEntier ? <ChangerAcces membre={m.utilisateur} nom={nom} quoi="perimetre" externe={m.externe} tousPermis={e.tousPermis} perimetre={perimetre} fin={m.finAcces} /> : undefined}
        >
          <PerimetreVu p={m.perimetre} />
        </CleValeur>
        <CleValeur
          ample
          cle={TA.finAcces}
          geste={m.modifiable && !superadmin ? <ChangerAcces membre={m.utilisateur} nom={nom} quoi="fin" externe={m.externe} tousPermis={e.tousPermis} perimetre={perimetre} fin={m.finAcces} /> : undefined}
        >
          {m.finAccesLisible}
        </CleValeur>
      </Bloc>
      <Bloc>
        <CleValeur ample cle={TA.derniereConnexion}><span className="tabular-nums">{m.derniereConnexion}</span></CleValeur>
        <CleValeur ample cle={TA.doubleAuthentification}>{f.cle && f.code ? TA.facteurs.deux : f.cle ? TA.facteurs.cle : f.code ? TA.facteurs.code : TA.facteurs.aucun}</CleValeur>
      </Bloc>
    </Dossier>
  );
}

export async function DossierInvitation({ a, id }: { a: Acces; id: string }) {
  const e = await lireEquipe(await pret(), a);
  const i = e.invitations.find((x) => x.id === id);
  if (!i) notFound();
  return (
    <Dossier
      retour={RETOUR}
      retourTexte={TA.retourEquipe}
      visuel={<CaseIcone nom="envoyer" grand />}
      nom={i.courriel}
      sous={TA.invitationEnAttente}
      niveau="h1"
      actions={i.retirable ? <Retirer texte={TA.retirerLInvitation} question={TA.retirerInvitationQuestion(i.courriel)} bouton={TA.retirer} url={`/api/admin/equipe/invitations/${encodeURIComponent(i.id)}`} apres={RETOUR} /> : undefined}
    >
      <Bloc>
        <CleValeur ample cle={TA.role}>{i.roleNom}</CleValeur>
        <CleValeur ample cle={TA.statut}>{i.externe ? TA.externe : TA.interne}</CleValeur>
        <CleValeur ample cle={TA.perimetre}><PerimetreVu p={i.perimetre} /></CleValeur>
        <CleValeur ample cle={TA.finAcces}>{i.finAccesLisible}</CleValeur>
      </Bloc>
      <Bloc>
        <CleValeur ample cle={TA.envoyee}><span className="tabular-nums">{i.envoyee}</span></CleValeur>
        <CleValeur ample cle={TA.valableJusqua}><span className="tabular-nums">{i.valableJusqua}</span></CleValeur>
      </Bloc>
    </Dossier>
  );
}

export async function DossierRole({ a, id }: { a: Acces; id: string }) {
  const e = await lireEquipe(await pret(), a);
  const r = e.roles.find((x) => x.id === id);
  if (!r) notFound();
  return (
    <Dossier
      retour={RETOUR}
      retourTexte={TA.retourEquipe}
      visuel={<CaseIcone nom="bouclier" grand />}
      nom={r.nom}
      sous={r.description}
      niveau="h1"
      actions={
        r.modifiable || r.retirable ? (
          <>
            {r.modifiable && <FenetreRole role={{ id: r.id, nom: r.nom, description: r.description }} />}
            {r.retirable && <Retirer texte={TA.supprimer} question={TA.supprimerRoleQuestion(r.nom)} bouton={TA.supprimer} url={`/api/admin/equipe/roles/${encodeURIComponent(r.id)}`} apres={RETOUR} />}
          </>
        ) : undefined
      }
    >
      {/* key : de nouveaux droits venus du serveur (un autre onglet, un refus) repartent de lui. */}
      <DroitsDuRole key={r.droits.join(",")} role={r.id} droits={r.droits} libres={r.modifiable ? e.permis : []} />
    </Dossier>
  );
}
