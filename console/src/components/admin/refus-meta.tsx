import { Fragment } from "react";
import { lignesMeta, type CauseMeta } from "@/lib/admin/meta-refus";
import { TA } from "@/lib/admin/textes";

/** La cause d'un envoi refusé par Meta (toile, Meta-Refus.dc.html) : le code, puis la raison et ce qu'on fait. */
export function RefusMeta({ cause, seul = false }: { cause: CauseMeta; seul?: boolean }) {
  return (
    <div className={seul ? "kmr-seul" : undefined}>
      <div className="kmr">
        <span>{TA.code}</span>
        <b className="kmr-code">{cause.code ?? TA.inconnu}</b>
        {lignesMeta(cause).map((l) => (
          <Fragment key={l.lib}>
            <span>{l.lib}</span>
            <b>{l.txt}</b>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
