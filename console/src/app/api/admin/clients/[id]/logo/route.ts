import { atelier } from "@/lib/admin/atelier";
import { detailPhoto } from "@/lib/admin/compte";
import { lireLogo } from "@/lib/admin/fiche";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Le logo de l'entreprise. PUT { type, donnees (base64) } : vérifié ici (type, premiers octets, 512 Ko), puis par l'atelier,
// qui le range et rend { type, octets, version }. DELETE : supprimé. Les mêmes droits que le pays ; le journal garde le type
// et la taille, jamais les données. Un logo de 512 Ko fait 699 052 signes en base64.
const regle = { droit: "clients.creer", client: (p: { id: string }) => p.id } as const;

export const PUT = garde({ ...regle, action: "clients.logo", detail: detailPhoto, corpsMax: { octets: 750_000, refus: TA.logoTropLourd } }, async ({ params, corps }) =>
  atelier.poserLogo(params.id, lireLogo(corps)),
);

export const DELETE = garde({ ...regle, action: "clients.logoSupprime", detail: () => null }, async ({ params }) =>
  atelier.retirerLogo(params.id),
);
