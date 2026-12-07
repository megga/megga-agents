"use client";

import { useState } from "react";
import { CHAMP, ETIQUETTE } from "@/components/admin/gestes-dossier";
import { Icone, IconeEntreprises } from "@/components/admin/icones";
import { Liste, type Choix } from "@/components/admin/liste";
import { DEVISES, fuseauxAvec, LANGUES, nomNumeroEntreprise, validite, type CleIdentite, type ValeursIdentite } from "@/lib/admin/identite";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { paysDuNumero, paysTape } from "@/lib/admin/indicatifs";
import { Drapeau, type PaysVu } from "./choix-pays";

// La grille des renseignements d'une entreprise (toile, .ken-nv-grille) : Entreprise, Responsable, Localisation, Agent, en
// quatre colonnes (deux, puis une, quand la place manque). La même dans l'onglet Identité et dans Nouvelle entreprise. Les
// listes sont les nôtres (Liste, ListePays), jamais celles du système ; un champ mal formé prend la classe « faux ».

export type ProprietesGrille = {
  v: ValeursIdentite;
  maj: (cle: CleIdentite, valeur: string) => void;
  changerPays: (code: string) => void;
  pays: readonly PaysVu[];
  zones: readonly string[];
  /** Le préfixe des identifiants des champs (kid, ke-nv). */
  prefixe: string;
  /** Un champ qu'on ne peut pas changer ici. */
  fige: (cle: CleIdentite) => boolean;
  /** Le modèle par métier, dans Nouvelle entreprise seulement. */
  gabarit?: { valeur: string; choix: readonly Choix<string>[]; onChoix: (v: string) => void } | null;
};

function Section({ icone, titre, children }: { icone: React.ReactNode; titre: string; children: React.ReactNode }) {
  return (
    <section className="ken-nv-sec">
      <div className="ken-nv-tete">
        <span className="ken-nv-ico" aria-hidden>
          {icone}
        </span>
        <h3>{titre}</h3>
      </div>
      {children}
    </section>
  );
}

function Bloc({ id, titre, children }: { id: string; titre: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={ETIQUETTE} id={`${id}-l`}>
        {titre}
      </label>
      {children}
    </div>
  );
}

/**
 * Le pays (toile, .ke-nv-rech) : un champ où l'on tape le nom ; le reste du premier pays qui commence ainsi s'écrit en gris,
 * son drapeau devant, et Entrée, Tab ou la sortie du champ le prend. Échap rend le pays d'avant.
 */
function ChoixPays({ id, code, pays, onChoix, desactive }: { id: string; code: string; pays: readonly PaysVu[]; onChoix: (c: string) => void; desactive: boolean }) {
  const [tape, setTape] = useState<string | null>(null);
  const vu = pays.find((p) => p.code === code) ?? null;
  const trouve = tape !== null ? paysTape(tape, pays) : null;
  const drap = tape !== null ? (trouve?.pays.drap ?? null) : (vu?.drap ?? null);
  const avecDrap = tape !== null ? trouve !== null : vu !== null;
  const prendre = () => {
    if (trouve && trouve.pays.code !== code) onChoix(trouve.pays.code);
    setTape(null);
  };
  return (
    <span className="ke-nv-rech">
      {avecDrap && <Drapeau src={drap} />}
      <input
        id={id}
        type="text"
        aria-autocomplete="inline"
        autoComplete="off"
        spellCheck={false}
        disabled={desactive}
        value={tape ?? vu?.nom ?? ""}
        onFocus={(e) => {
          e.currentTarget.select();
          if (tape === null) setTape("");
        }}
        onChange={(e) => setTape(e.target.value)}
        onBlur={prendre}
        onKeyDown={(e) => {
          if (e.key === "Enter" && trouve) {
            e.preventDefault();
            prendre();
          } else if (e.key === "Tab" && trouve) prendre();
          else if (e.key === "Escape") {
            e.stopPropagation();
            setTape(null);
          }
        }}
        className={CHAMP + " ke-nv-rech-champ disabled:text-faint" + (avecDrap ? " avecDrap pl-11" : "")}
      />
      {trouve && tape && (
        <span className="ke-nv-rech-reste" aria-hidden>
          <i>{tape}</i>
          {trouve.reste}
        </span>
      )}
    </span>
  );
}

