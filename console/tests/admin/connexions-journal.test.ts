import { betterAuth } from "better-auth";
import { beforeEach, describe, expect, it } from "vitest";
import { issue } from "@/lib/admin/journal-vue";
import { TA } from "@/lib/admin/textes";
import { optionsAuth } from "@/lib/auth";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre } from "./aides";

// Chaque connexion d'un membre de l'équipe se note au journal de l'admin, avec son moyen (qui entre encore avec un mot de
// passe seul se voit) ; un mot de passe refusé pour l'adresse d'un membre aussi. Rien pour un compte qui n'est pas membre.

const OUVERTE = { CONSOLE_INSCRIPTION: "ouverte" };
const SECRET = "secret-des-essais-de-la-console-assez-long";

const creerAuth = (b: Base) => betterAuth({ ...optionsAuth(b, OUVERTE), secret: SECRET });
let db: Base;
let auth: ReturnType<typeof creerAuth>;
beforeEach(async () => {
  db = await baseEssai();
  auth = creerAuth(db);
});

const inscrire = async (email: string) => (await auth.api.signUpEmail({ body: { name: "X", email, password: "un-bon-mot-de-passe" } })).user.id;
const connecter = (email: string, password = "un-bon-mot-de-passe") =>
  auth.handler(new Request("http://localhost/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost", "x-megga-ville": "Gen%C3%A8ve" },
    body: JSON.stringify({ email, password }),
  }));
const journal = () => db.tous<{ qui: string; action: string; resultat: string; detail: string | null }>("SELECT qui, action, resultat, detail FROM admin_journal ORDER BY id");

describe("les connexions de l'équipe au journal", () => {
  it("une connexion d'un membre : le moyen et la ville ; celle de l'équipe attend le code reçu par e-mail (code-mail.test.ts)", async () => {
    const client = await inscrire("client@exemple.fr");
    await membre(db, { utilisateur: client, role: "administration", externe: true, perimetre: ["garage-essai"] });
    expect((await connecter("client@exemple.fr")).status).toBe(200);
    const chef = await inscrire("chef@megga.test");
    await membre(db, { utilisateur: chef, role: "superadmin" });
    expect((await connecter("chef@megga.test")).status).toBe(200);
    expect(await journal()).toEqual([
      { qui: client, action: "compte.connexion", resultat: "ok", detail: JSON.stringify({ moyen: TA.moyensConnexion.motDePasse, ville: "Genève" }) },
    ]);
  });

  it("un mot de passe refusé pour l'adresse d'un membre, quelle que soit la casse ; sa raison se lit", async () => {
    const id = await inscrire("chef@megga.test");
    await membre(db, { utilisateur: id, role: "superadmin" });
    expect((await connecter("Chef@Megga.test", "pas-le-bon")).status).toBe(401);
    const [l] = await journal();
    expect(l).toEqual({ qui: id, action: "compte.connexionRefusee", resultat: "refuse identifiants", detail: JSON.stringify({ ville: "Genève" }) });
    expect(issue(l.resultat)).toEqual({ genre: "refuse", texte: TA.refuseCourt, raison: TA.raisons.identifiants });
    expect(TA.actionsJournal["compte.connexionRefusee"]).toBe(TA.actionsJournal["compte.connexion"]);
  });

  it("rien pour un compte qui n'est pas membre, ni pour une adresse inconnue", async () => {
    await inscrire("titulaire@exemple.fr");
    expect((await connecter("titulaire@exemple.fr")).status).toBe(200);
    expect((await connecter("titulaire@exemple.fr", "pas-le-bon")).status).toBe(401);
    expect((await connecter("personne@exemple.fr", "pas-le-bon")).status).toBe(401);
    expect(await journal()).toEqual([]);
  });
});
