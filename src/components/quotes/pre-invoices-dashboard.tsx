"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  IconCheckCircle,
  IconClock,
  IconDocument,
} from "@/components/dashboard/icons";
import {
  IconProjects,
  IconSend,
} from "@/components/dashboard/workspace-icons";
import { EnterSupplierPricesModal } from "@/components/quotes/enter-supplier-prices-modal";
import {
  CreateQuoteLabourModal,
  type CreateQuoteLabourConfirmPayload,
} from "@/components/quotes/create-quote-labour-modal";
import {
  ProjectsProcessColumn,
  newProjectWorkflowSteps,
} from "@/components/quotes/projects-process-column";
import styles from "@/components/quotes/projects-page.module.css";
import { QuotePdfPreviewModal } from "@/components/quotes/quote-pdf-preview-modal";
import { SetStartDateModal } from "@/components/quotes/set-start-date-modal";
import {
  SendQuoteModal,
  SendToSupplierModal,
} from "@/components/quotes/voice-quote-action-modals";
import {
  applySupplierPricesToQuote,
  prepareCustomerQuote,
  quoteToActionState,
  saveCreateQuoteLabour,
} from "@/lib/pre-invoice-actions";
import { deletePreInvoiceByQuoteId } from "@/lib/delete-pre-invoice";
import { createClient } from "@/lib/supabase";
import { loadPreInvoiceCards } from "@/lib/load-pre-invoice-cards";
import {
  PRE_INVOICE_WORKFLOW_STEPS,
  buildPreInvoiceStats,
  type PreInvoiceProjectCard,
  type WorkflowStepId,
} from "@/lib/pre-invoices";
import {
  saveQuoteDraft,
  sendMaterialsToSupplier,
  sendQuoteEmailAndPersist,
  type QuoteActionState,
} from "@/lib/quote-actions";
import { getQuoteAgeInfo } from "@/lib/quotes/quote-age";
import {
  formatCurrency,
  type Quote,
  type StoredMaterial,
} from "@/types/quote";
import type { Supplier } from "@/types/supplier";
import type { CustomerSelectionMode } from "@/lib/quotes";

type ActiveModal =
  | null
  | { kind: "supplier"; quoteId: string }
  | { kind: "upload_prices"; quoteId: string }
  | { kind: "create_quote_labour"; quoteId: string }
  | { kind: "send_customer"; quoteId: string }
  | { kind: "pdf_preview"; quoteId: string; pdfPath: string }
  | { kind: "start_date"; projectId: string };

function IconCart({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l3-8H6.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
    </svg>
  );
}

