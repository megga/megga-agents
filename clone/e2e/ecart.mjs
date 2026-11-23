#!/usr/bin/env node
// L'écart dû au sas, mesuré (lot C3.6, docs/clone-agent/17-essais-c3.md) : un titulaire d'essai, une boîte synthétique
// (jamais une vraie boîte), ses envoyés lus, puis deux brouillons par fil (par le sas vers Claude, sans sas sur les modèles
// maison) comparés à la vraie réponse. Des nombres seulement. Le titulaire d'essai est effacé à la fin, même en erreur.
//
//   e2e/demarrer.sh        puis  node e2e/ecart.mjs   le faux modèle : la mécanique seulement
//   e2e/demarrer.sh reel   puis  node e2e/ecart.mjs   la vraie Claude et Workers AI (quelques centimes)
//
// FILS : le nombre de fils comparés (10 par défaut, 20 au plus) ; BOITE : la boîte synthétique (camille par défaut).

const PORTE = process.env.PORTE_URL || "http://127.0.0.1:8787";
const FILS = Math.min(20, Math.max(1, Number(process.env.FILS) || 10));
const BOITE = /^[a-z]+$/.test(process.env.BOITE ?? "") ? process.env.BOITE : "camille";

async function porte(chemin, { jeton, corps, methode } = {}) {
  const r = await fetch(`${PORTE}${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const c = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${chemin} : ${r.status} ${c.erreur ?? ""}`);
  return c;
}

const { jeton } = await porte("/inscription", {
  corps: { courriel: `ecart-${Date.now()}@exemple.fr`, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } },
});
try {
  const lien = new URL((await porte("/comptes/lien", { jeton, corps: { service: "gmail" } })).url);
  await porte("/comptes/retour", { jeton, corps: { code: `code-boite-${BOITE}`, etat: lien.searchParams.get("state") } });
  await porte("/sources", { jeton, corps: { genre: "gmail_envoyes" }, methode: "PUT" });
  // Les lots se suivent par l'alarme, une seconde l'un après l'autre ; sans lecture finie, aucune mesure.
  let etat = "";
  for (let i = 0; i < 300 && (etat === "" || etat === "en_cours"); i++) {
    etat = (await porte("/sources", { jeton })).find((x) => x.genre === "gmail_envoyes")?.etat ?? "absente";
    if (etat === "en_cours") await new Promise((f) => setTimeout(f, 1000));
  }
  if (etat !== "finie") throw new Error(`La lecture des envoyés n'est pas finie (${etat}) : aucune mesure.`);
  // Une recherche lit vingt envoyés au plus : « fils » dit combien ont vraiment été comparés.
  const r = await porte("/essais/ecart", { jeton, corps: { n: FILS } });
  console.log(JSON.stringify(r, null, 2));
} finally {
  await porte("/compte", { jeton, methode: "DELETE" }).catch((e) => console.error(`Effacement : ${e.message}`));
}
