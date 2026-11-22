"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { TC } from "@/lib/textes-clone";

export function Deconnexion() {
  const [ouvert, setOuvert] = useState(false);
  const router = useRouter();
  return (
    <>
      <Button type="button" variant="outline" className="h-10 rounded-full px-5" onClick={() => setOuvert(true)}>{TC.seDeconnecter}</Button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent className="max-w-[360px] rounded-[24px]">
          <DialogTitle className="text-[17px] font-bold">{TC.seDeconnecterConfirmer}</DialogTitle>
          <div className="mt-2 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={() => setOuvert(false)}>{TC.annuler}</Button>
            <Button
              type="button"
              className="h-10 flex-1 rounded-full font-bold"
              onClick={async () => {
                await fetch("/api/clone/deconnexion", { method: "POST" }).catch(() => null);
                await authClient.signOut();
                router.replace("/connexion");
                router.refresh();
              }}
            >
              {TC.seDeconnecter}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
