// Le magasin d'une instance : sa base SQLite, sa clé, ses réglages, ses compteurs et ses échéances.
//
// Ce n'est pas le Durable Object lui-même : ses méthodes ne sont donc jamais appelables à distance (RPC). Seules les
// méthodes publiques de Titulaire (instance.ts) le sont.

import { type ConfigClone, configDeDepart, lireConfig } from "../../commun/config";
import type { Connu } from "../../commun/modele";
import { type Offre, OFFRES, PART_PLAFOND_PAYE, SEUIL_ALERTE, TRANCHE } from "../../commun/offres";
import type { Env } from "../env";
import { clesDeZone, Coffre, reenvelopper } from "./chiffrement";
import type { Carte } from "./outils";

export type Ligne = Record<string, SqlStorageValue>;

const ZONE_CLE: Record<string, keyof Env> = { europe: "CLE_ZONE_EUROPE", "etats-unis": "CLE_ZONE_ETATS_UNIS" };

/** Les clés d'une zone (la courante et les anciennes, pendant une rotation), ou null si la zone n'est pas servie. */
export function cleDeZone(env: Env, zone: string): ReturnType<typeof clesDeZone> {
  const nom = ZONE_CLE[zone];
  return nom ? clesDeZone(env[nom] as string | undefined) : null;
}

export class Magasin {
  private coffre: Coffre | null = null;
  /** Les cartes que l'agent d'accueil fait apparaître pendant un tour (un tour à la fois : instance.ts, enSerie). */
  cartes: Carte[] = [];
  /** Qui veut voir chaque carte dès qu'elle est posée (le flux AG-UI de l'accueil), pendant ce tour seulement. */
  surCarte?: (c: Carte) => void;

  /** Poser une carte pour ce tour : une seule fois chacune (même genre, même objet). */
  carte(c: Carte): void {
    if (this.cartes.some((x) => JSON.stringify(x) === JSON.stringify(c) || (x.genre === c.genre && (c.genre === "portrait" || (c.genre === "autonomie" && x.genre === "autonomie" && x.domaine === c.domaine)))))
      return;
    this.cartes.push(c);
    this.surCarte?.(c);
  }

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
   * La période des crédits en cours : le mois calendaire (« 2026-11 ») ; pour un abonné, le mois qui court depuis la date
   * anniversaire de son premier paiement (« 2026-11-28 »), comme sa facture chez Stripe. Sans elle, un abonné du 28 aurait
   * deux mois de crédits en quatre jours pour un seul paiement (docs/clone-agent/22).
   */
  clePeriode(t = Date.now()): string {
    const debut = Number(this.reglage("periode_debut") ?? 0);
    return debut > 0 ? debutDePeriode(debut, t) : new Date(t).toISOString().slice(0, 7);
  }

  /**
   * Une nouvelle période remet les compteurs du mois à zéro. Les crédits des tranches de dépassement payées et pas encore
   * utilisés passent à la suivante, avec la part du plafond qu'ils ont payée : rien de payé ne se perd (docs/clone-agent/22).
   */
  periode(): void {
    const mois = this.clePeriode();
    if (this.reglage("periode") !== mois) {
      const tranches = Number(this.reglage("tranches_credits") ?? 0);
      let reportes = 0;
      let payeReporte = 0;
      if (tranches > 0) {
        // Les crédits se prennent dans l'ordre : compris, recharges, puis tranches. Ce qui reste est donc d'abord aux tranches.
        const inclus = (OFFRES[(this.reglage("offre") ?? "free") as Offre] ?? OFFRES.free).credits;
        const reste = inclus + Number(this.reglage("recharges") ?? 0) + tranches - Number(this.reglage("credits_utilises") ?? 0);
        reportes = Math.max(0, Math.min(tranches, reste));
        payeReporte = Math.round((Number(this.reglage("tranches_paye") ?? 0) * reportes * 100) / tranches) / 100;
      }
      this.poser("periode", mois);
      this.poser("credits_utilises", 0);
      this.poser("recharges", 0);
      this.poser("mails_tries", 0);
      this.poser("paye_mois", 0);
      this.poser("tranches_credits", reportes);
      this.poser("tranches_paye", payeReporte);
      this.poser("tranches_mois", 0);
    }
  }

