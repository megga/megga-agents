// Un refus de la migration, et la raison d'une erreur, sûre à journaliser : jamais une adresse, un mot de passe ou une valeur.

/** Une étape refusée ; sa raison est sûre à journaliser (des noms de tables et de colonnes, des comptes, jamais une valeur). */
export class Refus extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Refus";
  }
}

/**
 * La raison d'un échec : la nôtre (Refus) ; d'une erreur de Postgres, son code SQLSTATE, sa table et sa contrainte, jamais
 * son texte (« invalid input syntax … : "<valeur>" », un DETAIL qui cite une clé) ; d'une erreur réseau, son code
 * (ECONNREFUSED, ENOTFOUND : le texte cite l'hôte) ; de SQLite, son code et son texte générique ; sinon, son type seul.
 */
export function raison(e: unknown): string {
  if (e instanceof Refus) return e.message.slice(0, 200);
  const x = (typeof e === "object" && e !== null ? e : {}) as Record<string, unknown>;
  const code = typeof x.code === "string" ? x.code : "";
  if (/^[0-9A-Z]{5}$/.test(code) && typeof x.severity === "string") {
    return [`Postgres ${code}`, x.table, x.constraint].filter((v) => typeof v === "string" && v).join(", ").slice(0, 200);
  }
  if (code === "ERR_SQLITE_ERROR") return `SQLite : ${typeof x.errstr === "string" ? x.errstr : "erreur"}`.slice(0, 200);
  if (/^ERR_[A-Z0-9_]+$/.test(code)) return code;
  if (/^E[A-Z0-9_]+$/.test(code)) return `connexion : ${code}`;
  return e instanceof Error ? e.name : "erreur";
}
