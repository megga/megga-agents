// Le détecteur de secrets vit dans commun/secrets.ts : le relais (relais/src/borne.ts) s'en sert aussi, sans dépendre du
// titulaire. Ce fichier le rend sous son ancien chemin, pour ceux qui l'importent déjà. Il reste un renvoi, jamais une
// copie : le titulaire et le relais doivent garder le même détecteur.

export * from "../../commun/secrets";