function IconPlay({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}
function statIcon(id: string, className = "h-5 w-5") {
  switch (id) {
    case "all":
      return <IconProjects className={className} />;
    case "waiting":
      return <IconClock className={className} />;
    case "sent":
      return <IconSend className={className} />;
    case "accepted":
      return <IconCheckCircle className={className} />;
    case "ready_order":
      return <IconCart className={className} />;
    case "ready_start":
      return <IconPlay className={className} />;
    default:
      return <IconDocument className={className} />;
  }
}
function materialsPreviewLine(materials: StoredMaterial[] | undefined): string {
  const list = Array.isArray(materials) ? materials : [];
  if (list.length === 0) return "No materials listed";
  const shown = list.slice(0, 3).map((row) => {
    const qty = Number(row.quantity);
    const qtyLabel = Number.isFinite(qty) ? String(qty) : "1";
    const name = (row.item || "").trim() || "Item";
    return `${qtyLabel}× ${name}`;
  });
  const extra = list.length - shown.length;
  if (extra > 0) shown.push(`+ ${extra} more`);
  return shown.join(" · ");
}

function currentStepLabel(project: PreInvoiceProjectCard): string | null {
  const byId = new Map(project.steps.map((step) => [step.id, step]));
  const active = PRE_INVOICE_WORKFLOW_STEPS.find(
    (definition) => byId.get(definition.id)?.state === "active"
  );
  const current =
    active ??
    [...PRE_INVOICE_WORKFLOW_STEPS]
      .reverse()
      .find((definition) => byId.get(definition.id)?.state === "completed");
  if (!current) return null;
  return `Step ${current.number} · ${current.title}`;
}

function ProjectCard({
  project,
  quote,
  busy,
  selected,
  onSelect,
  onEdit,
  onViewPdf,
  onDelete,
}: {
  project: PreInvoiceProjectCard;
  quote: Quote | null;
  busy: boolean;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onViewPdf: () => void;
  onDelete: () => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const pricesUploaded = Boolean(quote?.supplier_pricing_uploaded_at) ||
    project.steps.some(
      (step) => step.id === "upload_prices" && step.state === "completed"
    );
  const customerName = project.customerName.trim() || "No customer yet";
  const stepLabel = currentStepLabel(project);
  const age = quote ? getQuoteAgeInfo(quote) : null;
  const expired = age?.tone === "muted" && age.label === "Expired";
  const materialsLine = materialsPreviewLine(quote?.materials);

  return (
    <article
      className={`${styles.card} ${styles.pCard} ${
        selected ? styles.pCardSelected : ""
      } ${expired ? styles.pCardDim : ""}`}
      onClick={onSelect}
    >
      <div className={styles.pTitleRow}>
        <span className={styles.pNum}>{project.projectNumber}</span>
        <h3>{project.title}</h3>
        <span
          className={
            project.statusTone === "accepted" || project.statusTone === "ready"
              ? `${styles.tag} ${styles.tagDone}`
              : project.statusTone === "start" || project.statusTone === "sent"
                ? `${styles.tag} ${styles.tagActive}`
                : styles.tag
          }
        >
          {project.statusLabel}
        </span>
        <div className={styles.pMore}>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setMoreOpen((open) => !open);
            }}
            disabled={busy}
            className={styles.toolBtn}
          >
            More
          </button>
          {moreOpen ? (
            <div className={styles.menu}>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setMoreOpen(false);
                  onEdit();
                }}
              >
                Edit Materials
              </button>
              {project.pdfPath ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setMoreOpen(false);
                    onViewPdf();
                  }}
                >
                  View PDF
                </button>
              ) : null}
              <button
                type="button"
                className={styles.menuDanger}
                onClick={(event) => {
                  event.stopPropagation();
                  setMoreOpen(false);
                  onDelete();
                }}
              >
                Delete
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.pCardRow}>
        <p className={styles.pCustomer}>{customerName}</p>
        <span className={styles.pCreated}>{project.createdLabel}</span>
        {age ? (
          <span
            className={`${styles.ageChip} ${
              age.tone === "warning"
                ? styles.ageWarning
                : age.tone === "danger"
                  ? styles.ageDanger
                  : age.tone === "muted"
                    ? styles.ageMuted
                    : styles.ageNeutral
            }`}
          >
            {age.label}
          </span>
        ) : null}
      </div>

      <p className={styles.pMaterials} title={materialsLine}>
        {materialsLine}
      </p>

      <div className={styles.pAccounts}>
        {pricesUploaded && quote ? (
          <div className={styles.pMoney}>
            <span>
              Subtotal {formatCurrency(Number(quote.subtotal) || 0)}
            </span>
            <span>Tax {formatCurrency(Number(quote.tax) || 0)}</span>
            <strong className={styles.pTotal}>
              Total {formatCurrency(Number(quote.grand_total) || 0)}
            </strong>
          </div>
        ) : (
          <p className={styles.pPricePending}>Pricing pending</p>
        )}
        {/* Reserved for a future Balance due / Paid chip. No payment data yet. */}
        <span className={styles.pBalanceSlot} aria-hidden="true" />
        {stepLabel ? (
          <span className={styles.pStepLabel}>{stepLabel}</span>
        ) : null}
      </div>
    </article>
  );
}

