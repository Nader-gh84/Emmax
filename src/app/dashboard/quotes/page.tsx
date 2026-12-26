import type { Metadata } from "next";
import { Suspense } from "react";
import { PreInvoicesDashboard } from "@/components/quotes/pre-invoices-dashboard";

export const metadata: Metadata = {
  title: "My Quotes",
};

export default function QuotesPage() {
  return (
    <Suspense fallback={null}>
      <PreInvoicesDashboard />
    </Suspense>
  );
}
