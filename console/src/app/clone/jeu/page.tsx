import { redirect } from "next/navigation";

// Le jeu « Qui a écrit ça ? » se joue dans Apprendre (comme la toile du logiciel) : l'ancienne adresse y mène.
export default function PageJeu() {
  redirect("/clone/apprendre");
}
