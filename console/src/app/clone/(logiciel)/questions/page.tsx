import { redirect } from "next/navigation";

// Les questions du clone vivent dans Apprendre (Q12 de l'audit) : l'adresse d'avant y mène.
export default async function PageQuestions() {
  redirect("/clone/apprendre");
}

export const instant = false;
