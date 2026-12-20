import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as demander } from "@/app/api/clone/premiers-pas/dictee/route";
import {
  barres,
  base64,
  ECHANTILLONS_MORCEAU,
  type EtatDictee,
  etatInitial,
  type Evenement,
  joindre,
  lireJeton,
  lireMessage,
  morceau,
  Reechantillonneur,
  relancer,
  TRANCHES_MAX,
  transition,
} from "@/components/clone/premiers-pas/dictee";
import { oublierSessions } from "@/lib/clone";
import { adresseSure, refusDe } from "@/lib/clone-dictee";
import { LIMITES } from "@/lib/clone-premiers-pas";

// La dictée de l'écran 3 (lot O4) : la route du jeton contre une porte simulée, puis la machine d'état du bouton « Dicter »,
// la lecture des messages de la transcription en direct et le son ramené à 16 kHz. Aucun appel réel.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => {
  const titulaireDe = async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null);
  const titulaireDuCompte = async (r: Request, exige = false) => {
    const compte = r.headers.get("x-megga-compte");
    if (exige && compte === null) return null;
    const t = await titulaireDe();
    return t && (compte === null || compte === t.utilisateur) ? t : null;
  };
  return { titulaireDe, titulaireDuCompte };
});

const JETON = "jeton_essai-123456";
const ADRESSE = `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&audio_format=pcm_16000&commit_strategy=vad&token=${JETON}`;
type Appel = { chemin: string; corps?: unknown; entetes: Headers };
const porte = { appels: [] as Appel[], reponse: () => Response.json({ jeton: JETON, adresse: ADRESSE, secondes: 30, reste: { compte: 240 } }) };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.reponse = () => Response.json({ jeton: JETON, adresse: ADRESSE, secondes: 30, reste: { compte: 240 } });
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ chemin: `${init.method ?? "GET"} ${u.pathname}`, corps: init.body ? JSON.parse(String(init.body)) : undefined, entetes: new Headers(init.headers) });
      return u.pathname === "/dictee/jeton" ? porte.reponse() : Response.json({ erreur: "introuvable" }, { status: 404 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const requete = (o: { origine?: string | null; compte?: string | null; adresse?: string } = {}) => {
  const h: Record<string, string> = {};
  if (o.origine !== null) h.origin = o.origine ?? "https://app.megga.ai";
  if (o.compte !== null) h["x-megga-compte"] = o.compte ?? "u1";
  if (o.adresse) h["x-forwarded-for"] = o.adresse;
  return new Request("https://app.megga.ai/api/clone/premiers-pas/dictee", { method: "POST", headers: h });
};

describe("la route du jeton de la dictée", () => {
  it("refuse une origine étrangère et un onglet sans compte, sans appeler la porte, jamais en cache", async () => {
    for (const r of [requete({ origine: "https://ailleurs.exemple" }), requete({ origine: null })]) {
      const x = await demander(r);
      expect(x.status).toBe(403);
      expect(x.headers.get("cache-control")).toBe("no-store");
    }
    etat.titulaire = null;
    const sans = await demander(requete());
    expect(sans.status).toBe(401);
    expect(sans.headers.get("cache-control")).toBe("no-store");
    etat.titulaire = "t_essai";
    const autre = await demander(requete({ compte: null }));
    expect(autre.status).toBe(401);
    expect(porte.appels).toHaveLength(0);
  });

  it("demande une tranche de 30 s avec l'adresse du visiteur, et rend l'adresse et les secondes, rien d'autre", async () => {
    const x = await demander(requete({ adresse: "203.0.113.7" }));
    expect(x.status).toBe(200);
    expect(x.headers.get("cache-control")).toBe("no-store");
    expect(await x.json()).toEqual({ adresse: ADRESSE, secondes: 30 });
    expect(porte.appels).toHaveLength(1);
    expect(porte.appels[0].chemin).toBe("POST /dictee/jeton");
    expect(porte.appels[0].corps).toEqual({ secondes: 30 });
    // auCloneDepuis : l'adresse relayée, signée, lue dans les en-têtes de la requête reçue.
    const h = porte.appels[0].entetes;
    expect(h.get("x-megga-adresse-client")).toBe("203.0.113.7");
    expect(h.get("x-megga-adresse-le")).toMatch(/^\d+$/);
    expect(h.get("x-megga-adresse-signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("sans adresse dans la requête, la porte est appelée sans elle (elle refusera : sans_adresse)", async () => {
    porte.reponse = () => Response.json({ erreur: "requête refusée", code: "sans_adresse" }, { status: 400 });
    const x = await demander(requete());
    expect(porte.appels[0].entetes.get("x-megga-adresse-client")).toBeNull();
    expect(x.status).toBe(503);
    expect(await x.json()).toEqual({ refus: "indisponible" });
  });

  it("traduit chaque refus de la porte, jamais en cache", async () => {
    const cas: [number, Record<string, unknown>, number, string][] = [
      [429, { code: "quota", epuise: "compte", reste: { compte: 0 } }, 429, "compte"],
      [429, { code: "quota", epuise: "adresse", reste: { compte: 120 }, reprise: 1 }, 429, "adresse"],
      [429, { code: "quota", epuise: "compte-et-adresse", reste: { compte: 0 } }, 429, "compte"],
      [429, { code: "quota", epuise: "autre" }, 503, "indisponible"],
      [503, { code: "sans_cle" }, 503, "indisponible"],
      [502, { code: "service" }, 503, "indisponible"],
      [403, { code: "coupe" }, 503, "indisponible"],
      [403, { code: "accueil_termine" }, 503, "indisponible"],
      [400, { code: "sans_adresse" }, 503, "indisponible"],
      [500, {}, 503, "indisponible"],
    ];
    for (const [statut, corps, attendu, refus] of cas) {
      porte.reponse = () => Response.json({ erreur: "refus", ...corps }, { status: statut });
      const x = await demander(requete({ adresse: "203.0.113.7" }));
      expect(x.status, JSON.stringify(corps)).toBe(attendu);
      expect(x.headers.get("cache-control")).toBe("no-store");
      expect(await x.json()).toEqual({ refus });
    }
  });

  it("refuse une réponse de la porte qui n'a pas la forme attendue", async () => {
    const mauvaises: unknown[] = [
      { adresse: ADRESSE.replace("wss://", "ws://"), secondes: 30 },
      { adresse: ADRESSE.replace("api.elevenlabs.io", "api.elevenlabs.io.ailleurs.exemple"), secondes: 30 },
      { adresse: `${ADRESSE}&autre=1`, secondes: 30 },
      { adresse: ADRESSE.replace("commit_strategy=vad", "commit_strategy=manual"), secondes: 30 },
      { adresse: ADRESSE.replace(JETON, "court"), secondes: 30 },
      { adresse: `${ADRESSE}#x`, secondes: 30 },
      { adresse: ADRESSE, secondes: 301 },
      { adresse: ADRESSE, secondes: 9 },
      { adresse: ADRESSE, secondes: "60" },
      { adresse: ADRESSE },
      { secondes: 30 },
      [],
    ];
    for (const m of mauvaises) {
      porte.reponse = () => Response.json(m);
      const x = await demander(requete({ adresse: "203.0.113.7" }));
      expect(x.status, JSON.stringify(m)).toBe(503);
      expect(await x.json()).toEqual({ refus: "indisponible" });
    }
    expect(adresseSure(ADRESSE)).toBe(ADRESSE);
    expect(refusDe(429, "quota", "compte")).toEqual({ refus: "compte" });
  });

  it("une porte injoignable : la dictée indisponible", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("réseau"))));
    const x = await demander(requete({ adresse: "203.0.113.7" }));
    expect(x.status).toBe(503);
    expect(x.headers.get("cache-control")).toBe("no-store");
    expect(await x.json()).toEqual({ refus: "indisponible" });
  });
});

