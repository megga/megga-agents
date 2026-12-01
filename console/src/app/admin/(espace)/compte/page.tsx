import { redirect } from "next/navigation";

// L'adresse d'avant le lot D5 : Mon compte est dans les Réglages.
export default function AvantD5() {
  redirect("/admin/reglages/compte");
}
