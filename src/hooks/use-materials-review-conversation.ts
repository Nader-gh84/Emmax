"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pickPhrase } from "@/lib/ema/phrases";
import type {
  EmaMaterialSnapshot,
  EmaTurnResponse,
} from "@/lib/ema/types";
import { createMaterialItem, type MaterialItem } from "@/types/quote";
import { useConversationMic } from "@/hooks/use-conversation-mic";
import type { VoiceRecordingMeta } from "@/hooks/use-voice-recorder";
import type { TtsPlayOptions } from "@/hooks/use-tts-playback";

const RESUME_AFTER_TTS_MS = 300;
const NUDGE_SILENCE_MS = 7000;
const IDLE_AFTER_NUDGE_MS = 10000;

export type MaterialsReviewUiState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking";

type PendingConfirm =
  | { kind: "remove"; itemId: string; name: string }
  | { kind: "move_on" }
  | null;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function toSnapshot(materials: MaterialItem[]): EmaMaterialSnapshot[] {
  return materials.map((item) => ({
    id: item.id,
    name: item.item,
    brand: item.brand,
    qty: item.quantity,
    unit: item.unit,
  }));
}

function labelFor(state: MaterialsReviewUiState): string {
  if (state === "listening") return "Listening…";
  if (state === "thinking") return "Thinking…";
  if (state === "speaking") return "Ema is speaking…";
  return "Tap to talk";
}

