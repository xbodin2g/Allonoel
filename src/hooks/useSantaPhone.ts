import { useCallback, useEffect, useRef, useState } from "react";
import {
  OFFLINE_IVR_CATALOG,
  OFFLINE_SANTA_CLIPS,
  hasStoryNoIntent,
} from "@/src/lib/offlineAudioCatalog";
import {
  PhoneOutputPlayer,
  encodeFloat32ToPcm16Buffer,
  playDtmfTone,
  playMagicTransferChime,
  startRingtoneLoop,
} from "@/src/lib/phoneAudio";

export type CallPhase =
  | "idle"
  | "ringing"
  | "ivr_welcome"
  | "ivr_elf"
  | "connecting_santa"
  | "santa_live"
  | "ended";

export type ElfChoice = "1" | "2" | "3";

export type IvrKind =
  | "welcome"
  | "elf_1"
  | "elf_2"
  | "elf_3"
  | "not_understood"
  | "goodbye";

export interface CallTranscriptItem {
  id: string;
  speaker: "atelier" | "lutin" | "santa" | "child";
  label: string;
  text: string;
  timestamp: string;
}

export interface SantaChecklist {
  nameMentioned: boolean;
  ageMentioned: boolean;
  goodBehaviorMentioned: boolean;
  wishesMentioned: boolean;
}

const DEFAULT_NUMBER = "25 12 2026";

