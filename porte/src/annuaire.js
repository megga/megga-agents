// L'annuaire des clients (D1) : numéro WhatsApp vers client (s'il en a un), zone, configuration.
// Rien de secret ici : les secrets d'un client sont dans le stockage de son objet.
import { identifiantReserve } from "./recopie.js";

const ID = /^[a-z0-9][a-z0-9-]{1,62}$/;
const NUMERO = /^\d{6,30}$/;

export async function clientParNumero(db, numeroId) {
  const l = await db.prepare("SELECT id, zone, config FROM clients WHERE numero_id = ? AND actif = 1").bind(numeroId).first();
  return l ? { id: l.id, zone: l.zone } : null;
}

export async function clientParId(db, id) {
  // R46 : un nom absent n'est jamais le mot « undefined », qui a la forme d'un identifiant.
  if (!ID.test(String(id ?? "")) || identifiantReserve(id)) return null;
  const l = await db.prepare("SELECT id, zone, config FROM clients WHERE id = ? AND actif = 1").bind(id).first();
  return l ? { id: l.id, zone: l.zone, config: l.config } : null;
}

export const idValide = (id) => ID.test(String(id ?? ""));

/** Tous les clients de l'annuaire et leur état, sans leur configuration. */
export async function lister(db) {
  const { results } = await db.prepare("SELECT id, numero_id, zone, actif, version, maj_le FROM clients ORDER BY id").all();
  return results ?? [];
}

export class RefusAnnuaire extends Error {
  constructor(statut, message) {
    super(message);
    this.statut = statut;
  }
}

/**
 * Inscrit (ou remplace) la configuration en service d'un client, venue de l'atelier.
 * La porte ne vérifie que ce qu'elle lit elle-même ; le reste a été validé par le noyau.
 */
export async function inscrire(db, id, { version, config } = {}) {
  if (!ID.test(String(id))) throw new RefusAnnuaire(400, "identifiant");
  // megga, atelier et console nomment les autres propriétaires de bases (plan de la base chez Cloudflare, 5.2) ; neon,
  // le dossier des exports finaux de Neon (retiré le 14.12.2026 ; plan, 6.6).
  if (identifiantReserve(id)) throw new RefusAnnuaire(400, "identifiant réservé");
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new RefusAnnuaire(400, "configuration : un objet");
  if (config.id !== id) throw new RefusAnnuaire(400, "configuration d'un autre client");
  if (!Number.isInteger(version) || version < 1) throw new RefusAnnuaire(400, "version");
  // Sans WhatsApp, un client ne sert que par API (lot 6.6) : pas de numéro dans l'annuaire.
  const numero = config.whatsapp == null ? null : config.whatsapp.numero_id;
  if (numero !== null && !NUMERO.test(String(numero ?? ""))) throw new RefusAnnuaire(400, "numéro WhatsApp");
  const avant = await db.prepare("SELECT zone FROM clients WHERE id = ?").bind(id).first();
  // L'objet d'un client vit dans la juridiction de sa zone : changer de zone, c'est le déménager.
  if (avant && avant.zone !== config.zone) throw new RefusAnnuaire(409, "changement de zone : déménagement, pas un réglage");
  const pris = numero !== null && (await db.prepare("SELECT id FROM clients WHERE numero_id = ? AND id != ?").bind(numero, id).first());
  if (pris) throw new RefusAnnuaire(409, "numéro déjà servi par un autre client");
  await db
    .prepare(
      "INSERT INTO clients (id, numero_id, zone, config, actif, version, maj_le) VALUES (?, ?, ?, ?, 1, ?, datetime('now')) " +
        "ON CONFLICT(id) DO UPDATE SET numero_id = excluded.numero_id, zone = excluded.zone, config = excluded.config, " +
        "actif = 1, version = excluded.version, maj_le = excluded.maj_le",
    )
    .bind(id, numero, config.zone, JSON.stringify(config), version)
    .run();
}

/**
 * L'incarnation de la cellule d'un client (migrations/0005_incarnation.sql), lue au démarrage de la cellule sur l'option
 * B. Rend la valeur, ou null.
 */
export async function incarnationDe(db, id) {
  if (!ID.test(String(id ?? ""))) throw new Error("identifiant");
  const l = await db.prepare("SELECT incarnation FROM clients WHERE id = ?").bind(id).first();
  if (!l) throw new Error("client inconnu");
  return l.incarnation ?? null;
}

/** Inscrit l'incarnation tirée par l'objet, seulement si la colonne est vide ou porte déjà la même. */
export async function inscrireIncarnation(db, id, incarnation) {
  if (!ID.test(String(id ?? "")) || !/^[0-9a-f]{32}$/.test(String(incarnation))) throw new Error("incarnation");
  const r = await db
    .prepare("UPDATE clients SET incarnation = ? WHERE id = ? AND (incarnation IS NULL OR incarnation = ?)")
    .bind(incarnation, id, incarnation)
    .run();
  if (!r?.meta?.changes) throw new Error("incarnation : l'annuaire en porte une autre");
}
