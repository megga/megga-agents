// Le magasin d'une instance : sa base SQLite, sa clé, ses réglages, ses compteurs et ses échéances.
//
// Ce n'est pas le Durable Object lui-même : ses méthodes ne sont donc jamais appelables à distance (RPC). Seules les
// méthodes publiques de Titulaire (instance.ts) le sont.

import { type ConfigClone, configDeDepart, lireConfig } from "../../commun/config";
import type { Connu } from "../../commun/modele";
import { type Offre, OFFRES, SEUIL_ALERTE } from "../../commun/offres";
import type { Env } from "../env";
import * as abonnement from "./abonnement";
import { clesDeZone, Coffre, reenvelopper } from "./chiffrement";
import type { Carte } from "./outils";

export type Ligne = Record<string, SqlStorageValue>;

const ZONE_CLE: Record<string, keyof Env> = { europe: "CLE_ZONE_EUROPE", "etats-unis": "CLE_ZONE_ETATS_UNIS" };

/** Les clés d'une zone (la courante et les anciennes, pendant une rotation), ou null si la zone n'est pas servie. */
export function cleDeZone(env: Env, zone: string): ReturnType<typeof clesDeZone> {
  const nom = ZONE_CLE[zone];
  return nom ? clesDeZone(env[nom] as string | undefined) : null;
}

/**
 * Le titulaire est-il dans la liste du retour à un instant donné (plan F2, src/porte/restauration.ts) ? Tant qu'il y est, son
 * instance se tient pour coupée par MEGGA dès sa construction, quel que soit l'état que le retour lui a rendu : ni alarme ni
 * requête ne peut agir entre le redémarrage et la recoupure. « fermee » (par défaut) : personne.
 */
