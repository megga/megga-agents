// Le connecteur « demo » : une boîte mail et un agenda d'exemple, rangés dans l'instance, pour essayer tout le cycle
// sans compte réel. Les connecteurs directs Gmail, Google Agenda et Outlook (docs/clone-agent/10) prendront sa place,
// avec la même interface ; ils ne garderont dans l'instance que leurs jetons d'accès, chiffrés.

export interface MailDemo {
  sens: "recu" | "envoye";
  de: string;
  a: string;
  sujet: string;
  corps: string;
  ilYa: number; // en heures
}

export function boiteDemo(prenom: string, courriel: string): MailDemo[] {
  const moi = `${prenom} <${courriel}>`;
  return [
    { sens: "envoye", de: moi, a: "Julie Martin <julie.martin@atelier-martin.fr>", sujet: "Devis affiche printemps", corps: `Bonjour Julie,\n\nVoici le devis pour l'affiche. Dites-moi si cela vous convient.\n\nBelle journée,\n${prenom}`, ilYa: 240 },
    { sens: "envoye", de: moi, a: "Marc Dupont <marc@studio-dupont.fr>", sujet: "Planning de la semaine", corps: `Salut Marc,\n\nJe prends le client Martin, tu gardes Lefèvre ?\n\nÀ+\n${prenom}`, ilYa: 200 },
    { sens: "envoye", de: moi, a: "Julie Martin <julie.martin@atelier-martin.fr>", sujet: "Re: Maquette", corps: `Bonjour Julie,\n\nC'est noté, je vous envoie la nouvelle version vendredi.\n\nBelle journée,\n${prenom}`, ilYa: 120 },
    { sens: "recu", de: "Julie Martin <julie.martin@atelier-martin.fr>", a: moi, sujet: "Rendez-vous de jeudi", corps: "Bonjour,\n\nPouvons-nous nous voir jeudi à 10 h pour valider la maquette ?\n\nJulie", ilYa: 3 },
    { sens: "recu", de: "Newsletter Papeterie <info@papeterie-exemple.fr>", a: moi, sujet: "Nos promotions", corps: "Découvrez nos promotions de la semaine.", ilYa: 2 },
  ];
}
