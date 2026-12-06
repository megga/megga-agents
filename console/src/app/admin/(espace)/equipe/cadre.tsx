"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import { useState } from "react";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { NotesDossier } from "@/components/admin/note";
import { Badge, BarreListe, BarrePages, ChampRecherche, Filtres, MenuLigne, PanneauDroit, TableauCarte, type ChoixFiltres } from "@/components/admin/pieces";
import { TA } from "@/lib/admin/textes";
import { TQ } from "@/lib/admin/textes-equipe";
import type { Double } from "./donnees";
import { FenetreNomRole, Inviter, NouveauRole, useGestesEquipe, type RoleLigne } from "./gestes";

// L'Équipe (toile Console MEGGA, Equipe.dc.html) : le titre, les onglets Membres, Invitations (s'il y en a) et Rôles, la barre
// (le nombre, la recherche, les Filtres des membres, Inviter ou Nouveau rôle), puis le tableau dans sa carte, 50 lignes par
// page, un menu « … » par ligne. La fiche d'une ligne (/admin/equipe/membres/<id>, …) glisse à droite sur son voile. La vue, la
// recherche, les filtres et la page vivent dans l'adresse sans repasser par le serveur (history.replaceState, que Next suit) :
// la fiche ouverte puis refermée retrouve le tableau tel qu'il était.

const PAR_PAGE = 50;
const VUES = ["membres", "invitations", "roles"] as const;
type Vue = (typeof VUES)[number];

export type MembreLigne = { id: string; nom: string; courriel: string; role: string; roleNom: string; vu: string; double: Double; soi: boolean; modifiable: boolean };
export type InvitationLigne = { id: string; courriel: string; roleNom: string; envoyee: string; valable: string; expiree: boolean; retirable: boolean };
export type RoleTableau = RoleLigne & { description: string; sous: string; modifiable: boolean };

/**
 * Rien à l'écran : layout.tsx le rend avant la garde, pour que le préchargement de la barre connaisse ce module et en fasse venir le
 * code au repos. Ni propriété ni donnée : la garde et tout ce qui est propre au membre restent dans la partie rendue à la requête.
 */
export function PrechargeEquipe() {
  return null;
}

/** Le rond d'une ligne : l'initiale d'un membre, ou l'icône d'une invitation, d'un rôle. */
function Rond({ nom, icone }: { nom?: string; icone?: NomIcone }) {
  return <span className="kjq-ini">{icone ? <Icone nom={icone} className="kjq-rond-ic" /> : (nom ?? "").charAt(0).toLocaleUpperCase("fr")}</span>;
}

/** Une cellule qui ne paraît que sur un grand cadre (toile, .ko-ordi). */
const Ordi = ({ children, gris = false }: { children: React.ReactNode; gris?: boolean }) => <span className={"ke-tel-cache" + (gris ? " kq-gris" : "")}>{children}</span>;

export function EcranEquipe({ membres, invitations, roles, inviter, peutCreerRole, children }: {
  membres: MembreLigne[];
  invitations: InvitationLigne[];
  roles: RoleTableau[];
  /** « Inviter », quand le membre peut donner au moins un rôle. */
  inviter: React.ComponentProps<typeof Inviter> | null;
  peutCreerRole: boolean;
  children: React.ReactNode;
}) {
  return (
    <NotesDossier>
      <Ecran membres={membres} invitations={invitations} roles={roles} inviter={inviter} peutCreerRole={peutCreerRole}>
        {children}
      </Ecran>
    </NotesDossier>
  );
}

