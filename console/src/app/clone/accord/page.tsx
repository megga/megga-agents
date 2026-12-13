import type { Metadata } from "next";
import { poppins } from "@/app/admin/police";
import { RetourAccord } from "./retour";

// Le retour d'une page d'accord (sous-lot 26.8), à l'adresse que le clone donne à l'éditeur (ACCORD_RETOUR) : WordPress y revient avec l'identifiant et un mot de passe d'application dans
// l'adresse, WooCommerce avec son issue. Une page vide, sans la coquille du logiciel ni aucun script d'ailleurs : elle efface
// l'adresse, passe le retour à la console, puis ramène à la conversation ou aux Réglages. Jamais de référent (next.config.ts).
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

export default function PageRetourAccord() {
  return (
    <div className={`logiciel-clone ${poppins.variable} grid h-dvh place-items-center bg-c-fond`}>
      <RetourAccord />
    </div>
  );
}
