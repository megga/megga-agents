// Le lot 4 de la phase 6 de la base (docs/base-cloudflare/phase-6-lot-4.md), avec le vrai binaire de Litestream
// (MEGGA_LITESTREAM_ESSAI) et la vraie réserve de la porte. La fausse console écrit par le vrai code de la console :
// src/lib/donnees/recopie.ts (confirmer, inscrireEffacement) et amorce/compte.mjs (l'effacement d'un compte).
// - D3 : une écriture confirmée survit à une panne brutale juste après l'acquittement ; une recopie retenue rend 503 ;
// - D6 : un compte supprimé (le registre d'abord, l'effacement, la confirmation) ne revient pas par une restauration à
//   un instant d'avant sa suppression : le registre est rejoué par la vraie fonction de la console (amorce/effacements.mjs).
// Sautés sans binaire ; jamais sous MEGGA_LITESTREAM_EXIGE (outils.mjs).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { describe, it } from "node:test";
import { LIGNES_DU_COMPTE } from "../compte.mjs";
import { Banc, attendreQue, litestreamPresent, pause, tuer } from "./outils.mjs";

const skip = litestreamPresent() ? false : "Litestream absent (MEGGA_LITESTREAM_ESSAI)";

const poster = async (port, chemin) => {
  const r = await fetch(`http://127.0.0.1:${port}${chemin}`, { method: "POST", signal: AbortSignal.timeout(60_000) });
  return { statut: r.status, corps: await r.json() };
};
const lire = async (port, chemin) => (await fetch(`http://127.0.0.1:${port}${chemin}`)).json();

/**
 * Le chemin du conteneur vers le registre de l'objet (effacements.megga.internal en production) : POST /inscrire
 * {personne}, passé au registre de la vraie réserve par son harnais. Note ce qu'il reçoit.
 */
async function registreVers(banc, t) {
  const vus = [];
  const s = createServer((req, res) => {
    let corps = "";
    req.on("data", (m) => (corps += m));
    req.on("end", async () => {
      const personne = JSON.parse(corps || "{}").personne;
      vus.push(personne);
      if (req.method !== "POST" || req.url !== "/inscrire" || !/^compte:[\w-]+$/.test(String(personne))) return res.writeHead(400).end();
      const r = await banc.harnais(`effacer?personne=${encodeURIComponent(personne)}`);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ nouvelle: r.nouvelle }));
    });
  });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => s.close());
  return { url: `http://127.0.0.1:${s.address().port}`, vus };
}

/** Le dernier événement amorce_<quoi><fin> du journal d'une amorce : le compte rendu d'un service (« _finie »), ou la restauration d'un démarrage. */
const finDuService = (p, quoi, fin = "_finie") =>
  p
    .journal()
    .split("\n")
    .filter((l) => l.includes(`"evt":"amorce_${quoi}${fin}"`))
    .map((l) => JSON.parse(l))
    .at(-1);

