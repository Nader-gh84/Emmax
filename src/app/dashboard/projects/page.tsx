import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CreateQuotePage } from "@/components/quotes/create-quote-page";

export const metadata: Metadata = {
  title: "Create Quote",
};

function firstParam(
  value: string | string[] | undefined
): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value) && value[0]?.trim()) return value[0].trim();
  return undefined;
}

export default function ProjectsPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const selected =
    firstParam(searchParams.selected) ||
    firstParam(searchParams.quote) ||
    firstParam(searchParams.quoteId);

  if (selected) {
    redirect(`/dashboard/quotes?selected=${encodeURIComponent(selected)}`);
  }

  return <CreateQuotePage />;
}