/** Une suite d'événements depuis un état. */
const jouer = (depart: EtatDictee, ...evs: Evenement[]) => evs.reduce(transition, depart);

describe("la machine d'état du bouton « Dicter »", () => {
  it("pret, ecoute, transcription, corrige : le provisoire à part, le texte final dans le champ", () => {
    let e = etatInitial("");
    expect(e.phase).toBe("pret");
    e = transition(e, { type: "clic" });
    expect(e).toMatchObject({ phase: "ecoute", session: 1, texte: "" });
    e = transition(e, { type: "partiel", session: 1, texte: "Je suis" });
    expect(e).toMatchObject({ phase: "transcription", texte: "", provisoire: "Je suis" });
    // Le provisoire remplace le précédent ; la phrase finie s'ajoute au texte.
    e = jouer(e, { type: "partiel", session: 1, texte: "Je suis graphiste" }, { type: "valide", session: 1, texte: " Je suis graphiste." });
    expect(e).toMatchObject({ phase: "transcription", texte: "Je suis graphiste.", provisoire: "" });
    e = jouer(e, { type: "partiel", session: 1, texte: "à Lausanne" }, { type: "clic" });
    // L'arrêt au bouton : la phrase en cours est écrite, la phrase finie attendue la remplace une fois.
    expect(e).toMatchObject({ phase: "corrige", texte: "Je suis graphiste. à Lausanne", provisoire: "" });
    e = transition(e, { type: "valide", session: 1, texte: "À Lausanne." });
    expect(e).toMatchObject({ phase: "corrige", texte: "Je suis graphiste. À Lausanne.", attente: null });
    // Une phrase en retard après la fin de l'attente : ignorée.
    expect(transition(e, { type: "valide", session: 1, texte: "encore" })).toBe(e);
  });

  it("garde le texte déjà écrit au clavier, et ne le remplace pas s'il est corrigé pendant l'attente", () => {
    let e = jouer(etatInitial("Graphiste"), { type: "clic" }, { type: "partiel", session: 1, texte: "à Genève" }, { type: "clic" });
    expect(e.texte).toBe("Graphiste à Genève");
    e = transition(e, { type: "saisie", texte: "Graphiste à Genève, indépendante" });
    e = transition(e, { type: "valide", session: 1, texte: "à Genève." });
    expect(e.texte).toBe("Graphiste à Genève, indépendante");
  });

  it("ignore ce qui arrive d'une écoute finie, et la saisie pendant l'écoute", () => {
    const e = jouer(etatInitial(""), { type: "clic" }, { type: "clic" }, { type: "clic" });
    expect(e).toMatchObject({ phase: "ecoute", session: 2 });
    expect(transition(e, { type: "partiel", session: 1, texte: "ancienne" })).toBe(e);
    expect(transition(e, { type: "refus", session: 1, refus: "compte" })).toBe(e);
    expect(transition(e, { type: "saisie", texte: "x" })).toBe(e);
  });

  it("un double clic rapide ne lance pas deux écoutes : le deuxième arrête la première, jamais une deuxième en parallèle", () => {
    const e = jouer(etatInitial(""), { type: "clic" }, { type: "clic" });
    expect(e).toMatchObject({ phase: "pret", session: 1 });
  });

  it("une tranche fermée pendant que la personne parle : une autre s'ouvre sans perdre le texte", () => {
    let e = jouer(etatInitial(""), { type: "clic" }, { type: "valide", session: 1, texte: "Je fais" }, { type: "partiel", session: 1, texte: "des sites" });
    expect(relancer({ phase: e.phase, voixRecente: true, tranches: 1 })).toBe(true);
    e = transition(e, { type: "tranche", session: 1 });
    expect(e).toMatchObject({ phase: "transcription", session: 1, texte: "Je fais des sites", provisoire: "" });
    e = transition(e, { type: "partiel", session: 1, texte: "web" });
    expect(e.provisoire).toBe("web");
    // Silence, ou trop de tranches : l'écoute s'arrête.
    expect(relancer({ phase: e.phase, voixRecente: false, tranches: 1 })).toBe(false);
    expect(relancer({ phase: e.phase, voixRecente: true, tranches: TRANCHES_MAX })).toBe(false);
    expect(relancer({ phase: "corrige", voixRecente: true, tranches: 1 })).toBe(false);
    e = transition(e, { type: "arret", session: 1 });
    expect(e).toMatchObject({ phase: "corrige", texte: "Je fais des sites web", attente: null });
  });

  it("un plafond ou une panne arrête l'écoute sur son état, le texte gardé ; le bouton éteint ne fait plus rien", () => {
    for (const [refus, phase] of [
      ["compte", "quota-compte"],
      ["adresse", "quota-adresse"],
      ["indisponible", "indisponible"],
    ] as const) {
      const e = jouer(etatInitial(""), { type: "clic" }, { type: "partiel", session: 1, texte: "Boulanger" }, { type: "refus", session: 1, refus });
      expect(e).toMatchObject({ phase, texte: "Boulanger", provisoire: "" });
      expect(transition(e, { type: "clic" })).toBe(e);
      // Le champ reste au clavier.
      expect(transition(e, { type: "saisie", texte: "Boulangère" })).toMatchObject({ phase, texte: "Boulangère" });
    }
  });

  it("le micro refusé : l'icône barrée, dès l'arrivée ou à la demande", () => {
    expect(transition(etatInitial(""), { type: "micro-refuse" }).phase).toBe("refuse");
    const e = jouer(etatInitial(""), { type: "clic" }, { type: "micro-refuse", session: 1 });
    expect(e.phase).toBe("refuse");
    expect(transition(e, { type: "clic" })).toBe(e);
  });

  it("s'arrête proprement à 2 000 caractères, sans rien dépasser", () => {
    const presque = "a".repeat(LIMITES.travail - 10);
    let e = jouer(etatInitial(presque), { type: "clic" }, { type: "valide", session: 1, texte: "bcdefghij" });
    expect(e).toMatchObject({ phase: "corrige", texte: `${presque} bcdefghij` });
    expect(e.texte).toHaveLength(LIMITES.travail);
    e = jouer(etatInitial(presque), { type: "clic" }, { type: "partiel", session: 1, texte: "un provisoire trop long" });
    expect(e.phase).toBe("corrige");
    expect(e.texte).toHaveLength(LIMITES.travail);
    expect(e.texte.startsWith(`${presque} un provis`)).toBe(true);
    // Le champ plein : le bouton ne lance plus rien.
    const plein = etatInitial("a".repeat(LIMITES.travail));
    expect(transition(plein, { type: "clic" })).toBe(plein);
    expect(joindre("a".repeat(LIMITES.travail), "b")).toHaveLength(LIMITES.travail);
    // Le champ plein à la fin d'une tranche : l'écoute s'arrête, aucune autre tranche (relancer le refuse).
    const fin = transition({ phase: "transcription", session: 1, texte: presque, provisoire: "x".repeat(20), attente: null }, { type: "tranche", session: 1 });
    expect(fin.phase).toBe("corrige");
    expect(fin.texte).toHaveLength(LIMITES.travail);
    expect(relancer({ phase: fin.phase, voixRecente: true, tranches: 1 })).toBe(false);
  });

  it("joindre sépare d'une espace, sans en doubler", () => {
    expect(joindre("", "  Bonjour ")).toBe("Bonjour");
    expect(joindre("Bonjour", "Camille")).toBe("Bonjour Camille");
    expect(joindre("Bonjour\n", "Camille")).toBe("Bonjour\nCamille");
    expect(joindre("Bonjour", "  ")).toBe("Bonjour");
  });
});