export function enRestauration(env: Env, titulaire: string | null): boolean {
  if (env.RESTAURATION !== "essai" || !titulaire) return false;
  return (env.RESTAURATION_TITULAIRES ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .includes(titulaire);
}

export class Magasin {
  private coffre: Coffre | null = null;
  /** Les cartes que l'agent d'accueil fait apparaître pendant un tour (un tour à la fois : instance.ts, enSerie). */
  cartes: Carte[] = [];
  /**
   * La tâche de départ qui tourne (lot G, arret.ts, pendant), posée de son départ à sa fin, pour une demande,
   * une reprise ou une routine : une seule à la fois (instance.ts, enSerie). Perdue avec l'instance, comme la tâche elle-même.
   * `arret` : un arrêt demandé, même avant que sa ligne n'existe ; `annules` : les envois que cet arrêt a annulés ; `quoi` : ce
   * qu'elle fait, en clair, pour la ligne du Journal (la demande du titulaire, sans secret, ou le titre de la routine) ;
   * `ligne` : ce texte tel que la ligne le montre, relu (vide s'il n'y a rien à montrer), gardé dès la première lecture ;
   * `preparation` : une reprise dont l'état se lit encore (reprise.ts, preparer), avec la fin de sa tenue (agents.ts, tenir) ;
   * `confiee` : l'agent à qui le clone a confié une tâche, et son objet, le temps que cet agent travaille (delegation.ts) ;
   * `debut` : quand elle a commencé à tourner.
   */
  enCours?: { debut: number; tache: string; relaie?: string; agent: number; genre: "demande" | "reprise" | "routine"; quoi?: string; ligne?: string; arret?: true; annules?: number; preparation?: { fin?: number }; confiee?: { agent: number; objet?: string } };

  /** Poser une carte pour ce tour : une seule fois chacune (même genre, même objet). */
  carte(c: Carte): void {
    if (this.cartes.some((x) => JSON.stringify(x) === JSON.stringify(c) || (x.genre === c.genre && (c.genre === "portrait" || (c.genre === "autonomie" && x.genre === "autonomie" && x.domaine === c.domaine)))))
      return;
    this.cartes.push(c);
  }

  /** Les fiches qu'un oubli est en train d'effacer (faire.ts) : elles ne comptent déjà plus (reparler.ts, nommeurDesRefus). */
  readonly enOubli = new Set<number>();

  constructor(
    readonly ctx: DurableObjectState,
    readonly env: Env,
  ) {}

  sql<T extends Ligne = Ligne>(requete: string, ...params: SqlStorageValue[]): T[] {
    return this.ctx.storage.sql.exec<T>(requete, ...params).toArray();
  }

  /** L'identifiant de la dernière ligne écrite. */
  dernier(): number {
    return this.sql<{ id: number }>("SELECT last_insert_rowid() AS id")[0].id;
  }

  compte(requete: string, ...params: SqlStorageValue[]): number {
    return this.sql<{ n: number }>(requete, ...params)[0].n;
  }

  reglage(cle: string): string | null {
    // La coupure générale de MEGGA (COUPURE_GENERALE, docs/clone-agent/22) vaut une coupure de chaque titulaire : tout ce qui
    // lit « coupe_megga » s'arrête (modèles, actions, envois, ingestion), sans rien écrire dans l'instance.
    if (cle === "coupe_megga" && this.env.COUPURE_GENERALE === "1") return "1";
    // Un titulaire en cours de retour à un instant donné (plan F2) : coupé, même si l'état rendu ne l'est pas.
    if (cle === "coupe_megga" && this.env.RESTAURATION === "essai" && enRestauration(this.env, this.brut("titulaire"))) return "1";
    return this.brut(cle);
  }

  /** Le réglage tel qu'il est gardé dans l'instance, sans la coupure générale. */
  brut(cle: string): string | null {
    return this.sql<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = ?", cle)[0]?.valeur ?? null;
  }

  poser(cle: string, valeur: string | number): void {
    this.sql("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, String(valeur));
  }

  /** Un compteur posé une seule fois (le premier portrait, le premier compte branché) : jamais écrasé. */
  marquer(nom: string, valeur: number): void {
    this.sql("INSERT OR IGNORE INTO compteurs (nom, valeur) VALUES (?, ?)", nom, Math.max(0, Math.round(valeur)));
  }

  /** Les secondes écoulées depuis la naissance de l'instance. */
  depuisNaissance(): number {
    return (Date.now() - Number(this.reglage("cree_le") ?? Date.now())) / 1000;
  }

  compter(nom: string, n = 1): void {
    this.sql("INSERT INTO compteurs (nom, valeur) VALUES (?, ?) ON CONFLICT(nom) DO UPDATE SET valeur = valeur + excluded.valeur", nom, n);
  }

  get titulaire(): string {
    const t = this.reglage("titulaire");
    if (!t) throw new Error("instance non initialisée");
    return t;
  }

  private async ouvrir(): Promise<Coffre> {
    if (this.coffre) return this.coffre;
    const zone = cleDeZone(this.env, this.reglage("zone") ?? "");
    // Une enveloppe sans version date d'avant la rotation : la v1.
    const version = this.reglage("cle_version") ?? "v1";
    const cle = zone?.cles[version];
    if (!zone || !cle) throw new Error("clé de zone absente");
    let enveloppe = this.reglage("cle_enveloppee") ?? "";
    // Une rotation en cours : la clé de données est réenveloppée avec la clé courante, une fois pour toutes.
    if (version !== zone.courante) {
      enveloppe = await reenvelopper(cle, zone.cles[zone.courante], enveloppe, this.titulaire);
      this.poser("cle_enveloppee", enveloppe);
      this.poser("cle_version", zone.courante);
    }
    this.coffre = await Coffre.ouvrir(zone.cles[zone.courante], enveloppe, this.titulaire);
    return this.coffre;
  }

  /** Ouvrir la clé, ce qui la réenveloppe avec la clé de zone courante si une rotation est en cours. */
  async cleCourante(): Promise<void> {
    // La clé déjà ouverte en mémoire ne dit rien de la rotation : elle est relue.
    this.coffre = null;
    await this.ouvrir();
  }

  /** Chiffrer avec la clé du titulaire ; `ou` (table et champ) entre dans les données associées. */
  async c(texte: string, ou: string): Promise<string> {
    return (await this.ouvrir()).chiffrer(texte, ou);
  }

  async d(scelle: string | null, ou: string): Promise<string> {
    return scelle ? (await this.ouvrir()).dechiffrer(scelle, ou) : "";
  }

  /** Chiffrer des octets (lot D, les fichiers des documents) ; les mêmes données associées que `c`. */
  async cOctets(clair: Uint8Array<ArrayBuffer>, ou: string): Promise<Uint8Array<ArrayBuffer>> {
    return (await this.ouvrir()).chiffrerOctets(clair, ou);
  }

  async dOctets(scelle: Uint8Array, ou: string): Promise<Uint8Array<ArrayBuffer>> {
    return (await this.ouvrir()).dechiffrerOctets(scelle, ou);
  }

  /** Oublier la clé en mémoire (après l'effacement). */
  oublierCle(): void {
    this.coffre = null;
  }

  async planifier(genre: string, quand: number, donnees: Record<string, unknown> = {}): Promise<void> {
    this.sql("INSERT INTO echeances (genre, quand, donnees) VALUES (?, ?, ?)", genre, quand, JSON.stringify(donnees));
    const prochaine = this.sql<{ q: number }>("SELECT MIN(quand) AS q FROM echeances")[0]?.q;
    const actuelle = await this.ctx.storage.getAlarm();
    if (prochaine && (!actuelle || prochaine < actuelle)) await this.ctx.storage.setAlarm(prochaine);
  }

  /**
   * Une nouvelle période remet les compteurs de la période à zéro : le mois calendaire, ou, paiement ouvert, la période qui
   * suit la facture (abonnement.periode). Sans abonnement ni essai, rien ne change. Les crédits offerts (le parrainage) ne
   * périment pas : ils servent après ceux de la période et les recharges, et seul ce qui en a été pris s'en retire.
   */
  periode(): void {
    const p = abonnement.periode(this);
    if (!p || this.reglage("periode") === p.cle) return;
    const offerts = Number(this.reglage("credits_offerts") ?? 0);
    const achetes = Number(this.reglage("credits_achetes") ?? 0);
    const usage = Number(this.reglage("usage_credits") ?? 0);
    if ((offerts > 0 || achetes > 0 || usage > 0) && this.reglage("periode")) {
      // Les crédits compris de la période qui se ferme : ceux notés à son ouverture (relevés par une montée d'offre) ; paiement
      // coupé, l'offre comme avant. Ce qui a été pris au-delà des crédits compris et des recharges se retire des offerts, puis
      // des achetés, puis des tranches de l'usage (achetées seulement quand tout le reste était pris) ; le reste payé des
      // tranches rejoint les achetés (lot 3 de l'audit) : rien de payé ne périme.
      // « aucune » (une naissance en paiement ouvert, le paiement recoupé depuis) compte comme « free », comme abonnement.limites.
      const offre = (this.reglage("offre") ?? "free") as Offre;
      const inclus = abonnement.paiementOuvert(this) ? Number(this.reglage("periode_inclus") ?? 0) : (OFFRES[offre === "aucune" ? "free" : offre] ?? OFFRES.free).credits;
      let pris = Math.max(0, Number(this.reglage("credits_utilises") ?? 0) - inclus - Number(this.reglage("recharges") ?? 0));
      const desOfferts = Math.min(offerts, pris);
      pris -= desOfferts;
      const desAchetes = Math.min(achetes, pris);
      pris -= desAchetes;
      this.poser("credits_offerts", offerts - desOfferts);
      this.poser("credits_achetes", achetes - desAchetes + Math.max(0, usage - pris));
    }
    this.poser("periode", p.cle);
    this.poser("periode_debut", p.debut);
    this.poser("periode_fin", p.fin);
    this.poser("periode_inclus", abonnement.inclus(this));
    this.poser("credits_utilises", 0);
    this.poser("recharges", 0);
    this.poser("usage_credits", 0);
    this.poser("usage_montant", 0);
    this.poser("mails_tries", 0);
  }

  /**
   * offerts et achetes : les stocks des crédits offerts et achetés au début de la période, qui ne périment pas (periode) ;
   * usage : les crédits des tranches de l'usage payées pendant la période (lot 3 de l'audit).
   */
  jauge(): { inclus: number; recharges: number; offerts: number; achetes: number; usage: number; utilises: number; reste: number } {
    this.periode();
    const inclus = abonnement.inclusDeLaPeriode(this);
    const recharges = Number(this.reglage("recharges") ?? 0);
    const offerts = Number(this.reglage("credits_offerts") ?? 0);
    const achetes = Number(this.reglage("credits_achetes") ?? 0);
    const usage = Number(this.reglage("usage_credits") ?? 0);
    const utilises = Number(this.reglage("credits_utilises") ?? 0);
    return { inclus, recharges, offerts, achetes, usage, utilises, reste: Math.max(0, inclus + recharges + usage + offerts + achetes - utilises) };
  }

  /**
   * Prévenir le titulaire quand il a utilisé 80 % de ses crédits du mois : une seule notification par mois, même après
   * une recharge qui le ferait repasser sous le seuil.
   */
  async alerteCredits(): Promise<boolean> {
    const j = this.jauge();
    const total = j.inclus + j.recharges + j.offerts;
    // Paiement ouvert, les alertes de la toile (lot 3 de l'audit) : abonnement.alerter, par e-mail.
    if (abonnement.paiementOuvert(this)) return false;
    if (!total || j.utilises < total * SEUIL_ALERTE) return false;
    const periode = this.reglage("periode") ?? "";
    if (this.reglage("alerte_credits") === periode) return false;
    this.poser("alerte_credits", periode);
    this.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", await this.c(`Vous avez utilisé ${Math.round(SEUIL_ALERTE * 100)}\u00a0% de vos crédits du mois.`, "notifications:texte"), Date.now());
    this.compter("alertes_credits");
    return true;
  }

  /** La configuration du clone (commun/config.ts), la même que lit le noyau Python. */
  config(): ConfigClone {
    const c = this.reglage("config");
    if (c) return JSON.parse(c) as ConfigClone;
    // Une instance née avant la configuration commune : ses anciens réglages épars deviennent sa configuration.
    const base = { titulaire: this.titulaire, zone: this.reglage("zone") ?? "", pointDuJour: this.reglage("point_du_jour") ?? undefined };
    let depart: ConfigClone;
    try {
      depart = configDeDepart({ ...base, fuseau: this.reglage("fuseau") ?? undefined });
    } catch {
      // Un ancien fuseau que la configuration refuse : le fuseau par défaut.
      depart = configDeDepart(base);
    }
    const autonomie = this.reglage("autonomie");
    return this.poserConfig({
      ...depart,
      nom_agent: this.reglage("nom_agent") ?? depart.nom_agent,
      clone: { ...depart.clone, niveau: this.reglage("niveau") ?? depart.clone.niveau, autonomie: autonomie ? JSON.parse(autonomie) : depart.clone.autonomie },
    });
  }

  /** Changer la configuration : elle est revalidée avant d'être gardée. */
  poserConfig(c: unknown): ConfigClone {
    const valide = lireConfig(c);
    this.poser("config", JSON.stringify(valide));
    return valide;
  }

  /** La dépense en modèles du jour, en millionièmes de dollar, et si elle a atteint le plafond de l'offre. */
  depenseDuJour(): { depense: number; plafond: number; atteint: boolean } {
    const jour = new Date().toISOString().slice(0, 10);
    const depense = this.reglage("depense_jour") === jour ? Number(this.reglage("depense_micro") ?? 0) : 0;
    const plafond = Math.round(abonnement.limites(this).plafondJour * 1_000_000);
    return { depense, plafond, atteint: depense >= plafond };
  }

  depenser(micro: number): void {
    if (!micro) return;
    const jour = new Date().toISOString().slice(0, 10);
    const avant = this.reglage("depense_jour") === jour ? Number(this.reglage("depense_micro") ?? 0) : 0;
    this.poser("depense_jour", jour);
    this.poser("depense_micro", avant + micro);
    this.compter("cout_micro", micro);
  }

  async prenom(): Promise<string> {
    return this.d(this.reglage("prenom_c"), "reglages:prenom");
  }

  /** Les noms affichés de ses mails envoyés (extraction.ts, garderNoms) ; illisibles, aucun. */
  async nomsAffiches(): Promise<string[]> {
    return this.d(this.reglage("noms_c"), "reglages:noms")
      .then((t) => (t ? (JSON.parse(t) as string[]) : []))
      .catch(() => []);
  }

  /** Les noms sous lesquels le titulaire écrit : son prénom, et ceux-là. */
  async nomsDuTitulaire(): Promise<string[]> {
    return [await this.prenom(), ...(await this.nomsAffiches())];
  }

  async courriel(): Promise<string> {
    return this.d(this.reglage("courriel_c"), "reglages:courriel");
  }

  /** Les valeurs que le sas de la passerelle doit masquer : le titulaire, ses courriels, ses personnes. */
  async connus(): Promise<Connu[]> {
    const l: Connu[] = [{ valeur: await this.prenom(), genre: "titulaire" }];
    const courriel = await this.courriel();
    if (courriel) l.push({ valeur: courriel, genre: "courriel" });
    // L'adresse de la boîte branchée (Google ou Microsoft), quand elle n'est pas celle de l'inscription.
    const boite = this.sql<{ fournisseur: string; jetons_c: string | null }>("SELECT fournisseur, jetons_c FROM comptes WHERE fournisseur IN ('google', 'microsoft')")[0];
    if (boite?.jetons_c) {
      const adresse = (JSON.parse(await this.d(boite.jetons_c, `comptes:${boite.fournisseur}`)) as { courriel?: string }).courriel;
      if (adresse && adresse.toLowerCase() !== courriel.toLowerCase()) l.push({ valeur: adresse, genre: "courriel" });
    }
    for (const p of this.sql<{ nom_c: string; courriel_c: string | null }>("SELECT nom_c, courriel_c FROM personnes")) {
      l.push({ valeur: await this.d(p.nom_c, "personnes:nom"), genre: "personne" });
      if (p.courriel_c) l.push({ valeur: await this.d(p.courriel_c, "personnes:courriel"), genre: "courriel" });
    }
    return l;
  }
}