export function useMaterialsReviewConversation(options: {
  getMaterials: () => MaterialItem[];
  setMaterials: (
    updater: MaterialItem[] | ((current: MaterialItem[]) => MaterialItem[])
  ) => void;
  playToCompletion: (text: string, ttsOptions?: TtsPlayOptions) => Promise<boolean>;
  ttsOptions: TtsPlayOptions;
  onMoveToPricing: () => void;
}) {
  const getMaterialsRef = useRef(options.getMaterials);
  getMaterialsRef.current = options.getMaterials;
  const setMaterialsRef = useRef(options.setMaterials);
  setMaterialsRef.current = options.setMaterials;
  const playToCompletionRef = useRef(options.playToCompletion);
  playToCompletionRef.current = options.playToCompletion;
  const ttsOptionsRef = useRef(options.ttsOptions);
  ttsOptionsRef.current = options.ttsOptions;
  const onMoveToPricingRef = useRef(options.onMoveToPricing);
  onMoveToPricingRef.current = options.onMoveToPricing;

  const [active, setActive] = useState(false);
  const [uiState, setUiState] = useState<MaterialsReviewUiState>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const activeRef = useRef(false);
  const uiStateRef = useRef<MaterialsReviewUiState>("idle");
  const generationRef = useRef(0);
  const lastEmaLinesRef = useRef<string[]>([]);
  const pendingRef = useRef<PendingConfirm>(null);
  const nudgedRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const turnHandlerRef = useRef<
    (blob: Blob, meta: VoiceRecordingMeta) => Promise<void>
  >(async () => undefined);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current != null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (resumeTimerRef.current != null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const mic = useConversationMic({
    onTurnComplete: (blob, meta) => {
      void turnHandlerRef.current(blob, meta);
    },
    onSpeechStart: () => {
      nudgedRef.current = false;
      if (silenceTimerRef.current != null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
    },
  });

  const micRef = useRef(mic);
  micRef.current = mic;

  const setUi = useCallback((next: MaterialsReviewUiState) => {
    uiStateRef.current = next;
    setUiState(next);
  }, []);

  const rememberLine = useCallback((text: string) => {
    lastEmaLinesRef.current = [...lastEmaLinesRef.current, text].slice(-2);
  }, []);

  const failIdle = useCallback(
    (spoken?: string) => {
      clearTimers();
      micRef.current.pauseListening();
      const line = spoken || pickPhrase("error_generic");
      setMessage(line);
      setUi("idle");
    },
    [clearTimers, setUi]
  );

  const speakLine = useCallback(
    async (text: string, generation: number): Promise<boolean> => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      rememberLine(trimmed);
      setMessage(null);
      setUi("speaking");
      micRef.current.pauseListening();
      const ok = await playToCompletionRef.current(
        trimmed,
        ttsOptionsRef.current
      );
      if (generation !== generationRef.current || !activeRef.current) {
        return false;
      }
      if (!ok) {
        failIdle(pickPhrase("error_generic"));
        return false;
      }
      return true;
    },
    [failIdle, rememberLine, setUi]
  );

  const goIdle = useCallback(() => {
    clearTimers();
    micRef.current.pauseListening();
    setUi("idle");
  }, [clearTimers, setUi]);

  const listenAfterSpeech = useCallback(
    (generation: number) => {
      if (generation !== generationRef.current || !activeRef.current) return;
      clearTimers();
      resumeTimerRef.current = window.setTimeout(() => {
        if (generation !== generationRef.current || !activeRef.current) return;
        if (!micRef.current.hasStream) {
          failIdle(pickPhrase("error_generic"));
          return;
        }
        const started = micRef.current.startListening();
        if (!started) {
          failIdle(pickPhrase("error_generic"));
          return;
        }
        setUi("listening");
        nudgedRef.current = false;
        silenceTimerRef.current = window.setTimeout(() => {
          if (generation !== generationRef.current || !activeRef.current) return;
          if (uiStateRef.current !== "listening") return;
          void (async () => {
            const line = pickPhrase("nudge");
            const ok = await speakLine(line, generation);
            if (!ok) return;
            await delay(RESUME_AFTER_TTS_MS);
            if (generation !== generationRef.current || !activeRef.current) {
              return;
            }
            silenceTimerRef.current = window.setTimeout(() => {
              if (generation !== generationRef.current || !activeRef.current) {
                return;
              }
              goIdle();
            }, IDLE_AFTER_NUDGE_MS);
            if (!micRef.current.hasStream) {
              goIdle();
              return;
            }
            const resumed = micRef.current.startListening();
            if (!resumed) {
              goIdle();
              return;
            }
            setUi("listening");
            nudgedRef.current = true;
          })();
        }, NUDGE_SILENCE_MS);
      }, RESUME_AFTER_TTS_MS);
    },
    [clearTimers, failIdle, goIdle, setUi, speakLine]
  );

  const applyAddItems = useCallback((items: NonNullable<EmaTurnResponse["args"]["items"]>) => {
    setMaterialsRef.current((current) => [
      ...current,
      ...items.map((item) =>
        createMaterialItem({
          item: item.name,
          brand: item.brand,
          quantity: item.qty,
          unit: item.unit,
        })
      ),
    ]);
  }, []);

  const applyUpdate = useCallback(
    (itemId: string, fields: NonNullable<EmaTurnResponse["args"]["fields"]>) => {
      setMaterialsRef.current((current) =>
        current.map((item) => {
          if (item.id !== itemId) return item;
          return {
            ...item,
            item: fields.name ?? item.item,
            brand: fields.brand ?? item.brand,
            quantity: fields.qty ?? item.quantity,
            unit: fields.unit ?? item.unit,
          };
        })
      );
    },
    []
  );

  const applyRemove = useCallback((itemId: string) => {
    setMaterialsRef.current((current) =>
      current.filter((item) => item.id !== itemId)
    );
  }, []);

  const handleIntent = useCallback(
    async (result: EmaTurnResponse, generation: number) => {
      const materials = getMaterialsRef.current();
      const pending = pendingRef.current;

      if (result.intent === "affirm" && pending?.kind === "remove") {
        applyRemove(pending.itemId);
        pendingRef.current = null;
        const line = pickPhrase("ack_removed", { name: pending.name });
        const ok = await speakLine(line, generation);
        if (ok) listenAfterSpeech(generation);
        return;
      }

      if (result.intent === "deny" && pending?.kind === "remove") {
        pendingRef.current = null;
        const ok = await speakLine("Okay, keeping it.", generation);
        if (ok) listenAfterSpeech(generation);
        return;
      }

      if (result.intent === "affirm" && pending?.kind === "move_on") {
        pendingRef.current = null;
        activeRef.current = false;
        setActive(false);
        clearTimers();
        micRef.current.pauseListening();
        setUi("idle");
        onMoveToPricingRef.current();
        return;
      }

      if (result.intent === "deny" && pending?.kind === "move_on") {
        pendingRef.current = null;
        const ok = await speakLine("Okay, still on the list.", generation);
        if (ok) listenAfterSpeech(generation);
        return;
      }

      pendingRef.current = null;

      if (result.intent === "add_items") {
        const items = result.args.items ?? [];
        applyAddItems(items);
        const ok = await speakLine(pickPhrase("ack_added"), generation);
        if (ok) listenAfterSpeech(generation);
        return;
      }

      if (result.intent === "update_item" && result.args.itemId) {
        const target = materials.find((item) => item.id === result.args.itemId);
        applyUpdate(result.args.itemId, result.args.fields ?? {});
        const qty = result.args.fields?.qty ?? target?.quantity ?? "";
        const ok = await speakLine(
          pickPhrase("ack_updated", { qty }),
          generation
        );
        if (ok) listenAfterSpeech(generation);
        return;
      }

      if (result.intent === "remove_item" && result.args.itemId) {
        const target = materials.find((item) => item.id === result.args.itemId);
        const name = target?.item || "that item";
        pendingRef.current = {
          kind: "remove",
          itemId: result.args.itemId,
          name,
        };
        const ok = await speakLine(`Remove ${name}, right?`, generation);
        if (ok) listenAfterSpeech(generation);
        return;
      }

      if (result.intent === "question") {
        const answer =
          result.answer.trim() ||
          "I can only answer from the materials on this list.";
        const ok = await speakLine(answer, generation);
        if (ok) listenAfterSpeech(generation);
        return;
      }

      if (result.intent === "done") {
        const n = getMaterialsRef.current().length;
        pendingRef.current = { kind: "move_on" };
        const ok = await speakLine(pickPhrase("ask_move_on", { n }), generation);
        if (ok) listenAfterSpeech(generation);
        return;
      }

      const clarify =
        result.answer.trim() || pickPhrase("clarify_generic");
      const ok = await speakLine(clarify, generation);
      if (ok) listenAfterSpeech(generation);
    },
    [
      applyAddItems,
      applyRemove,
      applyUpdate,
      clearTimers,
      listenAfterSpeech,
      setUi,
      speakLine,
    ]
  );

  const processTurn = useCallback(
    async (blob: Blob, meta: VoiceRecordingMeta) => {
      const generation = generationRef.current;
      if (!activeRef.current) return;

      if (!meta.hasSpeech || blob.size === 0) {
        if (uiStateRef.current === "thinking" || uiStateRef.current === "speaking") {
          return;
        }
        listenAfterSpeech(generation);
        return;
      }

      setUi("thinking");
      setMessage(null);

      try {
        const formData = new FormData();
        formData.append("audio", blob, "recording.webm");
        formData.append("extract", "false");
        const transcribeResponse = await fetch("/api/transcribe", {
          method: "POST",
          body: formData,
        });
        const transcribeData = (await transcribeResponse.json()) as {
          transcript?: string;
          noSpeech?: boolean;
          error?: string;
        };

        if (generation !== generationRef.current || !activeRef.current) return;

        if (!transcribeResponse.ok && !transcribeData.noSpeech) {
          failIdle(pickPhrase("error_generic"));
          return;
        }

        const transcript = transcribeData.transcript?.trim() ?? "";
        if (transcribeData.noSpeech || !transcript) {
          listenAfterSpeech(generation);
          return;
        }

        const turnResponse = await fetch("/api/ema-turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript,
            step: "materials_review",
            materials: toSnapshot(getMaterialsRef.current()),
            lastEmaLines: lastEmaLinesRef.current.slice(-2),
          }),
        });

        if (generation !== generationRef.current || !activeRef.current) return;

        if (!turnResponse.ok) {
          failIdle(pickPhrase("error_generic"));
          return;
        }

        const result = (await turnResponse.json()) as EmaTurnResponse;
        if (!result?.intent) {
          failIdle(pickPhrase("error_generic"));
          return;
        }

        await handleIntent(result, generation);
      } catch {
        if (generation !== generationRef.current || !activeRef.current) return;
        failIdle(pickPhrase("error_generic"));
      }
    },
    [failIdle, handleIntent, listenAfterSpeech, setUi]
  );

  turnHandlerRef.current = processTurn;

  const stop = useCallback(() => {
    generationRef.current += 1;
    activeRef.current = false;
    pendingRef.current = null;
    clearTimers();
    micRef.current.pauseListening();
    setActive(false);
    setUi("idle");
    setMessage(null);
  }, [clearTimers, setUi]);

  const begin = useCallback(async (itemCount?: number) => {
    if (activeRef.current) return;
    generationRef.current += 1;
    const generation = generationRef.current;
    activeRef.current = true;
    pendingRef.current = null;
    nudgedRef.current = false;
    lastEmaLinesRef.current = [];
    setActive(true);
    setMessage(null);

    const n = itemCount ?? getMaterialsRef.current().length;
    const opening = pickPhrase("review_open", { n });
    const ok = await speakLine(opening, generation);
    if (!ok) return;
    listenAfterSpeech(generation);
  }, [listenAfterSpeech, speakLine]);

  const prepareFromUserGesture = useCallback(async () => {
    return mic.acquireStream();
  }, [mic]);

  const handleTapToTalk = useCallback(async () => {
    if (uiStateRef.current === "speaking" || uiStateRef.current === "thinking") {
      return;
    }

    const acquired = await micRef.current.acquireStream();
    if (!acquired) {
      failIdle(pickPhrase("error_generic"));
      return;
    }

    if (!activeRef.current) {
      await begin();
      return;
    }

    if (uiStateRef.current === "listening") {
      micRef.current.stopTurn();
      return;
    }

    clearTimers();
    setMessage(null);
    const started = micRef.current.startListening();
    if (!started) {
      failIdle(pickPhrase("error_generic"));
      return;
    }
    setUi("listening");
  }, [begin, clearTimers, failIdle, setUi]);

  const release = useCallback(() => {
    stop();
    micRef.current.releaseStream();
  }, [stop]);

  useEffect(() => {
    return () => {
      generationRef.current += 1;
      clearTimers();
    };
  }, [clearTimers]);

  return {
    active,
    uiState,
    label: labelFor(uiState),
    message: message || mic.error,
    levels: mic.levels,
    isListening: mic.isListening,
    prepareFromUserGesture,
    begin,
    stop,
    release,
    handleTapToTalk,
  };
}