function pickQuoteId(
  cards: PreInvoiceProjectCard[],
  quotesById: Record<string, Quote>,
  preferred: string | null
): string | null {
  if (preferred) {
    const match = cards.find(
      (card) => card.quoteId === preferred || card.id === preferred
    );
    if (match) return (match.quoteId || match.id).trim() || null;
  }
  if (cards.length === 0) return null;
  const ranked = [...cards].sort((a, b) => {
    const quoteA = a.quoteId ? quotesById[a.quoteId] : undefined;
    const quoteB = b.quoteId ? quotesById[b.quoteId] : undefined;
    const timeA = quoteA?.updated_at || quoteA?.created_at || "";
    const timeB = quoteB?.updated_at || quoteB?.created_at || "";
    return timeB.localeCompare(timeA);
  });
  const top = ranked[0];
  return (top?.quoteId || top?.id || "").trim() || null;
}

export function PreInvoicesDashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [cards, setCards] = useState<PreInvoiceProjectCard[]>([]);
  const [quotesById, setQuotesById] = useState<Record<string, Quote>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [sendState, setSendState] = useState<QuoteActionState | null>(null);
  const [customerMode, setCustomerMode] =
    useState<CustomerSelectionMode>("existing");
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);

  const loadCards = useCallback(async () => {
    setError(null);
    const result = await loadPreInvoiceCards();
    if (result.error) {
      setError(result.error);
      setIsLoading(false);
      return;
    }
    setQuotesById(result.quotesById);
    setCards(result.cards);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  useEffect(() => {
    if (searchParams.get("saved") === "1") {
      showFeedback("success", "Quote saved");
      const params = new URLSearchParams(searchParams.toString());
      params.delete("saved");
      const qs = params.toString();
      router.replace(qs ? `/dashboard/quotes?${qs}` : "/dashboard/quotes", {
        scroll: false,
      });
    }
  }, [searchParams, router]);

  const stats = useMemo(() => buildPreInvoiceStats(cards), [cards]);

  const sortedCards = useMemo(() => {
    return [...cards].sort((a, b) => {
      const quoteA = a.quoteId ? quotesById[a.quoteId] : undefined;
      const quoteB = b.quoteId ? quotesById[b.quoteId] : undefined;
      const timeA = quoteA?.updated_at || quoteA?.created_at || "";
      const timeB = quoteB?.updated_at || quoteB?.created_at || "";
      return timeB.localeCompare(timeA);
    });
  }, [cards, quotesById]);

  const selectedCard = useMemo(() => {
    if (!selectedQuoteId) return null;
    return (
      cards.find((card) => card.quoteId === selectedQuoteId) ??
      cards.find((card) => card.id === selectedQuoteId) ??
      null
    );
  }, [cards, selectedQuoteId]);

  useEffect(() => {
    if (isLoading) return;
    const fromUrl =
      searchParams.get("selected") ||
      searchParams.get("quote") ||
      searchParams.get("quoteId");
    if (fromUrl) {
      const matched = pickQuoteId(cards, quotesById, fromUrl);
      if (matched) {
        if (matched !== selectedQuoteId) {
          setSelectedQuoteId(matched);
        }
        return;
      }
    }
    const stillValid =
      Boolean(selectedQuoteId) &&
      cards.some(
        (card) =>
          card.quoteId === selectedQuoteId || card.id === selectedQuoteId
      );
    if (stillValid) return;
    const nextId = pickQuoteId(cards, quotesById, null);
    if (nextId !== selectedQuoteId) {
      setSelectedQuoteId(nextId);
    }
  }, [cards, isLoading, quotesById, searchParams, selectedQuoteId]);

  const processTitle = selectedCard?.title ?? "";
  const processSteps = selectedCard?.steps ?? [];

  function selectProjectCard(card: PreInvoiceProjectCard) {
    const nextId = (card.quoteId || card.id || "").trim();
    if (!nextId) return;
    setSelectedQuoteId(nextId);
    const params = new URLSearchParams(searchParams.toString());
    params.set("selected", nextId);
    params.delete("quote");
    params.delete("quoteId");
    router.replace(`/dashboard/quotes?${params.toString()}`, { scroll: false });
  }

  const modalQuote =
    activeModal && "quoteId" in activeModal
      ? quotesById[activeModal.quoteId] ?? null
      : null;

  const modalMaterials = useMemo(() => {
    if (!modalQuote) return [];
    return quoteToActionState(modalQuote).materials;
  }, [modalQuote]);

  function showFeedback(
    type: "success" | "error" | "info",
    message: string
  ) {
    setFeedback({ type, message });
  }

  async function refreshAfterAction(message: string) {
    showFeedback("success", message);
    setIsLoading(true);
    await loadCards();
  }

  async function handleStepAction(
    card: PreInvoiceProjectCard,
    stepId: WorkflowStepId
  ) {
    if (actionBusy) return;
    setFeedback(null);

    const quote = card.quoteId ? quotesById[card.quoteId] : null;

    switch (stepId) {
      case "voice_materials": {
        if (card.quoteId) {
          router.push(
            `/dashboard/voice-quote-builder?quote=${encodeURIComponent(card.quoteId)}`
          );
        } else {
          router.push("/dashboard/projects");
        }
        break;
      }
      case "send_supplier": {
        if (!quote) {
          showFeedback("error", "Quote not found for this card.");
          return;
        }
        setActiveModal({ kind: "supplier", quoteId: quote.id });
        break;
      }
      case "upload_prices": {
        if (!quote) {
          showFeedback("error", "Quote not found for this card.");
          return;
        }
        setActiveModal({ kind: "upload_prices", quoteId: quote.id });
        break;
      }
      case "create_quote": {
        if (!quote) {
          showFeedback("error", "Quote not found for this card.");
          return;
        }
        setActiveModal({ kind: "create_quote_labour", quoteId: quote.id });
        break;
      }
      case "send_customer":
      case "customer_accept": {
        if (!quote) {
          showFeedback("error", "Quote not found for this card.");
          return;
        }
        openSendCustomerForQuote(quote);
        break;
      }
      case "order_materials": {
        if (!card.projectId) {
          showFeedback(
            "error",
            "No project linked yet. Save/send the quote first so a project exists."
          );
          return;
        }
        if (!card.customerId) {
          showFeedback(
            "error",
            "Assign a customer before ordering materials (Send Quote to a customer first)."
          );
          return;
        }
        router.push(
          `/dashboard/customers/${card.customerId}/projects/${card.projectId}/order-materials`
        );
        break;
      }
      case "materials_ready": {
        if (!card.materialOrderId) {
          showFeedback("error", "No material order found for this project.");
          return;
        }
        if (!card.orderConfirmed) {
          showFeedback(
            "info",
            "Waiting for the supplier to confirm availability via their email link."
          );
          return;
        }
        setActionBusy(true);
        try {
          const response = await fetch(
            `/api/material-orders/${card.materialOrderId}/mark-received`,
            { method: "POST" }
          );
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw new Error(
              (data as { error?: string }).error ||
                "Failed to mark materials received"
            );
          }
          await refreshAfterAction(
            "Materials marked received. Step 8 complete — set a start date next."
          );
        } catch (err) {
          showFeedback(
            "error",
            err instanceof Error ? err.message : "Failed to mark materials received"
          );
        } finally {
          setActionBusy(false);
        }
        break;
      }
      case "schedule_project": {
        if (!card.projectId) {
          showFeedback("error", "No project found to schedule.");
          return;
        }
        setActiveModal({ kind: "start_date", projectId: card.projectId });
        break;
      }
      case "start_project": {
        if (!card.projectId) {
          showFeedback("error", "No project found to start.");
          return;
        }
        setActionBusy(true);
        try {
          const response = await fetch(
            `/api/projects/${card.projectId}/start`,
            { method: "POST" }
          );
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const supabaseDetail =
              typeof (data as { supabase?: { message?: string } })?.supabase
                ?.message === "string"
                ? ` (${(data as { supabase: { message: string; code?: string } }).supabase.message}${
                    (data as { supabase: { code?: string } }).supabase.code
                      ? ` · ${(data as { supabase: { code?: string } }).supabase.code}`
                      : ""
                  })`
                : "";
            throw new Error(
              `${(data as { error?: string }).error || "Failed to start project"}${supabaseDetail}`
            );
          }

          // Leave the pre-start pipeline immediately; record stays under Customer → Projects.
          setCards((current) => current.filter((item) => item.id !== card.id));
          if (card.quoteId) {
            setQuotesById((current) => {
              const next = { ...current };
              delete next[card.quoteId as string];
              return next;
            });
          }

          await refreshAfterAction(
            "Project started. It now appears under the customer's Projects tab."
          );
        } catch (err) {
          showFeedback(
            "error",
            err instanceof Error ? err.message : "Failed to start project"
          );
        } finally {
          setActionBusy(false);
        }
        break;
      }
      default:
        break;
    }
  }

  async function handleSendToSupplier(payload: {
    supplier: Supplier;
    supplierEmail: string;
    messageBody: string;
  }) {
    if (!modalQuote) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await sendMaterialsToSupplier(quoteToActionState(modalQuote), {
        supplierName: payload.supplier.supplier_name,
        supplierEmail: payload.supplierEmail,
        messageBody: payload.messageBody,
      });
      setActiveModal(null);
      await refreshAfterAction(
        `Pricing request sent to ${payload.supplier.supplier_name}. Step 2 complete.`
      );
    } catch (err) {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Failed to send to supplier"
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSavePrices(payload: {
    updates: { materialId: string; unitCost: number }[];
    file: File | null;
    removeExistingFile: boolean;
  }) {
    if (!modalQuote) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await applySupplierPricesToQuote(
        modalQuote,
        modalMaterials,
        payload.updates,
        {
          file: payload.file,
          removeExistingFile: payload.removeExistingFile,
        }
      );
      setActiveModal(null);
      await refreshAfterAction(
        "Supplier prices confirmed for every line. Step 3 complete — create the customer quote next."
      );
    } catch (err) {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Failed to save prices"
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmCreateQuoteLabour(
    payload: CreateQuoteLabourConfirmPayload
  ) {
    if (!modalQuote) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { data: employees, error: employeesError } = await supabase
        .from("employees")
        .select("*")
        .order("full_name", { ascending: true });

      if (employeesError) {
        throw new Error("Failed to load employees for labour cost.");
      }

      const { quote: updatedQuote } = await saveCreateQuoteLabour({
        quote: modalQuote,
        employees: employees ?? [],
        hoursByEmployeeId: payload.hoursByEmployeeId,
        billingMode: payload.billingMode,
        sellHourlyRate: payload.sellHourlyRate,
        sellFlatAmount: payload.sellFlatAmount,
      });

      const result = await prepareCustomerQuote(updatedQuote);
      await refreshAfterAction(
        "Labour saved and quote PDF created. Preview ready — send, save draft, or download."
      );
      setActiveModal({
        kind: "pdf_preview",
        quoteId: result.quoteId,
        pdfPath: result.pdfPath,
      });
    } catch (err) {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Failed to create quote"
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSendQuote() {
    if (!sendState) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await sendQuoteEmailAndPersist({
        ...sendState,
        customerMode,
      });
      setActiveModal(null);
      setSendState(null);
      await refreshAfterAction(
        `Quote sent to ${sendState.customerEmail.trim()}. Waiting for customer accept.`
      );
    } catch (err) {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Failed to send quote"
      );
    } finally {
      setActionBusy(false);
    }
  }

  function openSendCustomerForQuote(quote: Quote) {
    const state = quoteToActionState(quote);
    setSendState(state);
    setCustomerMode(state.selectedCustomerId ? "existing" : "new");
    setActiveModal({ kind: "send_customer", quoteId: quote.id });
  }

  async function handlePreviewSaveDraft() {
    if (!modalQuote) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await saveQuoteDraft(quoteToActionState(modalQuote));
      setActiveModal(null);
      await refreshAfterAction(
        "Quote saved as draft. Open View PDF anytime to send or download."
      );
    } catch (err) {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Failed to save draft"
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDeleteCard(card: PreInvoiceProjectCard) {
    if (!card.quoteId) {
      showFeedback("error", "This card has no quote to delete.");
      return;
    }
    if (actionBusy) return;

    const label = card.projectNumber || card.title || "this project";
    const confirmed = window.confirm(
      `Are you sure you want to delete ${label}? This cannot be undone.`
    );
    if (!confirmed) return;

    const quoteId = card.quoteId;
    const previousCards = cards;
    const previousQuotes = quotesById;

    // Optimistic UI — stats recompute from cards via useMemo.
    setCards((current) => current.filter((item) => item.id !== card.id));
    setQuotesById((current) => {
      const next = { ...current };
      delete next[quoteId];
      return next;
    });
    if (activeModal && "quoteId" in activeModal && activeModal.quoteId === quoteId) {
      setActiveModal(null);
      setSendState(null);
    }
    if (selectedQuoteId === quoteId || selectedQuoteId === card.id) {
      const remaining = previousCards.filter((item) => item.id !== card.id);
      const remainingQuotes = { ...previousQuotes };
      delete remainingQuotes[quoteId];
      const nextId = pickQuoteId(remaining, remainingQuotes, null);
      setSelectedQuoteId(nextId);
      const params = new URLSearchParams(searchParams.toString());
      if (nextId) {
        params.set("selected", nextId);
      } else {
        params.delete("selected");
      }
      params.delete("quote");
      params.delete("quoteId");
      const qs = params.toString();
      router.replace(qs ? `/dashboard/quotes?${qs}` : "/dashboard/quotes", {
        scroll: false,
      });
    }

    setActionBusy(true);
    setFeedback(null);
    try {
      await deletePreInvoiceByQuoteId(quoteId);
      showFeedback("success", `${label} deleted.`);
    } catch (err) {
      setCards(previousCards);
      setQuotesById(previousQuotes);
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Failed to delete project"
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSaveStartDate(startDate: string) {
    if (!activeModal || activeModal.kind !== "start_date") return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/projects/${activeModal.projectId}/start-date`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ startDate }),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          (data as { error?: string }).error || "Failed to save start date"
        );
      }
      setActiveModal(null);
      await refreshAfterAction(
        "Start date saved. Step 9 complete — you can start the project."
      );
    } catch (err) {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Failed to save start date"
      );
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1>My Quotes</h1>
          <p>Select a card to see its 10-step process.</p>
        </div>
        <div className={styles.headActions}>
          <Link href="/dashboard/projects" className={styles.btnNew}>
            <svg viewBox="0 0 16 16" fill="none">
              <path
                d="M8 2.5v11M2.5 8h11"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            Create Quote
          </Link>
        </div>
      </div>

      {(feedback || error) && (
        <div
          className={`${styles.banner} ${
            error || feedback?.type === "error"
              ? styles.bannerError
              : feedback?.type === "success"
                ? styles.bannerSuccess
                : styles.bannerInfo
          }`}
          style={{ marginBottom: 22 }}
        >
          {error || feedback?.message}
        </div>
      )}

      <div className={styles.quotesGrid}>
        <div className={styles.quotesListCol}>
          <section className={`${styles.listSection} ${styles.quotesList}`}>
            <div className={styles.stats}>
              {stats.map((stat) => (
                <div key={stat.id} className={`${styles.card} ${styles.stat}`}>
                  <span className={styles.statIcon}>{statIcon(stat.id, "h-4 w-4")}</span>
                  <strong>{stat.count}</strong>
                  <span>{stat.label}</span>
                </div>
              ))}
            </div>

            <div className={styles.cards}>
              {isLoading ? (
                <div className={`${styles.card} ${styles.loading}`}>
                  <span className={styles.spinner} />
                  Loading quotes…
                </div>
              ) : cards.length === 0 ? (
                <div className={`${styles.card} ${styles.emptyState}`}>
                  <h2>No quotes yet</h2>
                  <p>Create a quote to see it here with its 10-step process.</p>
                  <Link href="/dashboard/projects" className={styles.btnNew}>
                    Create Quote
                  </Link>
                </div>
              ) : (
                sortedCards.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    quote={
                      project.quoteId
                        ? quotesById[project.quoteId] ?? null
                        : null
                    }
                    busy={actionBusy}
                    selected={
                      selectedQuoteId === project.quoteId ||
                      selectedQuoteId === project.id
                    }
                    onSelect={() => selectProjectCard(project)}
                    onEdit={() => {
                      if (!project.quoteId) return;
                      router.push(
                        `/dashboard/voice-quote-builder?quote=${project.quoteId}`
                      );
                    }}
                    onViewPdf={() => {
                      if (!project.quoteId || !project.pdfPath) {
                        showFeedback(
                          "error",
                          "No quote PDF found yet. Create Quote first."
                        );
                        return;
                      }
                      setActiveModal({
                        kind: "pdf_preview",
                        quoteId: project.quoteId,
                        pdfPath: project.pdfPath,
                      });
                    }}
                    onDelete={() => void handleDeleteCard(project)}
                  />
                ))
              )}
            </div>
          </section>
        </div>

        <div className={styles.processPane}>
          {selectedCard ? (
            <ProjectsProcessColumn
              key={selectedCard.quoteId || selectedCard.id}
              projectTitle={processTitle}
              projectNumber={selectedCard.projectNumber ?? null}
              statusLabel={selectedCard.statusLabel ?? null}
              nextActionText={selectedCard.nextActionText ?? null}
              steps={processSteps}
              busy={actionBusy}
              interactive
              onStepAction={(stepId) => {
                void handleStepAction(selectedCard, stepId);
              }}
            />
          ) : (
            <ProjectsProcessColumn
              projectTitle="New quote"
              steps={newProjectWorkflowSteps()}
              busy={false}
              interactive={false}
              onStepAction={() => undefined}
            />
          )}
        </div>
      </div>

      {activeModal?.kind === "supplier" && modalQuote ? (
        <SendToSupplierModal
          materials={modalMaterials.map(({ item, brand, quantity, unit }) => ({
            item,
            brand,
            quantity,
            unit,
          }))}
          isSending={actionBusy}
          onClose={() => setActiveModal(null)}
          onSend={handleSendToSupplier}
        />
      ) : null}

      {activeModal?.kind === "upload_prices" && modalQuote ? (
        <EnterSupplierPricesModal
          materials={modalMaterials}
          existingFilePath={modalQuote.supplier_pricing_file_path}
          pricesAlreadyConfirmed={Boolean(
            modalQuote.supplier_pricing_uploaded_at
          )}
          isSaving={actionBusy}
          onClose={() => setActiveModal(null)}
          onSave={handleSavePrices}
        />
      ) : null}

      {activeModal?.kind === "create_quote_labour" && modalQuote ? (
        <CreateQuoteLabourModal
          quote={modalQuote}
          isSaving={actionBusy}
          onClose={() => setActiveModal(null)}
          onConfirm={handleConfirmCreateQuoteLabour}
        />
      ) : null}

      {activeModal?.kind === "pdf_preview" && modalQuote ? (
        <QuotePdfPreviewModal
          title={
            modalQuote.project_name?.trim() ||
            modalQuote.quote_number?.trim() ||
            "Quote PDF"
          }
          quoteNumber={modalQuote.quote_number}
          pdfPath={activeModal.pdfPath || modalQuote.pdf_url || ""}
          pdfFileName={`${modalQuote.quote_number || modalQuote.id}.pdf`}
          busy={actionBusy}
          onClose={() => setActiveModal(null)}
          onSendToCustomer={() => openSendCustomerForQuote(modalQuote)}
          onSaveToDraft={handlePreviewSaveDraft}
        />
      ) : null}

      {activeModal?.kind === "send_customer" && sendState ? (
        <SendQuoteModal
          mode={customerMode === "existing" ? "contact" : "new"}
          customerMode={customerMode}
          selectedCustomerId={sendState.selectedCustomerId}
          customerName={sendState.customerName}
          customerEmail={sendState.customerEmail}
          customerPhone={sendState.customerPhone}
          isSending={actionBusy}
          onClose={() => {
            setActiveModal(null);
            setSendState(null);
          }}
          onModeChange={setCustomerMode}
          onSelectCustomer={(customerId) =>
            setSendState((current) =>
              current ? { ...current, selectedCustomerId: customerId } : current
            )
          }
          onChange={(field, value) =>
            setSendState((current) =>
              current ? { ...current, [field]: value } : current
            )
          }
          onSend={handleSendQuote}
        />
      ) : null}

      {activeModal?.kind === "start_date" ? (
        <SetStartDateModal
          isSaving={actionBusy}
          onClose={() => setActiveModal(null)}
          onSave={handleSaveStartDate}
        />
      ) : null}
    </main>
  );
}