  /** La jauge : `recharges` compte tous les crédits achetés de la période (recharges et tranches de dépassement). */
  jauge(): { inclus: number; recharges: number; utilises: number; reste: number } {
    this.periode();
    const inclus = (OFFRES[(this.reglage("offre") ?? "free") as Offre] ?? OFFRES.free).credits;
    const recharges = Number(this.reglage("recharges") ?? 0) + Number(this.reglage("tranches_credits") ?? 0);
    const utilises = Number(this.reglage("credits_utilises") ?? 0);
    return { inclus, recharges, utilises, reste: Math.max(0, inclus + recharges - utilises) };
  }

  /**
   * Le dépassement du titulaire (commun/offres.ts, TRANCHE) : choisi ou non, son plafond du mois (null : sans limite), ce qu'il
   * a payé en tranches cette période, et si la tranche suivante est à prélever.
   */
  depassement(): { actif: boolean; plafond: number | null; payeMois: number; prixCredit: number | null; creditsTranche: number; demandee: boolean; refuse: boolean; aPrelever: boolean } {
    const j = this.jauge();
    const o = OFFRES[(this.reglage("offre") ?? "free") as Offre] ?? OFFRES.free;
    const prixCredit = o.prixCreditDepassement;
    const actif = this.reglage("depassement") === "1" && prixCredit !== null;
    const brut = this.reglage("depassement_plafond");
    const plafond = brut === null || brut === "" ? null : Number(brut);
    const payeMois = Number(this.reglage("tranches_mois") ?? 0);
    const creditsTranche = prixCredit ? Math.floor(TRANCHE / prixCredit) : 0;
    // Une demande vaut 24 heures : sans paiement ni refus d'ici là, le clone la redemande.
    const demandee = Date.now() - Number(this.reglage("tranche_demandee_le") ?? 0) < 86_400_000;
    const refuse = this.reglage("tranche_refusee") === this.reglage("periode");
    const aPrelever = actif && !demandee && !refuse && j.reste <= Math.ceil(creditsTranche / 5) && (plafond === null || payeMois + TRANCHE <= plafond);
    return { actif, plafond, payeMois, prixCredit, creditsTranche, demandee, refuse, aPrelever };
  }

  /**
   * Après chaque tâche payée : demander la tranche suivante quand il le faut (une ligne de l'annuaire, que la console lit et
   * prélève chez Stripe), et prévenir à 80 % du plafond du dépassement, une fois par période.
   */
  async demanderTranche(): Promise<boolean> {
    const d = this.depassement();
    const periode = this.reglage("periode") ?? "";
    if (d.actif && d.plafond !== null && d.payeMois >= d.plafond * SEUIL_ALERTE && this.reglage("alerte_depassement") !== periode) {
      this.poser("alerte_depassement", periode);
      this.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", await this.c(`Vous avez utilisé ${Math.round(SEUIL_ALERTE * 100)}\u00a0% du plafond que vous avez choisi pour continuer à l'usage ce mois-ci.`, "notifications:texte"), Date.now());
    }
    if (!d.aPrelever) return false;
    this.poser("tranche_demandee_le", Date.now());
    try {
      await this.env.ANNUAIRE.prepare("INSERT INTO tranches (titulaire, montant, demandee_le) VALUES (?, ?, ?) ON CONFLICT(titulaire) DO UPDATE SET montant = excluded.montant, demandee_le = excluded.demandee_le")
        .bind(this.titulaire, TRANCHE, Date.now())
        .run();
    } catch {
      // L'annuaire injoignable : la demande sera refaite après la tâche suivante.
      this.poser("tranche_demandee_le", 0);
      console.log(JSON.stringify({ instance: "tranche-non-demandee" }));
      return false;
    }
    this.compter("tranches_demandees");
    return true;
  }

