import { mapQuoteToPreInvoiceCard } from "@/lib/pre-invoices";
import { createClient } from "@/lib/supabase";
import type { MaterialOrder } from "@/types/material-order";
import type { Project } from "@/types/project";
import type { Quote } from "@/types/quote";

export async function loadPreInvoiceCards(): Promise<{
  cards: ReturnType<typeof mapQuoteToPreInvoiceCard>[];
  quotesById: Record<string, Quote>;
  error: string | null;
}> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { cards: [], quotesById: {}, error: null };
  }

  const [{ data: quotes, error: quotesError }, { data: projects }, { data: orders }] =
    await Promise.all([
      supabase
        .from("quotes")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      supabase.from("projects").select("*").eq("user_id", user.id),
      supabase
        .from("material_orders")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
    ]);

  if (quotesError) {
    return {
      cards: [],
      quotesById: {},
      error: "Failed to load projects. Please try again.",
    };
  }

  const projectByQuoteId = new Map<string, Project>();
  for (const project of (projects as Project[]) ?? []) {
    if (project.quote_id) projectByQuoteId.set(project.quote_id, project);
  }

  const orderByProjectId = new Map<string, MaterialOrder>();
  for (const order of (orders as MaterialOrder[]) ?? []) {
    if (order.project_id && !orderByProjectId.has(order.project_id)) {
      orderByProjectId.set(order.project_id, order);
    }
  }

  const quotesById: Record<string, Quote> = {};
  const cards = ((quotes as Quote[]) ?? [])
    .filter((quote) => {
      const linkedProject = projectByQuoteId.get(quote.id) ?? null;
      if (linkedProject?.status === "in_progress") {
        return false;
      }

      const hasMaterials =
        Array.isArray(quote.materials) && quote.materials.length > 0;
      const hasProject = Boolean(linkedProject);
      const sentSupplier = Boolean(quote.supplier_ack_token);
      return (
        hasMaterials || hasProject || sentSupplier || quote.status !== "draft"
      );
    })
    .map((quote) => {
      quotesById[quote.id] = quote;
      const project = projectByQuoteId.get(quote.id) ?? null;
      const latestOrder = project?.id
        ? orderByProjectId.get(project.id) ?? null
        : null;
      return mapQuoteToPreInvoiceCard(quote, project, latestOrder);
    });

  return { cards, quotesById, error: null };
}