export function GrilleIdentite({ v, maj, changerPays, pays, zones, prefixe, fige, gabarit }: ProprietesGrille) {
  const bon = validite(v);
  const id = (k: string) => `${prefixe}-${k}`;
  const texte = (k: CleIdentite, titre: string, o: { num?: boolean; faux?: boolean; mode?: "tel" | "email" | "url" | "numeric" } = {}) => (
    <Bloc id={id(k)} titre={titre}>
      <input
        id={id(k)}
        type="text"
        value={v[k]}
        inputMode={o.mode}
        autoComplete="off"
        spellCheck={false}
        disabled={fige(k)}
        aria-invalid={o.faux || undefined}
        onChange={(e) => maj(k, e.target.value)}
        className={CHAMP + " disabled:text-faint" + (o.num ? " tabular-nums" : "") + (o.faux ? " kid-faux" : "")}
      />
    </Bloc>
  );
  const liste = (k: CleIdentite, titre: string, choix: readonly Choix<string>[]) => (
    <Bloc id={id(k)} titre={titre}>
      <Liste id={id(k)} valeur={v[k]} choix={choix} onChoix={(x) => maj(k, x)} desactive={fige(k)} />
    </Bloc>
  );
  const paysTel = paysDuNumero(v.responsable_telephone, v.pays);
  const drapTel = paysTel ? (pays.find((p) => p.code === paysTel)?.drap ?? null) : null;
  const zonesVues = zones.includes(v.zone) || !v.zone ? zones : [...zones, v.zone];
  return (
    <div className="ken-nv-grille">
      <Section icone={<Icone nom="clients" className="size-4" />} titre={TE.sectionEntreprise}>
        {texte("entreprise", TE.entreprise, { faux: !bon.entreprise && v.entreprise !== "" })}
        {texte("id", TE.identifiant, { num: true, faux: !bon.id && v.id !== "" })}
        {texte("numero_entreprise", nomNumeroEntreprise(v.pays), { num: true })}
        {texte("tva", TE.numeroTva, { num: true })}
        {texte("parrain", TE.codeParrainage, { num: true })}
      </Section>
      <Section icone={<Icone nom="utilisateur" className="size-4" />} titre={TE.sectionResponsable}>
        {texte("responsable_nom", TE.nomPrenom)}
        {texte("responsable_email", TE.email, { faux: !bon.responsable_email, mode: "email" })}
        <Bloc id={id("responsable_telephone")} titre={TE.telephone}>
          <span className="ke-nv-rech">
            {drapTel && <Drapeau src={drapTel} />}
            <input
              id={id("responsable_telephone")}
              type="text"
              value={v.responsable_telephone}
              inputMode="tel"
              autoComplete="off"
              spellCheck={false}
              disabled={fige("responsable_telephone")}
              onChange={(e) => maj("responsable_telephone", e.target.value)}
              className={CHAMP + " ke-nv-rech-champ tabular-nums disabled:text-faint" + (drapTel ? " avecDrap pl-11" : "")}
            />
          </span>
        </Bloc>
        {texte("site", TE.siteWeb, { faux: !bon.site, mode: "url" })}
      </Section>
      <Section icone={<Icone nom="lieu" className="size-4" />} titre={TE.sectionLocalisation}>
        {texte("adresse", TE.adresse)}
        <div className="ken-nv-cpv">
          {texte("code_postal", TE.codePostal, { num: true })}
          {texte("ville", TE.ville)}
        </div>
        <Bloc id={id("pays")} titre={TE.pays}>
          <ChoixPays id={id("pays")} code={v.pays} pays={pays} onChoix={changerPays} desactive={fige("pays")} />
        </Bloc>
        {liste("zone", TE.zone, zonesVues.map((z) => ({ valeur: z, nom: TA.zones[z] ?? z })))}
        {liste("fuseau", TE.fuseauHoraire, fuseauxAvec(v.fuseau))}
        {liste("devise", TE.devise, DEVISES.map((d) => ({ valeur: d, nom: d })))}
      </Section>
      <Section icone={<IconeEntreprises nom="message" className="size-4" />} titre={TE.sectionAgent}>
        {gabarit && (
          <Bloc id={id("gabarit")} titre={TE.modeleParMetier}>
            <Liste id={id("gabarit")} valeur={gabarit.valeur} choix={gabarit.choix} onChoix={gabarit.onChoix} />
          </Bloc>
        )}
        {texte("prenom", TE.prenomAgent)}
        {texte("numero", TE.numeroWhatsapp, { num: true, mode: "numeric" })}
        {liste("langue", TE.langue, LANGUES.some((l) => l.valeur === v.langue) || !v.langue ? LANGUES : [...LANGUES, { valeur: v.langue, nom: v.langue.toUpperCase() }])}
      </Section>
    </div>
  );
}