describe("le protocole de la transcription en direct", () => {
  it("lit la réponse de la route : une socket chiffrée et ses secondes, ou le refus", () => {
    expect(lireJeton(200, { adresse: ADRESSE, secondes: 30 })).toEqual({ adresse: ADRESSE, secondes: 30 });
    expect(lireJeton(200, { adresse: "https://ailleurs", secondes: 30 })).toEqual({ refus: "indisponible" });
    expect(lireJeton(200, { adresse: ADRESSE, secondes: 0 })).toEqual({ refus: "indisponible" });
    expect(lireJeton(429, { refus: "compte" })).toEqual({ refus: "compte" });
    expect(lireJeton(429, { refus: "adresse" })).toEqual({ refus: "adresse" });
    expect(lireJeton(503, { refus: "indisponible" })).toEqual({ refus: "indisponible" });
    expect(lireJeton(500, null)).toEqual({ refus: "indisponible" });
  });

  it("lit les messages du service", () => {
    expect(lireMessage(JSON.stringify({ message_type: "partial_transcript", text: "Je" }))).toEqual({ type: "partiel", texte: "Je" });
    expect(lireMessage(JSON.stringify({ message_type: "committed_transcript", text: "Je suis." }))).toEqual({ type: "valide", texte: "Je suis." });
    expect(lireMessage("null")).toEqual({ type: "autre" });
    expect(lireMessage("3")).toEqual({ type: "autre" });
    expect(lireMessage(JSON.stringify({ message_type: "session_started", session_id: "x" }))).toEqual({ type: "autre" });
    expect(lireMessage(JSON.stringify({ message_type: "session_time_limit_exceeded", error: "x" }))).toEqual({ type: "fin" });
    for (const t of ["auth_error", "quota_exceeded", "rate_limited", "transcriber_error", "error"]) expect(lireMessage(JSON.stringify({ message_type: t, error: "x" }))).toEqual({ type: "panne" });
    expect(lireMessage("pas du json")).toEqual({ type: "autre" });
    expect(lireMessage(new ArrayBuffer(4))).toEqual({ type: "autre" });
  });

  it("envoie le son en base64, petit-boutiste, à 16 kHz ; un morceau vide clôt la phrase", () => {
    const pcm = new Int16Array([1, -1, 0x7fff, -0x8000]);
    expect(Buffer.from(base64(pcm), "base64")).toEqual(Buffer.from([1, 0, 0xff, 0xff, 0xff, 0x7f, 0x00, 0x80]));
    expect(JSON.parse(morceau(pcm))).toEqual({ message_type: "input_audio_chunk", audio_base_64: base64(pcm), commit: false, sample_rate: 16000 });
    expect(JSON.parse(morceau(null, true))).toEqual({ message_type: "input_audio_chunk", audio_base_64: "", commit: true, sample_rate: 16000 });
  });

  it("ramène 48 kHz à 16 kHz par morceaux de 100 ms, sans rien perdre d'un appel à l'autre", () => {
    const r = new Reechantillonneur(48_000);
    // 0,15 s à 48 kHz : un morceau complet de 1 600 échantillons, et 800 qui attendent.
    const entree = new Float32Array(7_200).fill(0.5);
    const sortis = r.pousser(entree);
    expect(sortis).toHaveLength(1);
    expect(sortis[0]).toHaveLength(ECHANTILLONS_MORCEAU);
    expect(sortis[0][0]).toBe(Math.round(0.5 * 0x7fff));
    expect(r.pousser(new Float32Array(2_400).fill(-1))).toHaveLength(1);
    expect(r.vider()).toBeNull();
    // 44,1 kHz : un pas qui n'est pas entier.
    const r44 = new Reechantillonneur(44_100);
    expect(r44.pousser(new Float32Array(44_100)).reduce((n, m) => n + m.length, 0) + (r44.vider()?.length ?? 0)).toBeGreaterThanOrEqual(15_999);
  });

  it("tire quatre barres du spectre de la voix, de 0,2 à 1", () => {
    expect(barres(new Uint8Array(256), 48_000, 512)).toEqual([0.2, 0.2, 0.2, 0.2]);
    expect(barres(new Uint8Array(256).fill(255), 48_000, 512)).toEqual([1, 1, 1, 1]);
    const grave = new Uint8Array(256);
    grave.fill(200, 2, 4);
    const [a, b, c, d] = barres(grave, 48_000, 512);
    expect(a).toBeGreaterThan(b);
    expect(c).toBe(0.2);
    expect(d).toBe(0.2);
  });
});
