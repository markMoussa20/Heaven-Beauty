"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { checkUnconfirmedCardOrders } from "@/lib/admin/areeba-actions";

/** Asks areeba about card orders whose payment was never confirmed, then refreshes the list if any changed. */
export function UnconfirmedCardCheck() {
  const router = useRouter();
  useEffect(() => {
    let cancelled = false;
    checkUnconfirmedCardOrders()
      .then((changed) => {
        if (!cancelled && changed > 0) router.refresh();
      })
      .catch((error) => console.error("Unconfirmed card order check failed", error));
    return () => {
      cancelled = true;
    };
  }, [router]);
  return null;
}