  /**
   * Prévenir le titulaire quand il a utilisé 80 % de ses crédits du mois : une seule notification par mois, même après
   * une recharge qui le ferait repasser sous le seuil.
   */
  async alerteCredits(): Promise<boolean> {
    await this.demanderTranche();
    const j = this.jauge();
    const total = j.inclus + j.recharges;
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

  /**
   * La dépense en modèles du jour et du mois, en millionièmes de dollar, et si l'un des deux plafonds de l'offre est atteint :
   * celui du jour contre une boucle, celui du mois pour qu'un titulaire ne coûte jamais plus qu'il ne paie (docs/clone-agent/22).
   * Chaque recharge achetée ce mois-ci relève le plafond du mois.
   */
  depenseDuJour(): { depense: number; plafond: number; mois: number; plafondMois: number; atteint: boolean } {
    const jour = new Date().toISOString().slice(0, 10);
    const depense = this.reglage("depense_jour") === jour ? Number(this.reglage("depense_micro") ?? 0) : 0;
    const o = OFFRES[(this.reglage("offre") ?? "free") as Offre] ?? OFFRES.free;
    const plafond = Math.round(o.plafondJour * 1_000_000);
    const mois = this.depenseDuMois();
    // Ce qui est payé en plus de l'abonnement pour cette période (recharges, tranches) relève le plafond du mois.
    this.periode();
    const paye = Number(this.reglage("paye_mois") ?? 0) + Number(this.reglage("tranches_paye") ?? 0);
    const plafondMois = Math.round((o.plafondMois + paye * PART_PLAFOND_PAYE) * 1_000_000);
    return { depense, plafond, mois, plafondMois, atteint: depense >= plafond || mois >= plafondMois };
  }

  /** La dépense en modèles de la période des crédits en cours, en millionièmes de dollar. */
  private depenseDuMois(): number {
    return this.reglage("depense_mois") === this.clePeriode() ? Number(this.reglage("depense_mois_micro") ?? 0) : 0;
  }

  depenser(micro: number): void {
    if (!micro) return;
    const jour = new Date().toISOString().slice(0, 10);
    const avant = this.reglage("depense_jour") === jour ? Number(this.reglage("depense_micro") ?? 0) : 0;
    this.poser("depense_jour", jour);
    this.poser("depense_micro", avant + micro);
    const mois = this.depenseDuMois();
    this.poser("depense_mois", this.clePeriode());
    this.poser("depense_mois_micro", mois + micro);
    this.compter("cout_micro", micro);
  }

  async prenom(): Promise<string> {
    return this.d(this.reglage("prenom_c"), "reglages:prenom");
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

/**
 * Le début de la période d'un abonné qui contient `t` : la dernière date anniversaire de `debut` (le 31 tombe au dernier jour
 * d'un mois plus court), à la même heure, au format « AAAA-MM-JJ » (UTC). Avant `debut`, `debut`.
 */
export function debutDePeriode(debut: number, t: number): string {
  if (t <= debut) return new Date(debut).toISOString().slice(0, 10);
  const d = new Date(debut);
  const heure = debut - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const le = (annee: number, mois: number) => Date.UTC(annee, mois, Math.min(d.getUTCDate(), new Date(Date.UTC(annee, mois + 1, 0)).getUTCDate())) + heure;
  const x = new Date(t);
  let annee = x.getUTCFullYear();
  let mois = x.getUTCMonth();
  if (le(annee, mois) > t) [annee, mois] = mois === 0 ? [annee - 1, 11] : [annee, mois - 1];
  return new Date(le(annee, mois)).toISOString().slice(0, 10);
}
