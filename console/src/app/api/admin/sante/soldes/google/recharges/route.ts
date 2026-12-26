import { Refus } from "@/lib/agents";
import { peutSaisirRecharge } from "@/lib/admin/acces";
import { garde } from "@/lib/admin/garde";
import { saisirRecharge } from "@/lib/admin/soldes";
import { jourDuJour, lireRecharge } from "@/lib/admin/soldes-vue";
import { TA } from "@/lib/admin/textes";

// Santé (toile, Sante.dc.html, bloc Soldes) : « Saisir une recharge » du solde estimé de Google. La fenêtre envoie ce qui est
// tapé, { montant, date } : le montant de 0,01 à 999 999,99, la date JJ.MM.AAAA, un jour qui existe, pas après aujourd'hui
// (en UTC, comme la porte) et pas plus de 400 jours avant. La route le lit comme la fenêtre (soldes-vue.ts) et le passe à la
// porte du clone, qui garde la recharge et le solde. Le droit : clients.voir, puis l'un des deux droits qui règlent les alertes
// ou les tarifs sur un périmètre complet (peutSaisirRecharge) : la toile ne retire le « + » qu'au rôle Lecture.
// Le journal garde le jour de la recharge, jamais son montant (comme les tarifs : le Journal se lit sans couts.voir).

export const POST = garde(
  {
    droit: "clients.voir",
    action: "soldes.recharge",
    cible: () => "fournisseur:google",
    detail: (corps) => {
      const r = lireRecharge(corps, jourDuJour());
      return r ? { date: r.date } : null;
    },
  },
  async ({ acces, corps }) => {
    if (!peutSaisirRecharge(acces)) throw new Refus(403, TA.sansDroit);
    const recharge = lireRecharge(corps, jourDuJour());
    if (!recharge) throw new Refus(400, TA.rechargeInvalide);
    await saisirRecharge(recharge);
    return { ok: true };
  },
);
