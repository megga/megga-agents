import { filtrerClients, peutCreerClient, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { drapeau } from "@/lib/admin/drapeaux";
import { carteDe, trierCartes } from "@/lib/admin/entreprises";
import { gardePage } from "@/lib/admin/garde";
import { paysTries } from "@/lib/admin/pays";
import type { ClientReleve } from "@/lib/admin/releves";
import { etatClient } from "@/lib/admin/suivi";
import { CadreEntreprises, PrechargeEntreprises, type ListeLue, type PaysVu } from "./cadre";

// Les entreprises (toile Console MEGGA, Entreprises.dc.html, 06.12.2026) : la liste en cartes, dix par page, son résumé à
// droite, et le dossier de l'entreprise choisie en grande fenêtre au-dessus d'elle. La liste vient de l'atelier, bornée au
// périmètre côté serveur ; l'état de chacune, du relevé chiffré du jour (une seule lecture pour toutes, aucun conteneur
// réveillé). La liste se lit en même temps que le dossier, non avant lui (cadre.tsx).

/** La liste, lue dans l'atelier et bornée au périmètre du membre. */
async function lireListe(a: Acces): Promise<ListeLue> {
  const [r, releves] = await Promise.all([ouRefus(atelier.clients()), ouRefus(atelier.releves(1))]);
  if (r instanceof RefusChamps) return { cartes: [], erreur: r.message, porteMuette: false };
  const parId = new Map<string, ClientReleve>(releves instanceof RefusChamps ? [] : releves.clients.map((x) => [x.id, x]));
  const maintenant = new Date();
  const cartes = filtrerClients(a, r.clients).map((c) => carteDe(c, parId.get(c.id) ?? null, maintenant, etatClient(c).conteneur === "arrete"));
  return { cartes: trierCartes(cartes), erreur: null, porteMuette: !r.porte };
}

/** Les pays du filtre, avec leur drapeau rond (servi comme un fichier du build). */
const paysVus = (): PaysVu[] => paysTries().map((p) => ({ ...p, drap: drapeau(p.code) }));

// Le préchargement de la barre ne voit que ce qui se rend avant la garde : PrechargeEntreprises y fait venir le code de l'écran, rien d'autre.
// La garde et les données restent dans ListeGardee, rendu à chaque requête (gardePage revérifie la session et le droit).
export default function ListeEtDossier({ children }: LayoutProps<"/admin/entreprises">) {
  return (
    <>
      <PrechargeEntreprises />
      <ListeGardee>{children}</ListeGardee>
    </>
  );
}

async function ListeGardee({ children }: { children: React.ReactNode }) {
  const a = await gardePage("clients.voir");
  return (
    <CadreEntreprises liste={lireListe(a)} pays={paysVus()} peutCreer={peutCreerClient(a)}>
      {children}
    </CadreEntreprises>
  );
}

export const instant = false;
