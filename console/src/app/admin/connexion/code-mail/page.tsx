import { redirect } from "next/navigation";
import { CadreEquipe } from "@/components/admin/cadre-equipe";
import { adresseAProuver } from "@/lib/admin/membres";
import { codeMailAttendu, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { entetes, surApp, versConsole } from "@/lib/hotes";
import { CodeMailEquipe } from "./code-mail";
import { connection } from "next/server";

// Le code reçu par e-mail (décision de Julien du 29.11.2026) : un membre de l'équipe entré par son mot de passe seul le donne
// avant d'ouvrir l'admin. Sans session, l'entrée ; une session qui ne l'attend pas (clé d'accès, code de l'application, ou
// code déjà donné), l'admin.
export default async function PageCodeMailEquipe() {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const h = await entetes();
  if (surApp(h)) redirect(versConsole("/admin/connexion", h));
  const s = await session();
  if (!s) redirect("/admin/connexion");
  // Un membre qui n'a pas encore prouvé son adresse reste ici, même si sa session ne porte pas la marque (lib/admin/garde.ts).
  if (!codeMailAttendu(s) && !(await adresseAProuver(await pret(), s.user.id))) redirect("/admin");
  return (
    <CadreEquipe>
      <CodeMailEquipe />
    </CadreEquipe>
  );
}

// Rendue à la demande, après la vérification de la session.
export const instant = false;