describe("avec Litestream : les écritures confirmées et le registre d'effacements (lot 4)", { skip }, () => {
  it("une écriture confirmée survit à une panne brutale juste après l'acquittement", async (t) => {
    const b = await Banc.ouvrir(t);
    const p = await b.demarrer();
    const r = await poster(b.port, "/ecrire-confirme?texte=confirmee");
    assert.equal(r.statut, 200, JSON.stringify(r.corps));
    assert.ok(r.corps.txid >= 1 && r.corps.ms < 10_000, JSON.stringify(r.corps));
    // Tout de suite après l'acquittement : l'amorce, Litestream et la console tués d'un coup, sans dernière recopie.
    tuer(p);
    await p.fini;
    // Le conteneur suivant efface la base locale et restaure depuis la réserve : la ligne y est.
    await b.demarrer();
    assert.deepEqual(await b.lignes(), ["confirmee"]);
    console.log(JSON.stringify({ mesure: "confirmation, vrai Litestream", ms: r.corps.ms }));
  });

  it("une recopie retenue au-delà du délai : 503, la console continue ; la recopie revenue, la confirmation repasse", async (t) => {
    const b = await Banc.ouvrir(t);
    const p = await b.demarrer();
    await b.harnais("retenir?ms=15000");
    const t0 = Date.now();
    const r = await poster(b.port, "/ecrire-confirme?texte=retenue");
    const duree = Date.now() - t0;
    assert.equal(r.statut, 503, JSON.stringify(r.corps));
    assert.match(r.corps.raison, /recopie/);
    // Le délai entier attendu (10 s, dont 9 s donnés à Litestream), jamais plus : ni un refus pris trop tôt, ni une attente sans fin.
    assert.ok(duree >= 8_000 && duree <= 11_000, `la confirmation attend ${duree} ms`);
    await b.harnais("retenir?ms=0");
    // La console tourne toujours ; l'écriture refusée reste dans la base locale, et part avec la suivante.
    const ok = await attendreQue(async () => (await poster(b.port, "/ecrire-confirme?texte=apres")).statut === 200, 30_000, 500);
    assert.ok(ok, p.journal().slice(-3000));
    assert.deepEqual((await b.lignes()).slice(0, 2), ["retenue", "apres"]);
    console.log(JSON.stringify({ mesure: "confirmation refusée, recopie retenue", duree_ms: duree }));
  });

  it("un compte supprimé ne revient pas par une restauration à un instant d'avant sa suppression ; les sessions des autres sont fermées", async (t) => {
    const b = await Banc.ouvrir(t);
    const registre = await registreVers(b, t);
    const env = { MEGGA_EFFACEMENTS_URL: registre.url };
    const p = await b.demarrer({ env });
    for (const id of ["ondine", "paul"]) assert.equal((await poster(b.port, `/compte?id=${id}`)).statut, 200);
    assert.equal((await poster(b.port, "/ecrire-confirme?texte=avant")).statut, 200);
    await pause(1100);
    const instant = Date.now();
    await pause(1100);
    const e = await poster(b.port, "/effacer-compte?id=ondine");
    assert.equal(e.statut, 200, JSON.stringify(e.corps));
    assert.deepEqual(registre.vus, ["compte:ondine"]);
    assert.deepEqual((await lire(b.port, "/comptes")).comptes, ["paul"]);
    p.kill("SIGTERM");
    assert.equal((await p.fini).code, 0, p.journal());
    await b.harnais("retirer");
    // Une restauration à l'instant d'avant la suppression : la lignée restaurée a encore Ondine ; le service rejoue le
    // registre par la vraie fonction de la console avant d'écrire la lignée neuve.
    const o = await b.harnais(`restaurer?quand=${instant}`);
    assert.ok(o.cible, JSON.stringify(o));
    const s = await b.demarrer({ service: "restauration", attendreSante: false });
    assert.equal((await s.fini).code, 0, s.journal());
    // Le registre rejoué (Ondine, son jeton compris depuis le point 3 du lot 4), puis toutes les sessions fermées (celle de
    // Paul) et tous les jetons (celui de Paul) avant la lignée neuve.
    const fin = finDuService(s, "restauration");
    assert.deepEqual([fin?.effacees, fin?.sessions, fin?.jetons], [1, 1, 1], s.journal());
    await b.harnais("terminer");
    const p2 = await b.demarrer({ env });
    // La lignée neuve est écrite sans Ondine : au démarrage qui suit, le rejeu ne trouve plus rien à effacer.
    assert.equal(finDuService(p2, "restauration", "")?.effacees, 0, p2.journal());
    assert.deepEqual((await lire(b.port, "/comptes")).comptes, ["paul"]);
    assert.deepEqual([(await lire(b.port, "/compte?id=ondine")).lignes, (await lire(b.port, "/compte?id=paul")).lignes], [0, LIGNES_DU_COMPTE.length - 1]); // Paul : tout sauf sa session
    assert.deepEqual(await b.lignes(), ["avant"]);
    // Un démarrage normal, lui, ne ferme rien : une session ouverte après la restauration reste au redémarrage suivant.
    assert.equal((await poster(b.port, "/compte?id=zoe")).statut, 200);
    assert.equal((await poster(b.port, "/ecrire-confirme?texte=apres")).statut, 200);
    p2.kill("SIGTERM");
    assert.equal((await p2.fini).code, 0, p2.journal());
    await b.demarrer({ env });
    assert.deepEqual(await lire(b.port, "/compte?id=zoe"), { lignes: LIGNES_DU_COMPTE.length, jetons: 1 });
  });

  it("le registre injoignable : rien n'est effacé, 503", async (t) => {
    const b = await Banc.ouvrir(t);
    await b.demarrer({ env: { MEGGA_EFFACEMENTS_URL: "http://127.0.0.1:9" } });
    await poster(b.port, "/compte?id=ondine");
    const e = await poster(b.port, "/effacer-compte?id=ondine");
    assert.deepEqual([e.statut, e.corps.raison], [503, "RegistreInjoignable"]);
    assert.deepEqual((await lire(b.port, "/comptes")).comptes, ["ondine"]);
  });
});
