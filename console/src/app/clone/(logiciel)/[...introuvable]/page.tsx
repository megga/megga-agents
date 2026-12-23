import { notFound } from "next/navigation";

// Une adresse du logiciel qui n'existe pas (un ancien favori comme /clone/portrait, retiré par N1) : sans cet attrape-tout,
// Next.js sert la page introuvable de la racine, celle de la console de MEGGA. Ici, notFound() donne celle du logiciel
// (not-found.tsx voisin), sous la coquille et dans le thème du titulaire. Les adresses existantes passent avant.
export default function AdresseInconnue(): never {
  notFound();
}

export const instant = false;
