// Les essais de la seconde voie du relevé (outils/releve-cle.mjs), sans réseau : le vrai moteur des Workers d'applications,
// construit pour Node, avec une fausse intégration à la place de Clockify (famille « a »), ou la vraie liste de Brevo à blanc.

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chargerMoteur, gardeReseau, lireCles, moteurDe, permettre } from "./releve-cle.mjs";
import { decider, principal, voieDe } from "./releve-structures.mjs";

const CLE = `essai_${"Kq7wZt3RmX9pLb2V".repeat(2)}`;
const m = await chargerMoteur();

/** Une fausse intégration : une lecture, une écriture, une destruction, et une « lecture » au nom du plancher. */
function fausse({ refus = false } = {}) {
  const appels = [];
  const action = (name, classification, props, rendu) => ({
    name,
    description: name.replaceAll("_", " "),
    classification,
    props,
    run: async (ctx) => {
      appels.push({ name, props: ctx.propsValue, auth: ctx.auth });
      if (refus) throw Object.assign(new Error(`Invalid API key ${CLE}`), { response: { status: 401 } });
      return rendu;
    },
  });
  const integration = {
    auth: { type: "SECRET_TEXT" },
    actions: () => ({
      get_projects: action(
        "get_projects",
        "READ",
        { workspace_id: { type: "SHORT_TEXT", required: true }, limit: { type: "NUMBER" } },
        { data: [{ id: "p-1", name: "Jean Dupont", email: "jean.dupont@exemple.ch", note: `clé ${CLE}` }], [CLE]: 1 },
      ),
      create_project: action("create_project", "WRITE", { name: { type: "SHORT_TEXT", required: true } }, { id: "p-2", name: "Projet" }),
      delete_project: action("delete_project", "DESTRUCTIVE", { project_id: { type: "SHORT_TEXT", required: true } }, { ok: true }),
      send_report: action("send_report", "READ", {}, { ok: true }),
    }),
  };
  const moteur = moteurDe(m, { a: m.creerApplications("a", { clockify: async () => integration }) });
  return { appels, moteur };
}

/** Un fichier de clés de l'opérateur, dans un dossier jetable. */
function fichierCles(contenu, mode = 0o600) {
  const dossier = mkdtempSync(join(tmpdir(), "releve-cles-essai-"));
  const fichier = join(dossier, "releve-cles.json");
  writeFileSync(fichier, JSON.stringify(contenu));
  chmodSync(fichier, mode);
  return { dossier, fichier };
}

