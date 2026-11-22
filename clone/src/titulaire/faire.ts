// Faire vraiment une action, dans le connecteur ou dans le modèle de soi. La décision d'autonomie est déjà prise
// (moteur.ts) : ici, on exécute.

import type { Magasin } from "./magasin";

export async function faire(m: Magasin, outil: string, e: Record<string, unknown>): Promise<string> {
  const maintenant = Date.now();
  const s = (k: string) => String(e[k] ?? "").slice(0, 20000);
  switch (outil) {
    case "chercher_mails": {
      const l = [];
      for (const x of m.sql<{ id: number; sens: string; de_c: string; a_c: string; sujet_c: string; corps_c: string; le: number; lu: number }>(
        "SELECT * FROM mails WHERE archive = 0 ORDER BY le DESC LIMIT 200",
      )) {
        const de = await m.d(x.de_c, "mails:de");
        const sujet = await m.d(x.sujet_c, "mails:sujet");
        const corps = await m.d(x.corps_c, "mails:corps");
        if (e.non_lus && (x.lu || x.sens !== "recu")) continue;
        if (e.de && !de.toLowerCase().includes(String(e.de).toLowerCase())) continue;
        if (e.requete && !`${sujet} ${corps}`.toLowerCase().includes(String(e.requete).toLowerCase())) continue;
        l.push({ id: x.id, sens: x.sens, de, a: await m.d(x.a_c, "mails:a"), sujet, date: new Date(x.le).toISOString(), debut: corps.slice(0, 200) });
        if (l.length >= 20) break;
      }
      return JSON.stringify(l);
    }
    case "lire_mail": {
      const x = m.sql<{ id: number; de_c: string; a_c: string; sujet_c: string; corps_c: string; le: number }>("SELECT * FROM mails WHERE id = ?", Number(e.id))[0];
      if (!x) throw new Error("no such email");
      m.sql("UPDATE mails SET lu = 1 WHERE id = ?", x.id);
      return JSON.stringify({
        id: x.id,
        de: await m.d(x.de_c, "mails:de"),
        a: await m.d(x.a_c, "mails:a"),
        sujet: await m.d(x.sujet_c, "mails:sujet"),
        date: new Date(x.le).toISOString(),
        corps: await m.d(x.corps_c, "mails:corps"),
      });
    }
    case "envoyer_mail":
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('envoye', ?, ?, ?, ?, ?, 1)",
        await m.c(await m.courriel(), "mails:de"),
        await m.c(s("a"), "mails:a"),
        await m.c(s("sujet"), "mails:sujet"),
        await m.c(s("corps"), "mails:corps"),
        maintenant,
      );
      return "Sent.";
    case "archiver_mail":
      m.sql("UPDATE mails SET archive = 1 WHERE id = ?", Number(e.id));
      return "Archived.";
    case "voir_agenda": {
      const l = [];
      for (const v of m.sql<{ id: number; titre_c: string; debut: string; fin: string }>("SELECT * FROM evenements WHERE debut >= ? AND debut <= ? ORDER BY debut", s("du"), s("au")))
        l.push({ id: v.id, titre: await m.d(v.titre_c, "evenements:titre"), debut: v.debut, fin: v.fin });
      return JSON.stringify(l);
    }
    case "creer_evenement":
      m.sql(
        "INSERT INTO evenements (titre_c, debut, fin, avec_c, cree_le) VALUES (?, ?, ?, ?, ?)",
        await m.c(s("titre"), "evenements:titre"),
        s("debut"),
        s("fin"),
        Array.isArray(e.avec) ? await m.c(JSON.stringify(e.avec), "evenements:avec") : null,
        maintenant,
      );
      return "Created.";
    case "retenir":
      m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le) VALUES (?, ?, 'clone', 0.8, 0, ?)", await m.c("note", "faits:attribut"), await m.c(s("fait"), "faits:valeur"), maintenant);
      // Une note du clone n'entre dans ses consignes qu'une fois confirmée par le titulaire, dans son portrait.
      return "Saved as a note to confirm: tell the user it will be used once they confirm it in their portrait.";
    case "noter_fait":
      m.sql(
        "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le) VALUES (?, ?, 'accueil', 1, 1, ?, ?)",
        await m.c(s("attribut").slice(0, 80), "faits:attribut"),
        await m.c(s("valeur"), "faits:valeur"),
        e.sensible ? 1 : 0,
        maintenant,
      );
      return "Noted.";
    case "noter_personne":
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le) VALUES (?, ?, ?, ?, 'accueil', 1, ?)",
        await m.c(s("nom"), "personnes:nom"),
        e.courriel ? await m.c(s("courriel"), "personnes:courriel") : null,
        e.lien ? await m.c(s("lien").slice(0, 80), "personnes:lien") : null,
        e.tutoiement ? 1 : 0,
        maintenant,
      );
      return "Noted.";
    case "noter_corvee":
      m.sql("INSERT INTO missions (description_c, domaine, cree_le) VALUES (?, ?, ?)", await m.c(s("description"), "missions:description"), s("domaine") || "mails", maintenant);
      return "Noted as a proposed mission.";
    case "noter_regle":
      m.sql("INSERT INTO regles (texte_c, domaine, dure, cree_le) VALUES (?, ?, 1, ?)", await m.c(s("texte"), "regles:texte"), e.domaine ? s("domaine") : null, maintenant);
      return "Noted.";
    case "terminer_accueil":
      m.poser("accueil_termine", 1);
      return "Onboarding finished.";
  }
  throw new Error("unknown tool");
}
