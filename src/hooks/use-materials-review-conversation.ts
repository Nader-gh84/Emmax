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

/** Idle listen window before Ema closes the mic. Shorten for testing. */
export const IDLE_CLOSE_MS = 60_000;
const RESUME_AFTER_TTS_MS = 300;

export type MaterialsReviewUiState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "off";

type PendingConfirm = { kind: "remove"; itemId: string; name: string } | null;

function toSnapshot(materials: MaterialItem[]): EmaMaterialSnapshot[] {
  return materials.map((item) => ({
    id: item.id,
    name: item.item,
    brand: item.brand,
    qty: item.quantity,
    unit: item.unit,
  }));
}

function itemKey(name: string, brand: string): string {
  return `${name.trim().toLowerCase()}|${brand.trim().toLowerCase()}`;
}

function labelFor(state: MaterialsReviewUiState): string {
  if (state === "listening") {
    return "Listening… say a change or add more items";
  }
  if (state === "thinking") return "Thinking…";
  if (state === "speaking") return "Ema is speaking…";
  return "Mic is off. Tap to talk";
}

export function useMaterialsReviewConversation(options: {
  getMaterials: () => MaterialItem[];
  setMaterials: (
    updater: MaterialItem[] | ((current: MaterialItem[]) => MaterialItem[])
  ) => void;
  playToCompletion: (text: string, ttsOptions?: TtsPlayOptions) => Promise<boolean>;
  stopPlayback?: () => void;
  ttsOptions: TtsPlayOptions;
}) {
  const getMaterialsRef = useRef(options.getMaterials);
  getMaterialsRef.current = options.getMaterials;
  const setMaterialsRef = useRef(options.setMaterials);
  setMaterialsRef.current = options.setMaterials;
  const playToCompletionRef = useRef(options.playToCompletion);
  playToCompletionRef.current = options.playToCompletion;
  const stopPlaybackRef = useRef(options.stopPlayback);
  stopPlaybackRef.current = options.stopPlayback;
  const ttsOptionsRef = useRef(options.ttsOptions);
  ttsOptionsRef.current = options.ttsOptions;

  const [active, setActive] = useState(false);
  const [uiState, setUiState] = useState<MaterialsReviewUiState>("off");
  const [message, setMessage] = useState<string | null>(null);
  const activeRef = useRef(false);
  const uiStateRef = useRef<MaterialsReviewUiState>("off");
  const generationRef = useRef(0);
  const lastEmaLinesRef = useRef<string[]>([]);
  const pendingRef = useRef<PendingConfirm>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const idleDeadlineRef = useRef<number>(0);
  const transcribeInFlightRef = useRef(false);
  const closingMicRef = useRef(false);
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

  const setMicOff = useCallback(
    (hint?: string) => {
      clearTimers();
      micRef.current.pauseListening();
      micRef.current.releaseStream();
      setUi("off");
      setMessage(hint ?? null);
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
      if (generation !== generationRef.current) {
        return false;
      }
      if (!ok) {
        setMicOff(pickPhrase("error_generic"));
        return false;
      }
      return true;
    },
    [rememberLine, setMicOff, setUi]
  );

  const closeMicAfterIdle = useCallback(
    async (generation: number) => {
      if (closingMicRef.current) return;
      closingMicRef.current = true;
      clearTimers();
      micRef.current.pauseListening();
      setUi("speaking");
      const line = pickPhrase("mic_closing");
      await speakLine(line, generation);
      if (generation !== generationRef.current) {
        closingMicRef.current = false;
        return;
      }
      micRef.current.releaseStream();
      setUi("off");
      setMessage(null);
      clearTimers();
      closingMicRef.current = false;
    },
    [clearTimers, setUi, speakLine]
  );

  const armIdleTimer = useCallback(
    (generation: number) => {
      if (silenceTimerRef.current != null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      const remaining = idleDeadlineRef.current - Date.now();
      if (remaining <= 0) {
        void closeMicAfterIdle(generation);
        return;
      }
      silenceTimerRef.current = window.setTimeout(() => {
        if (generation !== generationRef.current || !activeRef.current) return;
        if (uiStateRef.current !== "listening") return;
        void closeMicAfterIdle(generation);
      }, remaining);
    },
    [closeMicAfterIdle]
  );

  const resetIdleTimer = useCallback(
    (generation: number) => {
      idleDeadlineRef.current = Date.now() + IDLE_CLOSE_MS;
      armIdleTimer(generation);
    },
    [armIdleTimer]
  );

  const listenAfterSpeech = useCallback(
    (generation: number, resetIdle: boolean) => {
      if (generation !== generationRef.current || !activeRef.current) return;
      if (resumeTimerRef.current != null) {
        window.clearTimeout(resumeTimerRef.current);
      }
      resumeTimerRef.current = window.setTimeout(() => {
        if (generation !== generationRef.current || !activeRef.current) return;
        if (!micRef.current.hasLiveStream()) {
          setMicOff(pickPhrase("error_generic"));
          return;
        }
        const started = micRef.current.startListening();
        if (!started) {
          setMicOff(pickPhrase("error_generic"));
          return;
        }
        setUi("listening");
        if (resetIdle) {
          resetIdleTimer(generation);
        } else {
          armIdleTimer(generation);
        }
      }, RESUME_AFTER_TTS_MS);
    },
    [armIdleTimer, resetIdleTimer, setMicOff, setUi]
  );

  const applyAddItems = useCallback((items: NonNullable<EmaTurnResponse["args"]["items"]>) => {
    setMaterialsRef.current((current) => {
      const next = current.map((item) => ({ ...item }));
      for (const incoming of items) {
        const key = itemKey(incoming.name, incoming.brand);
        const existing = next.find(
          (item) => itemKey(item.item, item.brand) === key
        );
        if (existing) {
          existing.quantity += incoming.qty;
        } else {
          next.push(
            createMaterialItem({
              item: incoming.name,
              brand: incoming.brand,
              quantity: incoming.qty,
              unit: incoming.unit,
            })
          );
        }
      }
      return next;
    });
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
        if (ok) listenAfterSpeech(generation, true);
        return;
      }

      if (result.intent === "deny" && pending?.kind === "remove") {
        pendingRef.current = null;
        const ok = await speakLine("Okay, keeping it.", generation);
        if (ok) listenAfterSpeech(generation, false);
        return;
      }

      pendingRef.current = null;

      if (result.intent === "add_items") {
        const items = result.args.items ?? [];
        applyAddItems(items);
        const ok = await speakLine(pickPhrase("ack_added"), generation);
        if (ok) listenAfterSpeech(generation, true);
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
        if (ok) listenAfterSpeech(generation, true);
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
        if (ok) listenAfterSpeech(generation, true);
        return;
      }

      if (result.intent === "question") {
        const answer =
          result.answer.trim() ||
          "I can only answer from the materials on this list.";
        const ok = await speakLine(answer, generation);
        if (ok) listenAfterSpeech(generation, true);
        return;
      }

      if (result.intent === "done" || result.intent === "affirm") {
        listenAfterSpeech(generation, false);
        return;
      }

      const clarify =
        result.answer.trim() || pickPhrase("clarify_generic");
      const ok = await speakLine(clarify, generation);
      if (ok) listenAfterSpeech(generation, false);
    },
    [
      applyAddItems,
      applyRemove,
      applyUpdate,
      listenAfterSpeech,
      speakLine,
    ]
  );

  const processTurn = useCallback(
    async (blob: Blob, meta: VoiceRecordingMeta) => {
      const generation = generationRef.current;
      if (!activeRef.current || closingMicRef.current) return;

      if (transcribeInFlightRef.current) {
        listenAfterSpeech(generation, false);
        return;
      }

      if (!meta.hasSpeech || blob.size === 0) {
        if (uiStateRef.current === "thinking" || uiStateRef.current === "speaking") {
          return;
        }
        listenAfterSpeech(generation, false);
        return;
      }

      setUi("thinking");
      setMessage(null);
      transcribeInFlightRef.current = true;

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
          setMicOff(pickPhrase("error_generic"));
          return;
        }

        const transcript = transcribeData.transcript?.trim() ?? "";
        if (transcribeData.noSpeech || !transcript) {
          listenAfterSpeech(generation, false);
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
          setMicOff(pickPhrase("error_generic"));
          return;
        }

        const result = (await turnResponse.json()) as EmaTurnResponse;
        if (!result?.intent) {
          setMicOff(pickPhrase("error_generic"));
          return;
        }

        await handleIntent(result, generation);
      } catch {
        if (generation !== generationRef.current || !activeRef.current) return;
        setMicOff(pickPhrase("error_generic"));
      } finally {
        transcribeInFlightRef.current = false;
      }
    },
    [handleIntent, listenAfterSpeech, setMicOff, setUi]
  );

  turnHandlerRef.current = processTurn;

  const startListeningSession = useCallback(
    async (generation: number) => {
      if (!micRef.current.hasLiveStream()) {
        const acquired = await micRef.current.acquireStream();
        if (!acquired) {
          setMicOff(pickPhrase("error_generic"));
          return;
        }
      }
      const started = micRef.current.startListening();
      if (!started) {
        setMicOff(pickPhrase("error_generic"));
        return;
      }
      setUi("listening");
      resetIdleTimer(generation);
    },
    [resetIdleTimer, setMicOff, setUi]
  );

  const stop = useCallback(() => {
    generationRef.current += 1;
    closingMicRef.current = false;
    pendingRef.current = null;
    transcribeInFlightRef.current = false;
    stopPlaybackRef.current?.();
    clearTimers();
    micRef.current.pauseListening();
    micRef.current.releaseStream();
    setUi("off");
    setMessage(null);
  }, [clearTimers, setUi]);

  const release = useCallback(() => {
    stop();
    activeRef.current = false;
    setActive(false);
    micRef.current.releaseStream();
  }, [stop]);

  const begin = useCallback(async () => {
    if (
      activeRef.current &&
      (uiStateRef.current === "listening" ||
        uiStateRef.current === "thinking" ||
        uiStateRef.current === "speaking")
    ) {
      return;
    }
    generationRef.current += 1;
    const generation = generationRef.current;
    activeRef.current = true;
    pendingRef.current = null;
    closingMicRef.current = false;
    lastEmaLinesRef.current = [];
    setActive(true);
    setMessage(null);
    await startListeningSession(generation);
  }, [startListeningSession]);

  const prepareFromUserGesture = useCallback(async () => {
    return mic.acquireStream();
  }, [mic]);

  const handleTapToTalk = useCallback(async () => {
    if (uiStateRef.current === "speaking" || uiStateRef.current === "thinking") {
      return;
    }

    if (uiStateRef.current === "listening") {
      generationRef.current += 1;
      stopPlaybackRef.current?.();
      clearTimers();
      micRef.current.pauseListening();
      micRef.current.releaseStream();
      setUi("off");
      setMessage(null);
      return;
    }

    const acquired = await micRef.current.acquireStream();
    if (!acquired) {
      setMicOff(pickPhrase("error_generic"));
      return;
    }

    generationRef.current += 1;
    const generation = generationRef.current;
    activeRef.current = true;
    setActive(true);
    setMessage(null);
    await startListeningSession(generation);
  }, [clearTimers, setMicOff, setUi, startListeningSession]);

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