/** principal() avec la fausse intégration ; rend le code, les lignes écrites et le fichier relevé s'il y en a un. */
async function lancer(argv, { refus = false, essai = true, mode = 0o600, cles = { clockify: { secret_text: CLE } } } = {}) {
  const { appels, moteur } = fausse({ refus });
  const { dossier, fichier } = fichierCles(cles, mode);
  const sortie = join(dossier, "schemas");
  const lignes = [];
  let moteurCharge = false;
  try {
    const code = await principal(["--application", "clockify", "--pause", "0", "--sortie", sortie, ...argv], {
      essai: () => essai,
      cle: () => {
        throw new Error("la clé du fournisseur n'est jamais lue par la voie à clé");
      },
      compte: () => {
        throw new Error("le compte du fournisseur n'est jamais lu par la voie à clé");
      },
      fichierCles: fichier,
      moteurCle: async () => {
        moteurCharge = true;
        return moteur;
      },
      log: (l) => lignes.push(l),
      erreur: (l) => lignes.push(l),
    });
    let releve = null;
    try {
      releve = readFileSync(join(sortie, "clockify.json"), "utf8");
    } catch {
      releve = null;
    }
    return { code, lignes, appels, releve, moteurCharge };
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

test("à blanc, la vraie liste de Brevo vient du moteur, sans clé et sans appel", async () => {
  const lignes = [];
  const code = await principal(["--application", "brevo", "--a-blanc"], {
    cles: () => {
      throw new Error("lue");
    },
    log: (l) => lignes.push(l),
    erreur: (l) => lignes.push(l),
  });
  assert.equal(code, 0, lignes.join("\n"));
  assert.ok(lignes.includes("list_contacts : appelé (lecture)"));
  assert.ok(lignes.includes("create_email_campaign : non appelé, plancher (exclue_plancher)"));
  assert.match(lignes.at(-1), /Rien n'a été appelé\.$/);
});

test("à blanc, la fausse intégration n'est pas appelée et la clé n'est pas lue", async () => {
  const r = await lancer(["--a-blanc"], { mode: 0o644 });
  assert.equal(r.code, 0, r.lignes.join("\n"));
  assert.equal(r.appels.length, 0);
  assert.deepEqual(r.lignes.slice(0, 4), [
    "create_project : non appelé, ecriture (ecriture_non_nommee)",
    "delete_project : non appelé, plancher (exclue_plancher)",
    "get_projects : appelé (lecture)",
    "send_report : non appelé, plancher (exclue_plancher)",
  ]);
  assert.equal(r.releve, null);
});

test("la lecture est relevée et anonymisée ; l'écriture non nommée et le plancher ne sont pas appelés", async () => {
  const r = await lancer(["--autoriser", "delete_project,send_report"]);
  assert.equal(r.code, 0, r.lignes.join("\n"));
  assert.deepEqual(r.appels.map((x) => x.name), ["get_projects"]);
  // Les arguments viennent du schéma d'entrée ; la clé arrive à l'intégration, comme dans le Worker.
  assert.deepEqual(r.appels[0].props, { workspace_id: "releve-megga", limit: 1 });
  assert.equal(r.appels[0].auth.secret_text, CLE);
  const f = JSON.parse(r.releve);
  assert.equal(f.version_outils, "0.3.4");
  assert.equal(f.outils.get_projects.genre, "lecture");
  assert.ok(!Object.hasOwn(f.outils.get_projects.reponse, "non_relevee"));
  assert.deepEqual(f.outils.create_project.reponse, { non_relevee: "ecriture_non_nommee" });
  assert.deepEqual(f.outils.delete_project.reponse, { non_relevee: "exclue_plancher" });
  assert.deepEqual(f.outils.send_report.reponse, { non_relevee: "exclue_plancher" });
  for (const t of [r.releve, r.lignes.join("\n")]) {
    assert.ok(!t.includes(CLE) && !t.includes("Kq7wZt3R"), "la clé ne sort nulle part");
    assert.ok(!t.includes("Dupont") && !t.includes("jean.dupont@exemple.ch") && !t.includes("p-1"), "aucune valeur du compte");
  }
});

test("une écriture nommée par --autoriser est appelée, seule avec --seulement", async () => {
  const r = await lancer(["--seulement", "create_project", "--autoriser", "create_project"]);
  assert.equal(r.code, 0, r.lignes.join("\n"));
  assert.deepEqual(r.appels.map((x) => [x.name, x.props]), [["create_project", { name: "releve-megga" }]]);
});

test("un fichier de clés plus ouvert que 600 est refusé avant tout chargement et tout appel", async () => {
  const r = await lancer([], { mode: 0o640 });
  assert.equal(r.code, 2);
  assert.equal(r.moteurCharge, false);
  assert.equal(r.appels.length, 0);
  assert.match(r.lignes.join("\n"), /chmod 600/);
});

test("un essai d'anonymisation rouge arrête tout : ni clé lue, ni appel", async () => {
  const r = await lancer([], { essai: false, mode: 0o644 });
  assert.equal(r.code, 2);
  assert.equal(r.moteurCharge, false);
  assert.equal(r.appels.length, 0);
});

test("une clé mal formée est refusée sans que sa valeur soit dite", async () => {
  const r = await lancer([], { cles: { clockify: { secret_text: `${CLE}!` } } });
  assert.equal(r.code, 2);
  assert.equal(r.appels.length, 0);
  const t = r.lignes.join("\n");
  assert.match(t, /champs attendus secret_text/);
  assert.ok(!t.includes("Kq7wZt3R"));
});

test("une clé refusée par l'éditeur arrête le relevé, sans la clé dans aucune sortie", async () => {
  const r = await lancer([], { refus: true });
  assert.equal(r.code, 2);
  assert.equal(r.appels.length, 1);
  const t = `${r.lignes.join("\n")}${r.releve ?? ""}`;
  assert.match(t, /clé d'essai refusée/);
  assert.ok(!t.includes("Kq7wZt3R"));
});

test("le fichier de clés : une application absente, une valeur qui n'est pas un texte", () => {
  const { dossier, fichier } = fichierCles({ clockify: { secret_text: 42 }, autre: { secret_text: CLE } });
  try {
    for (const app of ["clockify", "brevo"])
      assert.throws(
        () => lireCles(app, fichier),
        (e) => !e.message.includes("Kq7wZt3R"),
      );
    assert.deepEqual(lireCles("autre", fichier), { secret_text: CLE });
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

test("la garde du réseau : aucune connexion hors des hôtes permis, ni hors du port 443", async () => {
  gardeReseau();
  const essayer = (o) =>
    new Promise((ok) => {
      const s = net.connect(o);
      s.on("error", (e) => ok(e.message));
      s.on("connect", () => {
        s.destroy();
        ok("connecté");
      });
    });
  permettre([]);
  assert.equal(await essayer({ host: "exemple.invalid", port: 443 }), "sortie refusée");
  permettre(["exemple.invalid"]);
  assert.equal(await essayer({ host: "exemple.invalid", port: 80 }), "sortie refusée");
  assert.equal(await essayer({ host: "127.0.0.1", port: 443 }), "sortie refusée");
  permettre([]);
});

test("la voie : d'office à clé, demandée pour une application des deux voies", () => {
  assert.equal(voieDe("brevo", null), "cle");
  assert.equal(voieDe("odoo", null), "cle");
  assert.equal(voieDe("hubspot", null), "fournisseur");
  assert.throws(() => voieDe("stripe", null), /deux voies/);
  assert.equal(voieDe("stripe", "cle"), "cle");
  assert.throws(() => voieDe("hubspot", "cle"), /pas une application à clé/);
});

test("le plancher lu dans le nom passe par-dessus le classement de la voie", () => {
  const lecture = () => "lecture";
  assert.equal(decider({ slug: "send_digest", tags: [] }, "clockify", { autoriser: ["send_digest"] }, lecture).appeler, false);
  assert.equal(decider({ slug: "get_projects", tags: [] }, "clockify", {}, lecture).genre, "lecture");
});
