// La liste fermée du relais dans les essais (ENTREPRISES_RELAIS), lue par vitest.config.ts et par les essais. Aucune valeur réelle.
import { createHmac } from "node:crypto";
import { ENTREPRISES_ESSAI } from "./entreprises/reglages.ts";

/** L'empreinte `relais:` d'une entreprise d'essai, comme `empreintesDe` la calcule (entreprises/src/porte/routage.ts). */
export const empreinteRelais = (entreprise: string, cle = ENTREPRISES_ESSAI.CLE_EMPREINTES_ENTREPRISES) => createHmac("sha256", cle).update(`relais:${entreprise}`).digest("hex");

/** Trois entreprises ; la première est en pleine rotation, avec son ancienne empreinte et la nouvelle. La troisième a un serveur (faux-modeles.js). */
export const LISTE_ESSAI = [
  { empreintes: [empreinteRelais("cabinet-1"), empreinteRelais("cabinet-1", "cle-suivante")], adresse: "https://gestes.exemple.test/mcp", whatsapp: ["100000000000042"], instagram: ["17841400000000042"] },
  { empreintes: [empreinteRelais("cabinet-2")], adresse: "https://autre.exemple.test/mcp", whatsapp: ["100000000000043"], instagram: [] },
  { empreintes: [empreinteRelais("cabinet-serveur")], adresse: "https://serveur.exemple.test/mcp", whatsapp: [], instagram: [] },
];
