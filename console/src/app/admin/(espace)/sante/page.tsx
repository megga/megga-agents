import Link from "next/link";
import { Bandeau } from "@/components/admin/erreurs";
import { BOUTON2, TetePage } from "@/components/admin/pieces";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";
import { peut, peutReglerAlertes, peutSaisirRecharge, voitReglesAlertes } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { atelierRepond, recopieConsole, SEUIL_RECOPIE_S } from "@/lib/admin/atelier-sante";
import { gardePage } from "@/lib/admin/garde";
import { briqueOuverte, briques, santeAtelier, santeEntreprises, santeSauvegardes, type NomBrique, type PointSante } from "@/lib/admin/sante";
import { compterAlertes, lireSoldes } from "@/lib/admin/soldes";
import { vueSolde } from "@/lib/admin/soldes-vue";
import { TA } from "@/lib/admin/textes";
import { TV } from "@/lib/admin/textes-vue";
import { EcranSante } from "./ecran";

// Santé (toile Console MEGGA, Sante.dc.html, 06.12.2026) : ce qui demande un regard maintenant, brique par brique. Les
// entreprises (clients.voir, bornées au périmètre) : le relevé chiffré du jour, les clients de l'atelier et l'état des alertes
// envoyées. L'atelier (sa santé, GET /sante) et les sauvegardes de la base de la console (l'écart de recopie) valent pour toute
// la plateforme : seul un périmètre complet les voit, comme les règles des alertes. La porte, les clones, l'historique de 7
// jours et les gestes de redémarrage ne sont relevés nulle part : ils n'y sont pas. Les soldes des fournisseurs (Telnyx,
// ElevenLabs, Google) se posent sous la phrase, pour toute la plateforme aussi : un périmètre complet seulement ; un solde bas,
// vide ou indisponible compte dans la phrase (lib/admin/soldes.ts).

export default async function PageSante() {
  const a = await gardePage("clients.voir");
  const complet = voitReglesAlertes(a);
  const [releve, liste, alertes, repond, recopie, soldes] = await Promise.all([
    ouRefus(atelier.releves(1)),
    ouRefus(atelier.clients()),
    complet ? ouRefus(atelier.alertesEnvoyees()) : null,
    complet ? atelierRepond() : null,
    complet ? recopieConsole() : null,
    complet ? lireSoldes() : null,
  ]);
  const maintenant = new Date().getTime();
  const entrees: Partial<Record<NomBrique, PointSante[]>> = {};
  if (repond !== null) entrees.atelier = santeAtelier(repond, peut(a, "journal.voir"));
  // Sans relevé, rien ne se dit des entreprises : leur brique n'est pas montrée (le bandeau dit pourquoi).
  if (!(releve instanceof RefusChamps)) {
    entrees.entreprises = santeEntreprises(a, {
      releve,
      clients: liste instanceof RefusChamps ? null : liste.clients,
      alertes: !alertes || alertes instanceof RefusChamps ? null : alertes,
      maintenant,
    }).points;
  }
  if (recopie) entrees.sauvegardes = santeSauvegardes(recopie, SEUIL_RECOPIE_S, maintenant);
  const lesBriques = briques(entrees);
  // Un fournisseur bas, vide ou indisponible compte parmi les points à regarder, comme un point d'une brique.
  const n = lesBriques.reduce((t, b) => t + b.points.length, 0) + (soldes ? compterAlertes(soldes) : 0);
  return (
    <div className="ko-ecran sl">
      <MarquePagePleine />
      <TetePage titre={TV.sante}>
        {complet && (
          <Link href="/admin/reglages/alertes" className={BOUTON2}>
            {TV.reglesAlertes}
          </Link>
        )}
      </TetePage>
      <div className="sl-corps">
        <div className="sl-col">
          {releve instanceof RefusChamps && (
            <div className="mb-6">
              <Bandeau>{releve.message}</Bandeau>
            </div>
          )}
          {liste instanceof RefusChamps && !(releve instanceof RefusChamps) && (
            <div className="mb-6">
              <Bandeau etat="warn">{TA.clientsIllisibles}</Bandeau>
            </div>
          )}
          {/* « Tout fonctionne » ne se dit pas sans relevé. */}
          {(n > 0 || !(releve instanceof RefusChamps)) && <p className="sl-phrase">{TV.pointsARegarder(n)}</p>}
          <EcranSante
            briques={lesBriques}
            ouverte={briqueOuverte(lesBriques)}
            pause={peutReglerAlertes(a)}
            soldes={soldes ? soldes.map(vueSolde) : null}
            recharge={peutSaisirRecharge(a)}
          />
        </div>
      </div>
    </div>
  );
}

export const instant = false;
