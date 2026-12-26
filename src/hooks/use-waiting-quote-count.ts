"use client";

import { useEffect, useState } from "react";
import { loadPreInvoiceCards } from "@/lib/load-pre-invoice-cards";

export function useWaitingQuoteCount() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void loadPreInvoiceCards().then(({ cards }) => {
      if (cancelled) return;
      setCount(
        cards.filter((card) => card.statusLabel === "Waiting for Price").length
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return count;
}
