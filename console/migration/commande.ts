// La migration de la base de la console, en commande (phase 6, lot 6), pour le service « migration » de l'amorce (lot 3),
// comme python -m noyau.migration pour une cellule du noyau. Depuis console/ :
//
//   node --conditions=react-server --disable-warning=ExperimentalWarning --import ./scripts/chargeur.mjs migration/commande.ts copier /data/base.db
//   … migration/commande.ts verifier /data/base.db
//   … migration/commande.ts revenir /data/base.db
//
// L'adresse de la base Neon de la console arrive par l'environnement (DATABASE_URL_NEON, posée par l'objet pour ce seul
// service), jamais en argument. Sur l'entrée standard, en JSON : le registre d'effacements ({registre}) pour copier et
// revenir, et pour revenir les empreintes de Neon que l'objet garde ({neon}, facultatives) ; les empreintes de la copie
// ({neon, attendu, touchees}) pour verifier. Le résumé sort en une ligne JSON sur la
// sortie standard ; un refus sort sur la sortie d'erreur, en une ligne JSON, sa raison seule, et la commande rend 1 (2 pour
// un usage faux). Rien ne sort qu'on ne puisse journaliser : ni l'adresse, ni une valeur, ni une trace (une trace de pg peut
// citer l'hôte).

const USAGE = "usage : migration/commande.ts copier|verifier|revenir <chemin absolu de la base SQLite>";

// Les bibliothèques (Better Auth, pg) n'écrivent rien, dès leur chargement : ni une ligne parasite avant le résumé, ni un
// texte qui citerait l'hôte. D'où l'import de la migration après ces lignes.
for (const m of ["log", "info", "warn", "error", "debug", "trace"] as const) console[m] = () => undefined;

/** Une ligne JSON, écrite en entier avant la sortie. */
function ecrire(flux: NodeJS.WriteStream, objet: unknown): Promise<void> {
  return new Promise((ok) => flux.write(`${JSON.stringify(objet)}\n`, () => ok()));
}

let raisonDe = (e: unknown): string => (e instanceof Error ? e.name : "erreur");

async function refuser(e: unknown): Promise<never> {
  await ecrire(process.stderr, { evt: "migration_refus", raison: raisonDe(e) });
  process.exit(1);
}

// Une erreur qui échapperait à tout ne sort que par sa raison, jamais par une trace.
process.on("uncaughtException", (e) => void refuser(e));
process.on("unhandledRejection", (e) => void refuser(e));

async function lireEntree(): Promise<Record<string, unknown>> {
  if (process.stdin.isTTY) return {};
  let texte = "";
  for await (const morceau of process.stdin) texte += String(morceau);
  let x: unknown;
  try {
    x = JSON.parse(texte.trim() || "{}");
  } catch {
    x = null;
  }
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("entrée illisible");
  return x as Record<string, unknown>;
}

const [action, chemin] = process.argv.slice(2);
if (!["copier", "verifier", "revenir"].includes(action ?? "") || !chemin || process.argv.length !== 4) {
  await ecrire(process.stderr, { evt: "migration_usage", usage: USAGE });
  process.exit(2);
}

try {
  const { Refus, copier, raison, revenir, verifier } = await import("./migration");
  // Le rejeu du registre : la fonction même de la suppression en ligne et de l'amorce (relecture de la phase 6, point 5).
  const { rejouerRegistre: rejouer } = await import("../amorce/compte.mjs");
  raisonDe = raison;
  const entree = await lireEntree();
  const neon = process.env.DATABASE_URL_NEON;
  const registre = entree.registre as Parameters<typeof copier>[0]["registre"];
  // Le retour exige les empreintes de Neon que l'objet garde (relecture de la phase 6, point 8 ; de la PR 315) : sans elles,
  // rien ne dit que Neon n'a pas changé depuis la copie.
  if (action === "revenir" && (entree.neon === undefined || entree.neon === null)) {
    throw new Refus("empreintes de Neon absentes : rien ne dit que Neon n'a pas changé depuis la copie ; rien n'est ramené");
  }
  const resume =
    action === "copier"
      ? await copier({ neon, chemin, registre, rejouer })
      : action === "verifier"
        ? await verifier({ neon, chemin, neonAttendu: entree.neon, attendu: entree.attendu, touchees: entree.touchees })
        : await revenir({ neon, chemin, registre, rejouer, neonAttendu: entree.neon });
  await ecrire(process.stdout, { evt: `migration_${action}`, ...resume });
  process.exit(0);
} catch (e) {
  await refuser(e);
}

export {};