export function useSantaPhone() {
  const [dialedNumber, setDialedNumber] = useState<string>("");
  const [phase, setPhase] = useState<CallPhase>("idle");
  const [elfChoice, setElfChoice] = useState<ElfChoice | null>(null);
  const [isSpeakerOn, setIsSpeakerOn] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isKeypadOpen, setIsKeypadOpen] = useState<boolean>(false);
  const [callSeconds, setCallSeconds] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoadingIvr, setIsLoadingIvr] = useState<boolean>(false);
  const [voiceLevel, setVoiceLevel] = useState<number>(0);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [transcripts, setTranscripts] = useState<CallTranscriptItem[]>([]);

  const phaseRef = useRef<CallPhase>("idle");
  const speakerRef = useRef<boolean>(true);
  const mutedRef = useRef<boolean>(false);
  const playerRef = useRef<PhoneOutputPlayer | null>(null);
  const stopRingRef = useRef<(() => void) | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const endedTimeoutRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const ivrWsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const callSessionIdRef = useRef<number>(0);
  const ivrRequestIdRef = useRef<number>(0);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const needsSantaReconnectRef = useRef<boolean>(false);
  const hasAutoReconnectedRef = useRef<boolean>(false);
  const backendModeRef = useRef<"unknown" | "live" | "static">("unknown");
  const speechRecognitionRef = useRef<{
    stop?: () => void;
    abort?: () => void;
  } | null>(null);
  const offlineSilenceTimerRef = useRef<number | null>(null);
  const offlineAdvanceTimerRef = useRef<number | null>(null);
  const ivrCacheRef = useRef<
    Map<string, { audioBase64: string; transcript: string }>
  >(new Map());

  const currentChildTranscriptIdRef = useRef<string | null>(null);
  const currentSantaTranscriptIdRef = useRef<string | null>(null);
  const currentChildTextRef = useRef<string>("");
  const lastChildUtteranceRef = useRef<string>("");

  const waitingForResponseTimerRef = useRef<number | null>(null);
  const networkStallTimerRef = useRef<number | null>(null);
  const ivrIdleTimerRef = useRef<number | null>(null);
  const autoHangUpPollRef = useRef<number | null>(null);
  const ivrStreamEndPollRef = useRef<number | null>(null);
  const speechStateRef = useRef<{
    speaking: boolean;
    startedAt: number;
    lastSoundAt: number;
    peakRms: number;
    noiseFloor: number;
    handledSilenceForTurn: boolean;
    streamActiveUntil: number;
    preRoll: ArrayBuffer[];
  }>({
    speaking: false,
    startedAt: 0,
    lastSoundAt: 0,
    peakRms: 0,
    noiseFloor: 0.005,
    handledSilenceForTurn: true,
    streamActiveUntil: 0,
    preRoll: [],
  });
  const lastLouderPromptAtRef = useRef<number>(0);
  const lastNetworkPromptAtRef = useRef<number>(0);
  const santaHasRespondedThisTurnRef = useRef<boolean>(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    speakerRef.current = isSpeakerOn;
    playerRef.current?.setSpeaker(isSpeakerOn);
  }, [isSpeakerOn]);

  useEffect(() => {
    mutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    if (
      phase === "ivr_welcome" ||
      phase === "ivr_elf" ||
      phase === "connecting_santa" ||
      phase === "santa_live"
    ) {
      const interval = window.setInterval(() => {
        setCallSeconds((s) => s + 1);
      }, 1000);
      return () => clearInterval(interval);
    }
    return undefined;
  }, [phase]);

  useEffect(() => {
    if (phase === "idle" || phase === "ended") {
      setVoiceLevel(0);
      setMicLevel(0);
      return undefined;
    }
    let rafId = 0;
    const tick = () => {
      if (playerRef.current) {
        setVoiceLevel(playerRef.current.getOutputLevel());
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase]);

  const formatTime = () => {
    return new Date().toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const appendTranscript = useCallback(
    (
      speaker: CallTranscriptItem["speaker"],
      label: string,
      text: string,
      existingId?: string | null
    ): string => {
      const id =
        existingId ??
        `${speaker}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setTranscripts((prev) => {
        const idx = prev.findIndex((item) => item.id === id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            text: `${updated[idx].text}${text}`,
          };
          return updated;
        }
        return [
          ...prev,
          {
            id,
            speaker,
            label,
            text,
            timestamp: formatTime(),
          },
        ];
      });
      return id;
    },
    []
  );

  const fetchIvrAudio = useCallback(async (kind: IvrKind) => {
    const cached = ivrCacheRef.current.get(kind);
    if (cached) return cached;

    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 35000);
      try {
        const res = await fetch("./api/ivr-audio", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind }),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
          throw new Error(
            "Le serveur vocal du Pôle Nord n'est pas joignable depuis cet hébergement."
          );
        }
        const data = (await res.json()) as {
          audioBase64?: string;
          transcript?: string;
          error?: string;
        };
        if (!res.ok || !data.audioBase64) {
          throw new Error(
            data.error ?? "Impossible de charger le message de l'Atelier."
          );
        }
        const entry = {
          audioBase64: data.audioBase64,
          transcript: data.transcript ?? "",
        };
        ivrCacheRef.current.set(kind, entry);
        return entry;
      } catch (err: unknown) {
        clearTimeout(timeout);
        if (err instanceof DOMException && err.name === "AbortError") {
          lastError = new Error(
            "Délai dépassé lors de la connexion à l'Atelier du Père Noël."
          );
        } else {
          lastError =
            err instanceof Error
              ? err
              : new Error("Impossible de charger le message de l'Atelier.");
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }

    throw (
      lastError ?? new Error("Impossible de charger le message de l'Atelier.")
    );
  }, []);

  const probeBackendAvailability = useCallback(async (): Promise<boolean> => {
    if (backendModeRef.current === "live") return true;
    if (backendModeRef.current === "static") return false;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1600);
    try {
      const res = await fetch("./api/health", {
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);
      const ct = res.headers.get("content-type") || "";
      if (!res.ok || !ct.includes("application/json")) {
        backendModeRef.current = "static";
        return false;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        hasApiKey?: boolean;
      };
      const hasLive = Boolean(data.ok && data.hasApiKey);
      backendModeRef.current = hasLive ? "live" : "static";
      return hasLive;
    } catch {
      clearTimeout(timer);
      backendModeRef.current = "static";
      return false;
    }
  }, []);

  const cancelTimers = useCallback(() => {
    if (waitingForResponseTimerRef.current !== null) {
      clearTimeout(waitingForResponseTimerRef.current);
      waitingForResponseTimerRef.current = null;
    }
    if (networkStallTimerRef.current !== null) {
      clearTimeout(networkStallTimerRef.current);
      networkStallTimerRef.current = null;
    }
    if (offlineSilenceTimerRef.current !== null) {
      clearTimeout(offlineSilenceTimerRef.current);
      offlineSilenceTimerRef.current = null;
    }
    if (offlineAdvanceTimerRef.current !== null) {
      clearTimeout(offlineAdvanceTimerRef.current);
      offlineAdvanceTimerRef.current = null;
    }
  }, []);

  const clearIvrAndAutoHangUpTimers = useCallback(() => {
    if (ivrIdleTimerRef.current !== null) {
      clearTimeout(ivrIdleTimerRef.current);
      ivrIdleTimerRef.current = null;
    }
    if (autoHangUpPollRef.current !== null) {
      clearInterval(autoHangUpPollRef.current);
      autoHangUpPollRef.current = null;
    }
    if (ivrStreamEndPollRef.current !== null) {
      clearInterval(ivrStreamEndPollRef.current);
      ivrStreamEndPollRef.current = null;
    }
  }, []);

  const closeIvrStreamSocket = useCallback(() => {
    if (ivrWsRef.current) {
      try {
        ivrWsRef.current.onopen = null;
        ivrWsRef.current.onmessage = null;
        ivrWsRef.current.onerror = null;
        ivrWsRef.current.onclose = null;
        ivrWsRef.current.close();
      } catch {
        // ignore
      }
      ivrWsRef.current = null;
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel) {
      void sentinel.release().catch(() => {});
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    const isCallActiveNow = () =>
      phaseRef.current !== "idle" && phaseRef.current !== "ended";
    if (document.visibilityState !== "visible") return;
    if (!isCallActiveNow()) return;
    if (wakeLockRef.current && !wakeLockRef.current.released) return;

    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> };
    };
    if (!nav.wakeLock?.request) return;

    const activeSessionId = callSessionIdRef.current;
    try {
      const sentinel = await nav.wakeLock.request("screen");
      if (
        callSessionIdRef.current !== activeSessionId ||
        !isCallActiveNow()
      ) {
        void sentinel.release().catch(() => {});
        return;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
        }
      });
    } catch {
      // Browser / battery-saver mode may deny Wake Lock
    }
  }, []);

  const playIvrKind = useCallback(
    async (
      kind: IvrKind,
      options: {
        speaker: "atelier" | "lutin";
        label: string;
        withSongBackdrop?: boolean;
        onBeforeAudio?: () => Promise<void> | void;
        onEnded?: () => void;
        onError?: (message: string) => void;
      }
    ) => {
      clearIvrAndAutoHangUpTimers();
      closeIvrStreamSocket();
      ivrRequestIdRef.current += 1;

      const sessionId = callSessionIdRef.current;
      const reqId = ivrRequestIdRef.current;
      const isValid = () =>
        callSessionIdRef.current === sessionId &&
        ivrRequestIdRef.current === reqId;

      const player = playerRef.current;
      if (!player) return;

      player.stopIvr();
      player.clearPcmQueue();

      const cached = ivrCacheRef.current.get(kind);
      if (cached) {
        try {
          await options.onBeforeAudio?.();
          if (!isValid()) return;
          if (cached.transcript) {
            appendTranscript(options.speaker, options.label, cached.transcript);
          }
          await player.playWavBase64(cached.audioBase64, {
            withSongBackdrop: options.withSongBackdrop,
            onEnded: () => {
              if (isValid()) options.onEnded?.();
            },
          });
        } catch (err: unknown) {
          if (isValid()) {
            options.onError?.(
              err instanceof Error
                ? err.message
                : "Erreur audio avec l'Atelier du Père Noël."
            );
          }
        }
        return;
      }

      let receivedAudio = false;
      let transcriptText = "";
      let transcriptAppended = false;
      let gateStarted = false;
      let gateResolved = false;
      let streamDone = false;
      let fallbackTriggered = false;
      const pendingPcm: string[] = [];
      let noAudioFallbackTimer: number | null = null;

      const clearNoAudioTimer = () => {
        if (noAudioFallbackTimer !== null) {
          clearTimeout(noAudioFallbackTimer);
          noAudioFallbackTimer = null;
        }
      };

      const playOfflineIvrFallback = async () => {
        if (!isValid()) return;
        clearNoAudioTimer();
        closeIvrStreamSocket();
        const offlineClip = OFFLINE_IVR_CATALOG[kind];
        try {
          await options.onBeforeAudio?.();
          if (!isValid()) return;
          if (offlineClip.transcript && !transcriptAppended) {
            transcriptAppended = true;
            appendTranscript(
              options.speaker,
              options.label,
              offlineClip.transcript
            );
          }
          await player.playAudioUrl(offlineClip.url, {
            withSongBackdrop: options.withSongBackdrop,
            onEnded: () => {
              if (isValid()) options.onEnded?.();
            },
          });
        } catch (err: unknown) {
          if (isValid()) {
            options.onError?.(
              err instanceof Error
                ? err.message
                : "Erreur audio avec l'Atelier du Père Noël."
            );
          }
        }
      };

      // Probe static vs live backend once so GitHub Pages skips doomed WebSocket attempts immediately
      if (backendModeRef.current === "unknown") {
        const hasBackend = await probeBackendAvailability();
        if (!isValid()) return;
        if (!hasBackend) {
          await playOfflineIvrFallback();
          return;
        }
      } else if (backendModeRef.current === "static") {
        await playOfflineIvrFallback();
        return;
      }

      const startEndPolling = () => {
        if (ivrStreamEndPollRef.current !== null) {
          clearInterval(ivrStreamEndPollRef.current);
        }
        ivrStreamEndPollRef.current = window.setInterval(() => {
          if (!isValid()) {
            if (ivrStreamEndPollRef.current !== null) {
              clearInterval(ivrStreamEndPollRef.current);
              ivrStreamEndPollRef.current = null;
            }
            return;
          }
          if (!player.isPlayingPcmOrIvr()) {
            if (ivrStreamEndPollRef.current !== null) {
              clearInterval(ivrStreamEndPollRef.current);
              ivrStreamEndPollRef.current = null;
            }
            player.stopMusicBackdrop();
            options.onEnded?.();
          }
        }, 120);
      };

      const ensureGateAndFlush = () => {
        if (gateStarted) return;
        gateStarted = true;
        void (async () => {
          try {
            await options.onBeforeAudio?.();
            if (!isValid()) return;
            gateResolved = true;
            await player.ensureResumed().catch(() => {});
            if (!isValid()) return;
            if (transcriptText && !transcriptAppended) {
              transcriptAppended = true;
              appendTranscript(options.speaker, options.label, transcriptText);
            }
            if (options.withSongBackdrop) {
              player.startMusicBackdrop();
            }
            while (pendingPcm.length > 0) {
              const chunk = pendingPcm.shift()!;
              player.enqueuePcm24k(chunk, false);
            }
            if (streamDone) {
              startEndPolling();
            }
          } catch (err: unknown) {
            if (isValid()) {
              options.onError?.(
                err instanceof Error
                  ? err.message
                  : "Erreur audio avec l'Atelier du Père Noël."
              );
            }
          }
        })();
      };

      const triggerHttpFallback = async () => {
        if (fallbackTriggered || receivedAudio || !isValid()) return;
        fallbackTriggered = true;
        clearNoAudioTimer();
        closeIvrStreamSocket();

        try {
          const entry = await fetchIvrAudio(kind);
          if (!isValid()) return;
          await options.onBeforeAudio?.();
          if (!isValid()) return;
          if (entry.transcript) {
            appendTranscript(options.speaker, options.label, entry.transcript);
          }
          await player.playWavBase64(entry.audioBase64, {
            withSongBackdrop: options.withSongBackdrop,
            onEnded: () => {
              if (isValid()) options.onEnded?.();
            },
          });
        } catch {
          // Seamless fallback to bundled MP3 clips when running on static hosting or offline
          backendModeRef.current = "static";
          await playOfflineIvrFallback();
        }
      };

      try {
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = new URL(
          `./ws/ivr-stream?kind=${encodeURIComponent(kind)}`,
          window.location.href
        );
        wsUrl.protocol = protocol;
        const ws = new WebSocket(wsUrl.toString());
        ivrWsRef.current = ws;

        noAudioFallbackTimer = window.setTimeout(() => {
          if (!receivedAudio && isValid()) {
            void triggerHttpFallback();
          }
        }, 7500);

        ws.onmessage = async (event) => {
          if (!isValid()) return;
          try {
            const msg = JSON.parse(event.data as string) as {
              type?: string;
              text?: string;
              data?: string;
              audioBase64?: string;
              message?: string;
            };

            if (msg.type === "transcript" && msg.text) {
              transcriptText = msg.text;
            } else if (msg.type === "wav" && msg.audioBase64) {
              receivedAudio = true;
              clearNoAudioTimer();
              closeIvrStreamSocket();
              ivrCacheRef.current.set(kind, {
                audioBase64: msg.audioBase64,
                transcript: transcriptText,
              });
              await options.onBeforeAudio?.();
              if (!isValid()) return;
              if (transcriptText && !transcriptAppended) {
                transcriptAppended = true;
                appendTranscript(options.speaker, options.label, transcriptText);
              }
              await player.playWavBase64(msg.audioBase64, {
                withSongBackdrop: options.withSongBackdrop,
                onEnded: () => {
                  if (isValid()) options.onEnded?.();
                },
              });
            } else if (msg.type === "pcm" && msg.data) {
              if (!receivedAudio) {
                receivedAudio = true;
                clearNoAudioTimer();
              }
              if (gateResolved) {
                player.enqueuePcm24k(msg.data, false);
              } else {
                pendingPcm.push(msg.data);
                ensureGateAndFlush();
              }
            } else if (msg.type === "done") {
              clearNoAudioTimer();
              closeIvrStreamSocket();
              streamDone = true;
              if (gateResolved) {
                startEndPolling();
              }
            } else if (msg.type === "error") {
              clearNoAudioTimer();
              closeIvrStreamSocket();
              if (!receivedAudio) {
                void triggerHttpFallback();
              } else if (isValid()) {
                options.onError?.(
                  msg.message ?? "Erreur audio avec l'Atelier du Père Noël."
                );
              }
            }
          } catch {
            // ignore malformed WS frames
          }
        };

        ws.onerror = () => {
          if (!receivedAudio && isValid()) {
            void triggerHttpFallback();
          }
        };

        ws.onclose = () => {
          clearNoAudioTimer();
          if (ivrWsRef.current === ws) {
            ivrWsRef.current = null;
          }
          if (!receivedAudio && isValid()) {
            void triggerHttpFallback();
          } else if (receivedAudio && !streamDone && isValid()) {
            streamDone = true;
            if (gateResolved) {
              startEndPolling();
            }
          }
        };
      } catch {
        void triggerHttpFallback();
      }
    },
    [
      appendTranscript,
      clearIvrAndAutoHangUpTimers,
      closeIvrStreamSocket,
      fetchIvrAudio,
      probeBackendAvailability,
    ]
  );

  const cleanupMediaAndSocket = useCallback(() => {
    ivrRequestIdRef.current += 1;
    needsSantaReconnectRef.current = false;
    cancelTimers();
    clearIvrAndAutoHangUpTimers();
    closeIvrStreamSocket();
    releaseWakeLock();

    if (stopRingRef.current) {
      stopRingRef.current();
      stopRingRef.current = null;
    }
    if (ringTimeoutRef.current !== null) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.abort?.();
      } catch {
        // ignore
      }
      speechRecognitionRef.current = null;
    }
    if (playerRef.current) {
      playerRef.current.close();
      playerRef.current = null;
    }
    currentChildTranscriptIdRef.current = null;
    currentSantaTranscriptIdRef.current = null;
    currentChildTextRef.current = "";
  }, [
    cancelTimers,
    clearIvrAndAutoHangUpTimers,
    closeIvrStreamSocket,
    releaseWakeLock,
  ]);

  useEffect(() => {
    return () => {
      cleanupMediaAndSocket();
      if (endedTimeoutRef.current !== null) {
        clearTimeout(endedTimeoutRef.current);
      }
    };
  }, [cleanupMediaAndSocket]);

  const hangUp = useCallback(() => {
    callSessionIdRef.current += 1;
    cleanupMediaAndSocket();
    setPhase("ended");
    setIsKeypadOpen(false);
    setIsLoadingIvr(false);
    setMicLevel(0);

    if (endedTimeoutRef.current !== null) {
      clearTimeout(endedTimeoutRef.current);
    }
    endedTimeoutRef.current = window.setTimeout(() => {
      setPhase("idle");
      setElfChoice(null);
      setCallSeconds(0);
    }, 1800);
  }, [cleanupMediaAndSocket]);

  const playNotUnderstood = useCallback(async () => {
    const sessionId = callSessionIdRef.current;
    if (!playerRef.current || phaseRef.current !== "ivr_welcome") return;

    setIsLoadingIvr(true);
    setErrorMessage(null);

    await playIvrKind("not_understood", {
      speaker: "atelier",
      label: "Atelier du Père Noël",
      onBeforeAudio: () => {
        if (
          callSessionIdRef.current !== sessionId ||
          phaseRef.current !== "ivr_welcome"
        ) {
          throw new Error("cancelled");
        }
        setIsLoadingIvr(false);
      },
      onEnded: () => {
        if (
          callSessionIdRef.current !== sessionId ||
          phaseRef.current !== "ivr_welcome"
        ) {
          return;
        }
        clearIvrAndAutoHangUpTimers();
        ivrIdleTimerRef.current = window.setTimeout(() => {
          void playNotUnderstood();
        }, 4500);
      },
      onError: (message) => {
        if (callSessionIdRef.current !== sessionId) return;
        if (message !== "cancelled") {
          setIsLoadingIvr(false);
          setErrorMessage(message);
        }
      },
    });
  }, [clearIvrAndAutoHangUpTimers, playIvrKind]);

  const playAtelierGoodbyeAndHangUp = useCallback(async () => {
    const sessionId = callSessionIdRef.current;
    if (!playerRef.current || phaseRef.current !== "ivr_elf") return;

    setIsLoadingIvr(true);
    setErrorMessage(null);

    await playIvrKind("goodbye", {
      speaker: "atelier",
      label: "Atelier du Père Noël",
      onBeforeAudio: () => {
        if (
          callSessionIdRef.current !== sessionId ||
          phaseRef.current !== "ivr_elf"
        ) {
          throw new Error("cancelled");
        }
        setIsLoadingIvr(false);
      },
      onEnded: () => {
        if (callSessionIdRef.current !== sessionId) return;
        clearIvrAndAutoHangUpTimers();
        ivrIdleTimerRef.current = window.setTimeout(() => {
          if (callSessionIdRef.current === sessionId) {
            hangUp();
          }
        }, 350);
      },
      onError: () => {
        if (callSessionIdRef.current === sessionId) {
          setIsLoadingIvr(false);
          hangUp();
        }
      },
    });
  }, [clearIvrAndAutoHangUpTimers, hangUp, playIvrKind]);

  const playElfChoice = useCallback(
    async (choice: ElfChoice) => {
      const sessionId = callSessionIdRef.current;
      if (!playerRef.current) return;

      setPhase("ivr_elf");
      setElfChoice(choice);
      setIsLoadingIvr(true);
      setErrorMessage(null);

      const kind = `elf_${choice}` as "elf_1" | "elf_2" | "elf_3";
      const labelMap: Record<ElfChoice, string> = {
        "1": "Lutin Pippin (Bêtises)",
        "2": "Lutine Flocon (Vœux)",
        "3": "Chorale des Lutins (Chanson)",
      };

      await playIvrKind(kind, {
        speaker: "lutin",
        label: labelMap[choice],
        withSongBackdrop: choice === "3",
        onBeforeAudio: () => {
          if (callSessionIdRef.current !== sessionId) {
            throw new Error("cancelled");
          }
          setIsLoadingIvr(false);
        },
        onEnded: () => {
          if (
            callSessionIdRef.current !== sessionId ||
            phaseRef.current !== "ivr_elf"
          ) {
            return;
          }
          clearIvrAndAutoHangUpTimers();
          ivrIdleTimerRef.current = window.setTimeout(() => {
            void playAtelierGoodbyeAndHangUp();
          }, 5000);
        },
        onError: (message) => {
          if (callSessionIdRef.current !== sessionId) return;
          if (message !== "cancelled") {
            setIsLoadingIvr(false);
            setErrorMessage(message);
          }
        },
      });
    },
    [clearIvrAndAutoHangUpTimers, playAtelierGoodbyeAndHangUp, playIvrKind]
  );

  // When browser regains online connectivity mid-call, let Santa smoothly ask to change spot if needed
  useEffect(() => {
    const onOnline = () => {
      if (
        phaseRef.current === "santa_live" &&
        wsRef.current?.readyState === WebSocket.OPEN
      ) {
        wsRef.current.send(JSON.stringify({ type: "networkHint" }));
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  const connectToSantaLive = useCallback(async () => {
    const sessionId = callSessionIdRef.current;
    const player = playerRef.current;
    if (!player) return;

    ivrRequestIdRef.current += 1;
    needsSantaReconnectRef.current = false;
    clearIvrAndAutoHangUpTimers();
    closeIvrStreamSocket();
    player.stopIvr();
    player.clearPcmQueue();
    cancelTimers();
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.abort?.();
      } catch {
        // ignore
      }
      speechRecognitionRef.current = null;
    }
    santaHasRespondedThisTurnRef.current = false;
    lastChildUtteranceRef.current = "";
    void acquireWakeLock();

    setIsLoadingIvr(false);
    setPhase("connecting_santa");
    setElfChoice(null);
    setErrorMessage(null);

    try {
      await player.ensureResumed();
      playMagicTransferChime(player.ctx);
    } catch {
      // ignore chime errors
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      if (callSessionIdRef.current !== sessionId) return;
      setErrorMessage(
        "Autorisez le microphone pour parler en direct avec le Père Noël."
      );
      setPhase("ivr_welcome");
      return;
    }

    if (callSessionIdRef.current !== sessionId) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    micStreamRef.current = stream;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    let inputCtx: AudioContext;
    try {
      inputCtx = new AudioCtx({ sampleRate: 16000 });
    } catch {
      inputCtx = new AudioCtx();
    }
    if (inputCtx.state === "suspended") {
      await inputCtx.resume();
    }
    inputCtxRef.current = inputCtx;

    const source = inputCtx.createMediaStreamSource(stream);
    // 2048 samples (~128ms at 16kHz) reduces WebSocket packet rate by 50% on weak mobile networks
    const processor = inputCtx.createScriptProcessor(2048, 1, 1);
    processorRef.current = processor;

    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);

    speechStateRef.current = {
      speaking: false,
      startedAt: 0,
      lastSoundAt: 0,
      peakRms: 0,
      noiseFloor: 0.005,
      handledSilenceForTurn: true,
      streamActiveUntil: 0,
      preRoll: [],
    };

    const startOfflineSantaSession = () => {
      if (callSessionIdRef.current !== sessionId) return;
      setPhase("santa_live");
      setIsKeypadOpen(false);

      let step = 0;
      let waitingForChild = false;
      let askedLouderForStep = false;
      let askedStillThereForStep = false;
      let isPlayingClip = false;
      let recognizedTurnText = "";

      const clearOfflineTimers = () => {
        if (offlineSilenceTimerRef.current !== null) {
          clearTimeout(offlineSilenceTimerRef.current);
          offlineSilenceTimerRef.current = null;
        }
        if (offlineAdvanceTimerRef.current !== null) {
          clearTimeout(offlineAdvanceTimerRef.current);
          offlineAdvanceTimerRef.current = null;
        }
      };

      const stopRecognition = () => {
        if (speechRecognitionRef.current) {
          try {
            speechRecognitionRef.current.stop?.();
          } catch {
            // ignore
          }
          speechRecognitionRef.current = null;
        }
      };

      // Optional browser SpeechRecognition on non-iOS browsers for story Yes/No detection & transcript display
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
      type SpeechRecInstance = {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult:
          | ((e: {
              resultIndex: number;
              results: ArrayLike<{
                isFinal: boolean;
                0: { transcript: string };
              }>;
            }) => void)
          | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecInstance;
        webkitSpeechRecognition?: new () => SpeechRecInstance;
      };
      const SpeechRecCtor = !isIos
        ? win.SpeechRecognition || win.webkitSpeechRecognition
        : undefined;

      if (SpeechRecCtor && navigator.onLine) {
        try {
          const rec = new SpeechRecCtor();
          rec.lang = "fr-FR";
          rec.continuous = true;
          rec.interimResults = false;
          rec.onresult = (e) => {
            if (!waitingForChild || callSessionIdRef.current !== sessionId) {
              return;
            }
            for (let i = e.resultIndex; i < e.results.length; i++) {
              const res = e.results[i];
              if (res?.isFinal && res[0]?.transcript) {
                recognizedTurnText =
                  `${recognizedTurnText} ${res[0].transcript}`.trim();
              }
            }
          };
          rec.onerror = () => {
            // Speech recognition unavailable or offline; pure VAD handles the call
          };
          rec.onend = () => {
            if (
              speechRecognitionRef.current === rec &&
              callSessionIdRef.current === sessionId &&
              phaseRef.current === "santa_live" &&
              step < 5
            ) {
              try {
                rec.start();
              } catch {
                // ignore restart failures
              }
            }
          };
          rec.start();
          speechRecognitionRef.current = rec;
        } catch {
          // ignore SpeechRecognition init failure
        }
      }

      const scheduleSilenceWatchdog = () => {
        clearOfflineTimers();
        offlineSilenceTimerRef.current = window.setTimeout(() => {
          if (
            callSessionIdRef.current !== sessionId ||
            phaseRef.current !== "santa_live" ||
            !waitingForChild ||
            isPlayingClip
          ) {
            return;
          }
          if (!askedStillThereForStep) {
            askedStillThereForStep = true;
            void playSantaClip(OFFLINE_SANTA_CLIPS.stillThere);
          } else {
            void advanceOfflineStep("");
          }
        }, 9500);
      };

      const playSantaClip = async (
        clip: { url: string; transcript: string },
        opts?: { hangUpAfter?: boolean }
      ) => {
        if (callSessionIdRef.current !== sessionId) return;
        waitingForChild = false;
        isPlayingClip = true;
        clearOfflineTimers();
        appendTranscript("santa", "Père Noël", clip.transcript);
        try {
          await player.playAudioUrl(clip.url, {
            santaTone: true,
            onEnded: () => {
              if (callSessionIdRef.current !== sessionId) return;
              isPlayingClip = false;
              if (opts?.hangUpAfter) {
                stopRecognition();
                ivrIdleTimerRef.current = window.setTimeout(() => {
                  if (callSessionIdRef.current === sessionId) {
                    hangUp();
                  }
                }, 450);
              } else {
                waitingForChild = true;
                recognizedTurnText = "";
                speechStateRef.current.speaking = false;
                speechStateRef.current.handledSilenceForTurn = true;
                scheduleSilenceWatchdog();
              }
            },
          });
        } catch {
          isPlayingClip = false;
          if (opts?.hangUpAfter && callSessionIdRef.current === sessionId) {
            stopRecognition();
            hangUp();
          }
        }
      };

      const advanceOfflineStep = async (spokenText: string) => {
        if (callSessionIdRef.current !== sessionId) return;
        clearOfflineTimers();
        waitingForChild = false;

        const cleanSpoken = spokenText.trim();
        if (cleanSpoken) {
          appendTranscript("child", "Vous", cleanSpoken);
        }

        if (step === 0) {
          step = 1;
          askedLouderForStep = false;
          askedStillThereForStep = false;
          const clip =
            OFFLINE_SANTA_CLIPS.afterName[Math.floor(Math.random() * 2)];
          await playSantaClip(clip);
        } else if (step === 1) {
          step = 2;
          askedLouderForStep = false;
          askedStillThereForStep = false;
          await playSantaClip(OFFLINE_SANTA_CLIPS.afterAge);
        } else if (step === 2) {
          step = 3;
          askedLouderForStep = false;
          askedStillThereForStep = false;
          const clip =
            OFFLINE_SANTA_CLIPS.afterSage[Math.floor(Math.random() * 2)];
          await playSantaClip(clip);
        } else if (step === 3) {
          step = 4;
          askedLouderForStep = false;
          askedStillThereForStep = false;
          await playSantaClip(OFFLINE_SANTA_CLIPS.afterGift);
        } else if (step === 4) {
          step = 5;
          stopRecognition();
          if (hasStoryNoIntent(cleanSpoken)) {
            await playSantaClip(OFFLINE_SANTA_CLIPS.noStoryBye, {
              hangUpAfter: true,
            });
          } else {
            const story =
              OFFLINE_SANTA_CLIPS.stories[Math.floor(Math.random() * 2)];
            await playSantaClip(story, { hangUpAfter: true });
          }
        }
      };

      processor.onaudioprocess = (event) => {
        if (callSessionIdRef.current !== sessionId) return;
        const inputData = event.inputBuffer.getChannelData(0);
        const st = speechStateRef.current;

        if (mutedRef.current) {
          setMicLevel(0);
          return;
        }

        let sum = 0;
        for (let i = 0; i < inputData.length; i++) {
          sum += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sum / inputData.length);
        setMicLevel(Math.min(1, rms * 4.5));

        if (!waitingForChild || isPlayingClip || step >= 5) {
          if (!isPlayingClip) {
            st.noiseFloor = Math.min(
              0.015,
              Math.max(0.0035, st.noiseFloor * 0.96 + rms * 0.04)
            );
          }
          return;
        }

        const now = Date.now();
        const speechThreshold = Math.max(0.008, st.noiseFloor * 2.0);
        const isSpeechFrame = rms > speechThreshold;

        if (!isSpeechFrame) {
          st.noiseFloor = Math.min(
            0.015,
            Math.max(0.0035, st.noiseFloor * 0.96 + rms * 0.04)
          );
        } else {
          st.lastSoundAt = now;
          clearOfflineTimers();
          if (!st.speaking) {
            st.speaking = true;
            st.startedAt = now;
            st.peakRms = rms;
            st.handledSilenceForTurn = false;
          } else if (rms > st.peakRms) {
            st.peakRms = rms;
          }
        }

        if (
          !isSpeechFrame &&
          st.speaking &&
          !st.handledSilenceForTurn &&
          now - st.lastSoundAt > 560
        ) {
          const speechDuration = st.lastSoundAt - st.startedAt;
          st.speaking = false;
          st.handledSilenceForTurn = true;

          if (speechDuration > 250) {
            if (st.peakRms < 0.014 && !askedLouderForStep) {
              askedLouderForStep = true;
              void playSantaClip(OFFLINE_SANTA_CLIPS.louder);
            } else {
              waitingForChild = false;
              // Brief pause so SpeechRecognition can flush its final words before advancing
              offlineAdvanceTimerRef.current = window.setTimeout(() => {
                void advanceOfflineStep(recognizedTurnText);
              }, 240);
            }
          } else {
            scheduleSilenceWatchdog();
          }
        }
      };

      void playSantaClip(OFFLINE_SANTA_CLIPS.greeting);
    };

    const hasLiveBackend = await probeBackendAvailability();
    if (callSessionIdRef.current !== sessionId) return;
    if (!hasLiveBackend) {
      startOfflineSantaSession();
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = new URL("./ws/santa-live", window.location.href);
    wsUrl.protocol = protocol;
    const ws = new WebSocket(wsUrl.toString());
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    let santaCallEnding = false;

    ws.onopen = () => {
      if (callSessionIdRef.current !== sessionId) {
        ws.close();
        return;
      }
      setPhase("santa_live");
      setIsKeypadOpen(false);
    };

    processor.onaudioprocess = (event) => {
      if (callSessionIdRef.current !== sessionId) return;
      const inputData = event.inputBuffer.getChannelData(0);
      const st = speechStateRef.current;

      if (mutedRef.current) {
        setMicLevel(0);
        if (st.speaking) {
          st.speaking = false;
          st.handledSilenceForTurn = true;
          st.streamActiveUntil = 0;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "speechEnded" }));
          }
        }
        st.preRoll = [];
        return;
      }

      let sum = 0;
      for (let i = 0; i < inputData.length; i++) {
        sum += inputData[i] * inputData[i];
      }
      const rms = Math.sqrt(sum / inputData.length);
      setMicLevel(Math.min(1, rms * 4.5));

      const now = Date.now();
      const isSantaTalking = Boolean(playerRef.current?.isPlayingPcmOrIvr());
      const speechThreshold = isSantaTalking
        ? Math.max(0.028, st.noiseFloor * 3.0)
        : Math.max(0.0075, st.noiseFloor * 1.9);
      const isSpeechFrame = rms > speechThreshold;

      // Adapt ambient noise floor gently only during quiet non-speech intervals
      if (!isSpeechFrame && !isSantaTalking) {
        st.noiseFloor = Math.min(
          0.015,
          Math.max(0.0035, st.noiseFloor * 0.96 + rms * 0.04)
        );
      }

      const pcmBuffer = encodeFloat32ToPcm16Buffer(
        inputData,
        inputCtx.sampleRate
      );

      if (isSpeechFrame) {
        st.lastSoundAt = now;
        st.streamActiveUntil = now + 900;
        if (!st.speaking) {
          st.speaking = true;
          st.startedAt = now;
          st.peakRms = rms;
          st.handledSilenceForTurn = false;
          santaHasRespondedThisTurnRef.current = false;
          cancelTimers();

          // Flush pre-roll chunks so initial syllables are never clipped
          if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 128 * 1024) {
            for (const pre of st.preRoll) {
              ws.send(pre);
            }
          }
          st.preRoll = [];
        } else if (rms > st.peakRms) {
          st.peakRms = rms;
        }
      }

      const shouldStreamAudio = isSpeechFrame || now < st.streamActiveUntil;
      if (ws.readyState === WebSocket.OPEN) {
        if (shouldStreamAudio) {
          const maxQueue = isSpeechFrame ? 256 * 1024 : 96 * 1024;
          if (ws.bufferedAmount < maxQueue) {
            ws.send(pcmBuffer);
          }
        } else {
          // Maintain a 3-frame (~384ms) rolling pre-roll buffer without uploading idle silence
          st.preRoll.push(pcmBuffer);
          if (st.preRoll.length > 3) {
            st.preRoll.shift();
          }
        }
      }

      if (
        !isSantaTalking &&
        phaseRef.current === "santa_live" &&
        !isSpeechFrame &&
        st.speaking &&
        !st.handledSilenceForTurn &&
        now - st.lastSoundAt > 480
      ) {
        const speechDuration = st.lastSoundAt - st.startedAt;
        st.speaking = false;
        st.handledSilenceForTurn = true;

        if (speechDuration > 240 && !santaHasRespondedThisTurnRef.current) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "speechEnded" }));
          }

          const wasVeryQuiet = st.peakRms < 0.022;
          cancelTimers();

          // If child whispered and Live didn't trigger after 2.1s, ask Santa via Live to ask them to speak louder
          if (wasVeryQuiet) {
            waitingForResponseTimerRef.current = window.setTimeout(() => {
              if (
                callSessionIdRef.current !== sessionId ||
                santaHasRespondedThisTurnRef.current ||
                playerRef.current?.isPlayingPcmOrIvr()
              ) {
                return;
              }
              const t = Date.now();
              if (
                t - lastLouderPromptAtRef.current > 12000 &&
                ws.readyState === WebSocket.OPEN
              ) {
                lastLouderPromptAtRef.current = t;
                ws.send(JSON.stringify({ type: "softVoiceHint" }));
              }
            }, 2100);
          }

          // If network stalled for > 4.2s with zero response, ask child to move for better reception
          networkStallTimerRef.current = window.setTimeout(() => {
            if (
              callSessionIdRef.current !== sessionId ||
              santaHasRespondedThisTurnRef.current ||
              playerRef.current?.isPlayingPcmOrIvr()
            ) {
              return;
            }
            const t = Date.now();
            if (
              t - lastNetworkPromptAtRef.current > 14000 &&
              ws.readyState === WebSocket.OPEN
            ) {
              lastNetworkPromptAtRef.current = t;
              ws.send(JSON.stringify({ type: "networkHint" }));
            }
          }, 4200);
        }
      }
    };

    ws.onmessage = (event) => {
      if (callSessionIdRef.current !== sessionId) return;
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          data?: string;
          text?: string;
          message?: string;
        };

        if (msg.type === "audio" && msg.data) {
          santaHasRespondedThisTurnRef.current = true;
          cancelTimers();
          void player.ensureResumed().then(() => {
            player.enqueuePcm24k(msg.data!, true);
          });
        } else if (msg.type === "interrupted") {
          player.clearPcmQueue();
          currentSantaTranscriptIdRef.current = null;
        } else if (msg.type === "inputTranscript" && msg.text) {
          currentSantaTranscriptIdRef.current = null;
          currentChildTextRef.current += msg.text;
          currentChildTranscriptIdRef.current = appendTranscript(
            "child",
            "Vous",
            msg.text,
            currentChildTranscriptIdRef.current
          );
        } else if (msg.type === "outputTranscript" && msg.text) {
          santaHasRespondedThisTurnRef.current = true;
          cancelTimers();
          currentChildTranscriptIdRef.current = null;
          const cleanText = msg.text
            .replace(/\([^)]*\)\s*/g, "")
            .replace(/Gué-?mass?e?/gi, "Guemas");
          if (cleanText) {
            currentSantaTranscriptIdRef.current = appendTranscript(
              "santa",
              "Père Noël",
              cleanText,
              currentSantaTranscriptIdRef.current
            );
          }
        } else if (msg.type === "turnComplete") {
          const normalized = currentChildTextRef.current.trim().toLowerCase();
          if (normalized) {
            if (
              normalized === lastChildUtteranceRef.current &&
              ws.readyState === WebSocket.OPEN
            ) {
              ws.send(
                JSON.stringify({
                  type: "text",
                  text: "[Note interne : l'enfant vient de répéter la même chose. Confirme brièvement que c'est bien noté et change de sujet vers un autre détail de Noël sans te répéter.]",
                })
              );
            }
            lastChildUtteranceRef.current = normalized;
          }
          currentChildTextRef.current = "";
          currentSantaTranscriptIdRef.current = null;
          currentChildTranscriptIdRef.current = null;
        } else if (msg.type === "callEnding") {
          santaCallEnding = true;
          cancelTimers();
          clearIvrAndAutoHangUpTimers();
          autoHangUpPollRef.current = window.setInterval(() => {
            if (callSessionIdRef.current !== sessionId) {
              clearIvrAndAutoHangUpTimers();
              return;
            }
            if (!playerRef.current?.isPlayingPcmOrIvr()) {
              clearIvrAndAutoHangUpTimers();
              ivrIdleTimerRef.current = window.setTimeout(() => {
                if (callSessionIdRef.current === sessionId) {
                  hangUp();
                }
              }, 450);
            }
          }, 150);
        } else if (msg.type === "error") {
          if (!santaHasRespondedThisTurnRef.current) {
            ws.onopen = null;
            ws.onmessage = null;
            ws.onerror = null;
            ws.onclose = null;
            try {
              ws.close();
            } catch {
              // ignore
            }
            if (wsRef.current === ws) wsRef.current = null;
            backendModeRef.current = "static";
            startOfflineSantaSession();
            return;
          }
          setErrorMessage(
            msg.message ?? "Erreur de connexion avec le Père Noël."
          );
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      if (callSessionIdRef.current !== sessionId) return;
      if (phaseRef.current === "connecting_santa") return;
      setErrorMessage(
        "La ligne avec le Pôle Nord grésille. Vérifiez votre connexion ou changez d'endroit."
      );
    };

    ws.onclose = () => {
      if (callSessionIdRef.current !== sessionId) return;
      if (phaseRef.current === "connecting_santa") {
        if (wsRef.current === ws) wsRef.current = null;
        backendModeRef.current = "static";
        startOfflineSantaSession();
      } else if (phaseRef.current === "santa_live" && !santaCallEnding) {
        if (document.visibilityState !== "visible") {
          needsSantaReconnectRef.current = true;
        } else if (!hasAutoReconnectedRef.current) {
          hasAutoReconnectedRef.current = true;
          void connectToSantaLive();
        } else {
          setErrorMessage(
            "La ligne avec le Père Noël a été coupée. Appuyez sur * pour rappeler."
          );
        }
      }
    };
  }, [
    acquireWakeLock,
    appendTranscript,
    cancelTimers,
    clearIvrAndAutoHangUpTimers,
    closeIvrStreamSocket,
    hangUp,
    probeBackendAvailability,
  ]);

  // Keep Screen Wake Lock active and resume suspended AudioContexts when returning from screen sleep / app switch
  useEffect(() => {
    const handleWakeOrFocus = () => {
      if (document.visibilityState !== "visible") return;
      if (phaseRef.current === "idle" || phaseRef.current === "ended") return;

      void acquireWakeLock();
      void playerRef.current?.ensureResumed().catch(() => {});
      if (inputCtxRef.current?.state === "suspended") {
        void inputCtxRef.current.resume().catch(() => {});
      }

      if (
        needsSantaReconnectRef.current &&
        phaseRef.current === "santa_live"
      ) {
        needsSantaReconnectRef.current = false;
        if (!hasAutoReconnectedRef.current) {
          hasAutoReconnectedRef.current = true;
          void connectToSantaLive();
        } else {
          setErrorMessage(
            "La ligne a été mise en pause par l'écran de veille. Appuyez sur * pour reprendre."
          );
        }
      }
    };

    document.addEventListener("visibilitychange", handleWakeOrFocus);
    window.addEventListener("focus", handleWakeOrFocus);
    window.addEventListener("pageshow", handleWakeOrFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleWakeOrFocus);
      window.removeEventListener("focus", handleWakeOrFocus);
      window.removeEventListener("pageshow", handleWakeOrFocus);
    };
  }, [acquireWakeLock, connectToSantaLive]);

  const startCall = useCallback(async () => {
    if (phaseRef.current !== "idle" && phaseRef.current !== "ended") return;
    if (endedTimeoutRef.current !== null) {
      clearTimeout(endedTimeoutRef.current);
      endedTimeoutRef.current = null;
    }

    cleanupMediaAndSocket();
    hasAutoReconnectedRef.current = false;
    callSessionIdRef.current += 1;
    const sessionId = callSessionIdRef.current;

    if (!dialedNumber) {
      setDialedNumber(DEFAULT_NUMBER);
    }
    setErrorMessage(null);
    setTranscripts([]);
    setCallSeconds(0);
    setElfChoice(null);
    setIsMuted(false);
    setIsKeypadOpen(true);
    setPhase("ringing");
    phaseRef.current = "ringing";

    const player = new PhoneOutputPlayer(speakerRef.current);
    playerRef.current = player;
    void player.ensureResumed();
    void acquireWakeLock();
    void probeBackendAvailability();

    void (async () => {
      try {
        const orientation = screen.orientation as
          | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
          | undefined;
        await orientation?.lock?.("portrait");
      } catch {
        // Orientation lock only succeeds in fullscreen / installed PWA mode
      }
    })();

    stopRingRef.current = startRingtoneLoop(
      player.ctx,
      () => speakerRef.current
    );

    const ringStartedAt = Date.now();
    let answered = false;

    const transitionToAtelier = () => {
      if (callSessionIdRef.current !== sessionId || answered) return;
      answered = true;
      if (ringTimeoutRef.current !== null) {
        clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      if (stopRingRef.current) {
        stopRingRef.current();
        stopRingRef.current = null;
      }
      setPhase("ivr_welcome");
    };

    // Keep ringing up to 5.5s on cold server boot so audio stays unlocked, then show loading status if still fetching
    ringTimeoutRef.current = window.setTimeout(() => {
      if (callSessionIdRef.current !== sessionId || answered) return;
      transitionToAtelier();
      setIsLoadingIvr(true);
    }, 5500);

    void playIvrKind("welcome", {
      speaker: "atelier",
      label: "Atelier du Père Noël",
      onBeforeAudio: async () => {
        const remaining = Math.max(0, 2800 - (Date.now() - ringStartedAt));
        if (remaining > 0) {
          await new Promise((r) => setTimeout(r, remaining));
        }
        if (callSessionIdRef.current !== sessionId) {
          throw new Error("cancelled");
        }
        transitionToAtelier();
        setIsLoadingIvr(false);
      },
      onEnded: () => {
        if (
          callSessionIdRef.current !== sessionId ||
          phaseRef.current !== "ivr_welcome"
        ) {
          return;
        }
        clearIvrAndAutoHangUpTimers();
        ivrIdleTimerRef.current = window.setTimeout(() => {
          void playNotUnderstood();
        }, 4500);
      },
      onError: (message) => {
        if (callSessionIdRef.current !== sessionId) return;
        if (message !== "cancelled") {
          transitionToAtelier();
          setIsLoadingIvr(false);
          setErrorMessage(message);
        }
      },
    });
  }, [
    acquireWakeLock,
    cleanupMediaAndSocket,
    clearIvrAndAutoHangUpTimers,
    dialedNumber,
    playIvrKind,
    playNotUnderstood,
    probeBackendAvailability,
  ]);

  const pressDigit = useCallback(
    (digit: string) => {
      const player = playerRef.current;
      playDtmfTone(digit, player?.ctx ?? null);

      const currentPhase = phaseRef.current;
      if (currentPhase === "idle" || currentPhase === "ended") {
        setDialedNumber((prev) =>
          prev.length >= 16 ? prev : `${prev}${digit}`
        );
        return;
      }

      if (currentPhase === "ivr_welcome") {
        clearIvrAndAutoHangUpTimers();
        if (digit === "*") {
          void connectToSantaLive();
        } else if (digit === "1" || digit === "2" || digit === "3") {
          void playElfChoice(digit);
        } else {
          void playNotUnderstood();
        }
        return;
      }

      if (currentPhase === "ivr_elf") {
        clearIvrAndAutoHangUpTimers();
        if (digit === "*") {
          void connectToSantaLive();
        } else if (digit === "1" || digit === "2" || digit === "3") {
          void playElfChoice(digit);
        }
      }
    },
    [
      clearIvrAndAutoHangUpTimers,
      connectToSantaLive,
      playElfChoice,
      playNotUnderstood,
    ]
  );

  const backspaceDigit = useCallback(() => {
    setDialedNumber((prev) => prev.slice(0, -1));
  }, []);

  const checklist: SantaChecklist = (() => {
    const allChildText = transcripts
      .filter((t) => t.speaker === "child")
      .map((t) => t.text.toLowerCase())
      .join(" ");
    const allSantaText = transcripts
      .filter((t) => t.speaker === "santa")
      .map((t) => t.text.toLowerCase())
      .join(" ");

    return {
      nameMentioned:
        /je m'appelle|mon nom|moi c'est|c'est /.test(allChildText) ||
        (/enchanté|content de te parler|quel âge as-tu/.test(allSantaText) &&
          (allChildText.length > 4 || /quel âge as-tu/.test(allSantaText))),
      ageMentioned:
        /\b\d{1,2}\s*ans\b|\bun an\b/.test(allChildText) ||
        /bien sage cette année/.test(allSantaText),
      goodBehaviorMentioned:
        (/\bsage\b|\boui\b|\bgentil|\bgentille|\bécole|\bbien\b/.test(
          allChildText
        ) &&
          /sage/.test(allSantaText)) ||
        /quel beau cadeau|quel cadeau souhaites-tu/.test(allSantaText),
      wishesMentioned:
        /cadeau|voudrais|aimerai|liste|noël|vélo|poupée|lego|jeu|train|livre|jouet|peluche/.test(
          allChildText
        ) || /histoire de noël|hotte magique/.test(allSantaText),
    };
  })();

  return {
    dialedNumber,
    phase,
    elfChoice,
    isSpeakerOn,
    setIsSpeakerOn,
    isMuted,
    setIsMuted,
    isKeypadOpen,
    setIsKeypadOpen,
    callSeconds,
    errorMessage,
    setErrorMessage,
    isLoadingIvr,
    voiceLevel,
    micLevel,
    transcripts,
    checklist,
    startCall,
    hangUp,
    pressDigit,
    backspaceDigit,
    connectToSantaLive,
    playElfChoice,
  };
}
