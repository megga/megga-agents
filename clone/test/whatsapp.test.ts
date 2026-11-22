// WhatsApp (lot C1.5c) : un seul numéro MEGGA ; chaque titulaire y relie son numéro par un code demandé depuis l'app.
// Meta est simulé : ses appels sont signés comme les siens, les réponses de MEGGA partent vers la garde, qui les note.

import { createExecutionContext, env, runInDurableObject, SELF, waitOnExecutionContext } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import porte from "../src/index";
import { instanceDe } from "../src/porte/instances";
import { pourWhatsapp, TW } from "../src/porte/whatsapp";
import { hmac } from "../src/titulaire/chiffrement";

const JETON = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
const NUMERO = "+33 6 12 34 56 78";
let n = 0;

const interne = async (chemin: string, c: unknown) =>
  (await SELF.fetch(`https://clone.megga.ai${chemin}`, { method: "POST", headers: { authorization: `Bearer ${JETON}` }, body: JSON.stringify(c) })).json() as Promise<any>;

async function naitre(courriel: string): Promise<string> {
  return (await interne("/interne/titulaires", { courriel, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } })).titulaire;
}

/** Un appel de Meta : un message texte (ou d'un autre genre) du numéro donné, signé ou non. */
async function meta(de: string, contenu: { texte?: string; genre?: string }, o: { signe?: boolean; id?: string } = {}) {
  const corps = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { messages: [{ from: de.replace(/\D/g, ""), id: o.id ?? `wamid.${++n}`, type: contenu.genre ?? "text", ...(contenu.texte ? { text: { body: contenu.texte } } : {}) }] } }] }],
  });
  const signature = o.signe === false ? "sha256=00" : `sha256=${await hmac("secret-app-meta-essai", corps)}`;
  const ctx = createExecutionContext();
  const r = await porte.fetch(new Request("https://clone.megga.ai/whatsapp", { method: "POST", headers: { "x-hub-signature-256": signature }, body: corps }), env, ctx);
  await waitOnExecutionContext(ctx);
  return r;
}

/** Ce que MEGGA a écrit sur WhatsApp : [destinataire, texte]. */
async function envois(): Promise<[string, string][]> {
  const j = (await (await env.GARDE.fetch("https://x/__journal")).json()) as { hote: string; chemin: string; corps: string }[];
  return j
    .filter((x) => x.hote === "graph.facebook.com")
    .map((x) => JSON.parse(x.corps))
    .map((c: { to: string; text: { body: string } }) => [c.to, c.text.body]);
}

beforeEach(async () => {
  await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
});

describe("WhatsApp", () => {
  it("l'abonnement de Meta : le bon jeton rend le défi, un autre est refusé", async () => {
    const v = (jeton: string) => SELF.fetch(`https://clone.megga.ai/whatsapp?hub.mode=subscribe&hub.verify_token=${jeton}&hub.challenge=defi-42`);
    const r = await v("verification-essai");
    expect([r.status, await r.text()]).toEqual([200, "defi-42"]);
    expect((await v("autre")).status).toBe(403);
  });

  it("sans la signature de Meta : 401, rien n'est fait", async () => {
    expect((await meta(NUMERO, { texte: "Bonjour" }, { signe: false })).status).toBe(401);
    expect(await envois()).toEqual([]);
  });

  it("relier son numéro par le code de l'app, puis parler à son clone ; le même message de Meta n'est traité qu'une fois", async () => {
    const titulaire = await naitre("wa1@exemple.fr");
    expect(await interne("/interne/whatsapp/etat", { titulaire })).toEqual({ branche: true, relie: null });
    const { code, lien } = await interne("/interne/whatsapp/code", { titulaire });
    expect(code).toMatch(/^MEGGA-[A-HJ-NP-Z2-9]{12}$/);
    expect(lien).toBe(`https://wa.me/41790000000?text=${code}`);

    expect((await meta(NUMERO, { texte: code })).status).toBe(200);
    expect(await envois()).toEqual([["33612345678", TW.relie]]);
    expect(await interne("/interne/whatsapp/etat", { titulaire })).toEqual({ branche: true, relie: "78" });
    // Le code ne sert qu'une fois.
    await meta("+33 7 00 00 00 01", { texte: code });
    expect((await envois()).at(-1)).toEqual(["33700000001", TW.codeInvalide]);

    await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
    await meta(NUMERO, { texte: "Je préfère les réunions le matin." }, { id: "wamid.unique" });
    await meta(NUMERO, { texte: "Je préfère les réunions le matin." }, { id: "wamid.unique" });
    expect(await envois()).toEqual([["33612345678", "D'accord."]]);
    const c = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => o.conversation());
    expect(c.map((e) => [e.auteur, e.canal])).toEqual([["titulaire", "whatsapp"], ["clone", "whatsapp"]]);
    // En base, pas un numéro en clair.
    const brut = JSON.stringify(await env.ANNUAIRE.prepare("SELECT * FROM whatsapp_numeros").all());
    expect(brut).not.toContain("612345678");
  });

  it("un numéro inconnu ne touche aucun clone ; un message sans texte reçoit une phrase courte", async () => {
    await meta("+33 6 99 99 99 99", { texte: "Bonjour" });
    expect(await envois()).toEqual([["33699999999", TW.inconnu]]);
    const titulaire = await naitre("wa2@exemple.fr");
    const { code } = await interne("/interne/whatsapp/code", { titulaire });
    await meta("+33 6 11 11 11 11", { texte: code });
    await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
    await meta("+33 6 11 11 11 11", { genre: "audio" });
    expect(await envois()).toEqual([["33611111111", TW.texteSeulement]]);
  });

  it("un nouveau numéro remplace l'ancien ; délier et effacer retirent le lien", async () => {
    const titulaire = await naitre("wa3@exemple.fr");
    await meta("+33 6 22 22 22 22", { texte: (await interne("/interne/whatsapp/code", { titulaire })).code });
    await meta("+33 6 33 33 33 33", { texte: (await interne("/interne/whatsapp/code", { titulaire })).code });
    expect((await interne("/interne/whatsapp/etat", { titulaire })).relie).toBe("33");
    await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
    await meta("+33 6 22 22 22 22", { texte: "Bonjour" });
    expect((await envois())[0]).toEqual(["33622222222", TW.inconnu]);
    expect(await interne("/interne/whatsapp/delier", { titulaire })).toEqual({ delie: true });
    expect((await interne("/interne/whatsapp/etat", { titulaire })).relie).toBeNull();
    await meta("+33 6 33 33 33 33", { texte: (await interne("/interne/whatsapp/code", { titulaire })).code });
    await interne("/interne/effacer", { titulaire });
    expect(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM whatsapp_numeros WHERE titulaire = ?").bind(titulaire).first("n")).toBe(0);
  });

  it("une réponse de classe A n'est jamais écrite sur WhatsApp", () => {
    expect(pourWhatsapp("Voici votre IBAN : FR76 3000 6000 0112 3456 7890 189")).toBe(TW.voirApp);
    expect(pourWhatsapp("D'accord.")).toBe("D'accord.");
  });
});
