"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceRecordingMeta } from "@/hooks/use-voice-recorder";

const SILENCE_THRESHOLD = 0.015;
const LOW_VOLUME_RMS = 0.02;
const MIN_SPEECH_MS = 600;
const END_SILENCE_MS = 1200;
const MAX_TURN_MS = 20000;
const BAR_COUNT = 18;
const LEVEL_SMOOTHING = 0.72;

function flatLevels(count: number, value = 0.04): number[] {
  return Array.from({ length: count }, () => value);
}

type ConversationMicStatus = "idle" | "listening" | "paused";

export function useConversationMic(options: {
  onTurnComplete: (blob: Blob, meta: VoiceRecordingMeta) => void | Promise<void>;
  onSpeechStart?: () => void;
}) {
  const onTurnCompleteRef = useRef(options.onTurnComplete);
  onTurnCompleteRef.current = options.onTurnComplete;
  const onSpeechStartRef = useRef(options.onSpeechStart);
  onSpeechStartRef.current = options.onSpeechStart;

  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const turnStartedAtRef = useRef<number>(0);
  const silenceStartRef = useRef<number | null>(null);
  const lastSpeechSampleAtRef = useRef<number | null>(null);
  const speechDurationMsRef = useRef(0);
  const peakRmsRef = useRef(0);
  const heardSpeechRef = useRef(false);
  const speechNotifiedRef = useRef(false);
  const smoothedLevelsRef = useRef<number[]>(flatLevels(BAR_COUNT));

  const [status, setStatus] = useState<ConversationMicStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [levels, setLevels] = useState<number[]>(() => flatLevels(BAR_COUNT));
  const [hasStream, setHasStream] = useState(false);

  const stopAnalyserLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const setTrackEnabled = useCallback((enabled: boolean) => {
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
  }, []);

  const ensureAudioGraph = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return null;
    if (!audioContextRef.current) {
      const ctx = new AudioContext();
      audioContextRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.65;
      analyserRef.current = analyser;
      source.connect(analyser);
    }
    if (audioContextRef.current.state === "suspended") {
      void audioContextRef.current.resume();
    }
    return analyserRef.current;
  }, []);

  const finishTurn = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    stopAnalyserLoop();
    recorder.stop();
  }, [stopAnalyserLoop]);

  const startListening = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || stream.getAudioTracks().every((track) => track.readyState !== "live")) {
      setError("Microphone isn't available. Tap to talk.");
      setHasStream(false);
      setStatus("idle");
      return false;
    }

    const analyser = ensureAudioGraph();
    if (!analyser) {
      setError("Microphone isn't available. Tap to talk.");
      setStatus("idle");
      return false;
    }

    setError(null);
    setTrackEnabled(true);
    chunksRef.current = [];
    speechDurationMsRef.current = 0;
    peakRmsRef.current = 0;
    lastSpeechSampleAtRef.current = null;
    heardSpeechRef.current = false;
    speechNotifiedRef.current = false;
    silenceStartRef.current = null;
    turnStartedAtRef.current = Date.now();
    smoothedLevelsRef.current = flatLevels(BAR_COUNT);
    setLevels(flatLevels(BAR_COUNT));

    try {
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      mediaRecorder.onstop = () => {
        setTrackEnabled(false);
        setStatus("paused");
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const speechDurationMs = speechDurationMsRef.current;
        const peakRms = peakRmsRef.current;
        const meta: VoiceRecordingMeta = {
          speechDurationMs,
          peakRms,
          hasSpeech:
            speechDurationMs >= MIN_SPEECH_MS && peakRms >= LOW_VOLUME_RMS,
        };
        void onTurnCompleteRef.current(blob, meta);
      };

      const timeData = new Uint8Array(analyser.fftSize);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const monitor = () => {
        analyser.getByteTimeDomainData(timeData);
        let sum = 0;
        for (let i = 0; i < timeData.length; i += 1) {
          const normalized = (timeData[i]! - 128) / 128;
          sum += normalized * normalized;
        }
        const volume = Math.sqrt(sum / timeData.length);
        const now = Date.now();

        if (volume > peakRmsRef.current) peakRmsRef.current = volume;

        analyser.getByteFrequencyData(freqData);
        const usableBins = Math.floor(freqData.length * 0.45);
        const chunk = Math.max(1, Math.floor(usableBins / BAR_COUNT));
        const next = smoothedLevelsRef.current.slice();
        for (let bar = 0; bar < BAR_COUNT; bar += 1) {
          const start = bar * chunk;
          let bucket = 0;
          for (let j = 0; j < chunk; j += 1) {
            bucket += freqData[start + j] ?? 0;
          }
          const raw = Math.min(1, bucket / (chunk * 255));
          const gated = raw < 0.045 ? 0.03 : Math.pow(raw, 0.85);
          next[bar] = next[bar]! * LEVEL_SMOOTHING + gated * (1 - LEVEL_SMOOTHING);
        }
        smoothedLevelsRef.current = next;
        setLevels(next.slice());

        if (now - turnStartedAtRef.current >= MAX_TURN_MS) {
          finishTurn();
          return;
        }

        if (volume >= SILENCE_THRESHOLD) {
          if (lastSpeechSampleAtRef.current != null) {
            speechDurationMsRef.current += now - lastSpeechSampleAtRef.current;
          }
          lastSpeechSampleAtRef.current = now;
          if (speechDurationMsRef.current >= MIN_SPEECH_MS) {
            heardSpeechRef.current = true;
            if (!speechNotifiedRef.current) {
              speechNotifiedRef.current = true;
              onSpeechStartRef.current?.();
            }
          }
          silenceStartRef.current = null;
        } else {
          lastSpeechSampleAtRef.current = null;
          if (!silenceStartRef.current) {
            silenceStartRef.current = now;
          } else if (
            heardSpeechRef.current &&
            now - silenceStartRef.current >= END_SILENCE_MS
          ) {
            finishTurn();
            return;
          }
        }

        rafRef.current = requestAnimationFrame(monitor);
      };

      mediaRecorder.start();
      setStatus("listening");
      rafRef.current = requestAnimationFrame(monitor);
      return true;
    } catch {
      setError("Couldn't start listening. Tap to talk.");
      setStatus("idle");
      return false;
    }
  }, [ensureAudioGraph, finishTurn, setTrackEnabled]);

  const pauseListening = useCallback(() => {
    stopAnalyserLoop();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === "recording") {
      recorder.onstop = () => {
        setTrackEnabled(false);
        setStatus("paused");
      };
      recorder.stop();
    } else {
      setTrackEnabled(false);
      setStatus("paused");
    }
  }, [setTrackEnabled, stopAnalyserLoop]);

  const acquireStream = useCallback(async (): Promise<boolean> => {
    setError(null);
    const existing = streamRef.current;
    if (existing && existing.getAudioTracks().some((track) => track.readyState === "live")) {
      setHasStream(true);
      setTrackEnabled(false);
      return true;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      stream.getAudioTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          setHasStream(false);
          setError("Microphone permission was lost. Tap to talk.");
          setStatus("idle");
        });
      });
      setHasStream(true);
      setTrackEnabled(false);
      return true;
    } catch {
      setError("Microphone access denied. Tap to talk.");
      setHasStream(false);
      setStatus("idle");
      return false;
    }
  }, [setTrackEnabled]);

  const releaseStream = useCallback(() => {
    stopAnalyserLoop();
    try {
      sourceNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      analyserRef.current?.disconnect();
    } catch {
      // ignore
    }
    sourceNodeRef.current = null;
    analyserRef.current = null;
    const ctx = audioContextRef.current;
    audioContextRef.current = null;
    if (ctx) void ctx.close().catch(() => undefined);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    mediaRecorderRef.current = null;
    setHasStream(false);
    setStatus("idle");
    setLevels(flatLevels(BAR_COUNT));
  }, [stopAnalyserLoop]);

  useEffect(() => {
    return () => {
      releaseStream();
    };
  }, [releaseStream]);

  return {
    status,
    error,
    levels,
    hasStream,
    acquireStream,
    startListening,
    pauseListening,
    stopTurn: finishTurn,
    releaseStream,
    hasLiveStream: () =>
      Boolean(
        streamRef.current
          ?.getAudioTracks()
          .some((track) => track.readyState === "live")
      ),
    setError,
    isListening: status === "listening",
  };
}