function Ecran({ membres, invitations, roles, inviter, peutCreerRole, children }: React.ComponentProps<typeof EcranEquipe>) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [genre, id] = useSelectedLayoutSegments();
  const choisi = genre && id ? `${genre}/${decodeURIComponent(id)}` : null;
  const g = useGestesEquipe();
  const [renommer, setRenommer] = useState<RoleTableau | null>(null);

  // La vue : Invitations ne se montre que s'il y en a ; sinon, Membres.
  const voulue = (VUES as readonly string[]).includes(sp.get("vue") ?? "") ? (sp.get("vue") as Vue) : "membres";
  const vue: Vue = voulue === "invitations" && !invitations.length ? "membres" : voulue;
  const choixRoles = sp.getAll("role");
  const choixDoubles = sp.getAll("double");
  const page = Math.max(1, Number.parseInt(sp.get("p") ?? "1", 10) || 1);

  // Le texte cherché suit la frappe ; une adresse changée d'ailleurs (un onglet, le retour) le reprend.
  const qAdresse = sp.get("q") ?? "";
  const [q, setQ] = useState(qAdresse);
  const [qVu, setQVu] = useState(qAdresse);
  if (qAdresse !== qVu) {
    setQVu(qAdresse);
    setQ(qAdresse);
  }

  /** L'adresse du tableau, changée sans repasser par le serveur ; la page revient à la première sauf si on la donne. */
  function changer(maj: Record<string, string | string[] | null>) {
    const n = new URLSearchParams(sp.toString());
    n.delete("changer");
    if (!("p" in maj)) n.delete("p");
    for (const [k, v] of Object.entries(maj)) {
      n.delete(k);
      for (const x of v === null ? [] : Array.isArray(v) ? v : [v]) if (x) n.append(k, x);
    }
    const s = n.toString();
    window.history.replaceState(null, "", pathname + (s ? "?" + s : ""));
  }
  const suite = (() => {
    const n = new URLSearchParams(sp.toString());
    n.delete("changer");
    const s = n.toString();
    return s ? "?" + s : "";
  })();
  const fiche = (genreFiche: string, x: string) => `/admin/equipe/${genreFiche}/${encodeURIComponent(x)}${suite}`;

  const motif = q.trim().toLocaleLowerCase("fr");
  const trouve = (...t: string[]) => !motif || t.join(" ").toLocaleLowerCase("fr").includes(motif);
  const idsRoles = new Map(roles.map((r) => [r.id, r.nom]));
  const membresVus = membres.filter(
    (m) =>
      trouve(m.nom, m.courriel, m.roleNom) &&
      (!choixRoles.length || choixRoles.includes(m.role)) &&
      (!choixDoubles.length || choixDoubles.includes(m.double)),
  );
  const invitationsVues = invitations.filter((i) => trouve(i.courriel, i.roleNom));
  const rolesVus = roles.filter((r) => trouve(r.nom));
  const lignes = vue === "membres" ? membresVus.length : vue === "invitations" ? invitationsVues.length : rolesVus.length;
  const pages = Math.max(1, Math.ceil(lignes / PAR_PAGE));
  const p = Math.min(page, pages);
  const tranche = <T,>(l: T[]) => l.slice((p - 1) * PAR_PAGE, p * PAR_PAGE);
  const total = vue === "membres" ? membres.length : vue === "invitations" ? invitations.length : roles.length;

  // Le nom du panneau ouvert (toile, titreDetail) : le membre, le rôle, ou « Invitation ».
  const membreOuvert = genre === "membres" ? membres.find((m) => m.id === decodeURIComponent(id ?? "")) : undefined;
  const roleOuvert = genre === "roles" ? roles.find((r) => r.id === decodeURIComponent(id ?? "")) : undefined;
  const etiquette = membreOuvert ? membreOuvert.nom || membreOuvert.courriel : roleOuvert ? roleOuvert.nom : genre === "invitations" ? TQ.invitation : TA.equipe;

  const ongletsNoms: Record<Vue, string> = { membres: TA.membres, invitations: TA.invitations, roles: TA.roles };
  const groupes = [
    { cle: "role", nom: TA.role, choix: [...new Set(membres.map((m) => m.role))].map((r) => ({ cle: r, nom: idsRoles.get(r) ?? r })) },
    { cle: "double", nom: TA.doubleAuthentification, choix: (Object.keys(TQ.doubles) as Double[]).map((d) => ({ cle: d, nom: TQ.doubles[d] })) },
  ];
  const lienPage = (n: number) => {
    const x = new URLSearchParams(sp.toString());
    x.delete("changer");
    if (n > 1) x.set("p", String(n));
    else x.delete("p");
    const s = x.toString();
    return "/admin/equipe" + (s ? "?" + s : "");
  };

  return (
    <div className="ko-ecran kq-t">
      <MarquePagePleine />
      <header className="ko-tete">
        <h1>{TA.equipe}</h1>
      </header>
      <section className="kq-maitre" aria-label={TA.equipe}>
        <div className="kq-vues">
          <div className="ko-glisse" role="tablist" aria-label={TA.equipe}>
            {VUES.filter((v) => v !== "invitations" || invitations.length > 0).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={v === vue}
                data-actif={v === vue ? "" : undefined}
                onClick={() => {
                  setQ("");
                  changer({ vue: v === "membres" ? null : v, q: null, role: null, double: null });
                }}
              >
                {ongletsNoms[v]}
              </button>
            ))}
          </div>
        </div>
        <BarreListe tous={vue === "invitations" ? TQ.toutes : TA.tous} nombre={total}>
          <ChampRecherche
            valeur={q}
            etiquette={TA.chercher}
            indication={TA.chercher}
            onChange={(v) => {
              setQ(v);
              setQVu(v.trim());
              changer({ q: v.trim() || null });
            }}
          />
          {vue === "membres" && (
            <Filtres
              key={choixRoles.join() + "|" + choixDoubles.join()}
              groupes={groupes}
              choisis={{ role: choixRoles, double: choixDoubles }}
              onAppliquer={(c: ChoixFiltres) => changer({ role: c.role ?? [], double: c.double ?? [] })}
            />
          )}
          {vue !== "roles" && inviter && inviter.roles.length > 0 && <Inviter {...inviter} />}
          {vue === "roles" && peutCreerRole && <NouveauRole />}
        </BarreListe>
        <div className="kq-table">
          {vue === "membres" && (
            <TableauCarte
              titres={[TQ.membre, <Ordi key="r">{TA.role}</Ordi>, <Ordi key="c">{TA.derniereConnexion}</Ordi>, <Ordi key="d">{TA.doubleAuthentification}</Ordi>, ""]}
              colonnes="minmax(0,1.5fr) 150px minmax(0,1fr) minmax(0,1fr) 44px"
              colonnesTel="minmax(0,1fr) 40px"
              vide={TQ.aucunResultat}
            >
              {tranche(membresVus).map((m) => (
                <div key={m.id} className="ke-ligne" data-on={choisi === `membres/${m.id}` ? "" : undefined}>
                  <Link href={fiche("membres", m.id)} scroll={false} className="kq-nom" aria-current={choisi === `membres/${m.id}` ? "page" : undefined}>
                    <Rond nom={m.nom || m.courriel} />
                    <span className="kq-txt">
                      <b>{m.nom || m.courriel}</b>
                      {m.nom && <span>{m.courriel}</span>}
                    </span>
                  </Link>
                  <Ordi>
                    <Badge>{m.roleNom}</Badge>
                  </Ordi>
                  <Ordi gris>{m.vu}</Ordi>
                  <Ordi gris>{TQ.doubles[m.double]}</Ordi>
                  <span className="kq-plus">
                    {m.modifiable && (
                      <MenuLigne
                        nom={TA.gestesPour(m.nom || m.courriel)}
                        gestes={[
                          { texte: TA.changerRole, icone: "role", faire: () => router.push(fiche("membres", m.id) + (suite ? "&" : "?") + "changer=1", { scroll: false }) },
                          "separation",
                          { texte: TA.retirerDeLEquipe, icone: "sortir", rouge: true, faire: () => g.retirerMembre(m.id, m.nom || m.courriel) },
                        ]}
                      />
                    )}
                  </span>
                </div>
              ))}
            </TableauCarte>
          )}
          {vue === "invitations" && (
            <TableauCarte
              titres={[TQ.invitation, <Ordi key="r">{TA.role}</Ordi>, <Ordi key="e">{TA.envoyee}</Ordi>, <Ordi key="v">{TA.valableJusqua}</Ordi>, ""]}
              colonnes="minmax(0,1.5fr) 150px minmax(0,1fr) minmax(0,1fr) 44px"
              colonnesTel="minmax(0,1fr) 40px"
              vide={TQ.aucunResultat}
            >
              {tranche(invitationsVues).map((i) => (
                <div key={i.id} className="ke-ligne" data-on={choisi === `invitations/${i.id}` ? "" : undefined}>
                  <Link href={fiche("invitations", i.id)} scroll={false} className="kq-nom" aria-current={choisi === `invitations/${i.id}` ? "page" : undefined}>
                    <Rond icone="envoyer" />
                    <span className="kq-txt">
                      <b>{i.courriel}</b>
                      <span>{i.expiree ? TQ.invitationExpiree : TA.invitationEnAttente}</span>
                    </span>
                  </Link>
                  <Ordi>
                    <Badge>{i.roleNom}</Badge>
                  </Ordi>
                  <Ordi gris>{i.envoyee}</Ordi>
                  <Ordi gris>{i.valable}</Ordi>
                  <span className="kq-plus">
                    {i.retirable && (
                      <MenuLigne
                        nom={TA.gestesPour(i.courriel)}
                        gestes={[
                          { texte: TQ.renvoyerInvitation, icone: "envoyer", faire: () => void g.renvoyer(i.id) },
                          "separation",
                          { texte: TA.retirerLInvitation, icone: "fermer", rouge: true, faire: () => g.retirerInvitation(i.id, i.courriel) },
                        ]}
                      />
                    )}
                  </span>
                </div>
              ))}
            </TableauCarte>
          )}
          {vue === "roles" && (
            <TableauCarte titres={[TA.role, <Ordi key="m">{TA.membres}</Ordi>, ""]} colonnes="minmax(0,2.4fr) minmax(0,1fr) 44px" colonnesTel="minmax(0,1fr) 40px" vide={TQ.aucunResultat}>
              {tranche(rolesVus).map((r) => (
                <div key={r.id} className="ke-ligne" data-on={choisi === `roles/${r.id}` ? "" : undefined}>
                  <Link href={fiche("roles", r.id)} scroll={false} className="kq-nom" aria-current={choisi === `roles/${r.id}` ? "page" : undefined}>
                    <Rond icone="role" />
                    <span className="kq-txt">
                      <b>{r.nom}</b>
                      {r.description && <span>{r.description}</span>}
                    </span>
                  </Link>
                  <Ordi gris>{r.sous}</Ordi>
                  <span className="kq-plus">
                    {r.modifiable && (
                      <MenuLigne
                        nom={TA.gestesPour(r.nom)}
                        gestes={[{ texte: TA.renommer, icone: "modifier", faire: () => setRenommer(r) }, "separation", { texte: TA.supprimer, icone: "corbeille", rouge: true, faire: () => g.supprimerRole(r) }]}
                      />
                    )}
                  </span>
                </div>
              ))}
            </TableauCarte>
          )}
          <BarrePages page={p} pages={pages} precedente={lienPage(p - 1)} suivante={lienPage(p + 1)} />
        </div>
      </section>
      {/* Sans fiche, la page est rendue quand même : rien pour /admin/equipe, le renvoi des adresses d'avant (invitations, roles). */}
      {choisi ? (
        <PanneauDroit etiquette={etiquette} onFermer={() => router.push("/admin/equipe" + suite, { scroll: false })}>
          {children}
        </PanneauDroit>
      ) : (
        children
      )}
      <FenetreNomRole role={renommer} ouvert={!!renommer} onFermer={() => setRenommer(null)} />
      {g.fenetres}
    </div>
  );
}
