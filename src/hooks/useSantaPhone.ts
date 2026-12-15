import { useCallback, useEffect, useRef, useState } from "react";
import {
  PhoneOutputPlayer,
  encodeFloat32ToPcm16Base64,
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

interface SantaFillerEntry {
  audioBase64: string;
  transcript: string;
}

const DEFAULT_NUMBER = "25 12 2026";
const ALL_BUSY_KEYS = [
  "santa_busy_1",
  "santa_busy_2",
  "santa_busy_3",
  "santa_busy_4",
  "santa_busy_5",
  "santa_busy_6",
  "santa_busy_7",
  "santa_busy_8",
];
const ALL_LOUDER_KEYS = [
  "santa_louder_1",
  "santa_louder_2",
  "santa_louder_3",
];
const ALL_NETWORK_KEYS = [
  "santa_network_1",
  "santa_network_2",
  "santa_network_3",
];

function shuffleKeys(keys: string[], lastPlayed?: string | null): string[] {
  const arr = [...keys];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (lastPlayed && arr.length > 1 && arr[0] === lastPlayed) {
    [arr[0], arr[arr.length - 1]] = [arr[arr.length - 1], arr[0]];
  }
  return arr;
}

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
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const callSessionIdRef = useRef<number>(0);
  const ivrCacheRef = useRef<
    Map<string, { audioBase64: string; transcript: string }>
  >(new Map());
  const santaFillersRef = useRef<Record<string, SantaFillerEntry>>({});
  const fillersLoadingRef = useRef<{ batch1: boolean; batch2: boolean }>({
    batch1: false,
    batch2: false,
  });

  // Non-repeating shuffled decks for interruptions, louder requests, and network issues
  const busyDeckRef = useRef<string[]>([]);
  const louderDeckRef = useRef<string[]>([]);
  const networkDeckRef = useRef<string[]>([]);
  const lastBusyKeyRef = useRef<string | null>(null);
  const lastLouderKeyRef = useRef<string | null>(null);
  const lastNetworkKeyRef = useRef<string | null>(null);

  const currentChildTranscriptIdRef = useRef<string | null>(null);
  const currentSantaTranscriptIdRef = useRef<string | null>(null);
  const lastChildUtteranceRef = useRef<string>("");

  // Latency masking & quiet-voice / network detection refs
  const isFillerPlayingRef = useRef<boolean>(false);
  const pendingSantaChunksRef = useRef<string[]>([]);
  const waitingForResponseTimerRef = useRef<number | null>(null);
  const networkStallTimerRef = useRef<number | null>(null);
  const speechStateRef = useRef<{
    speaking: boolean;
    startedAt: number;
    lastSoundAt: number;
    peakRms: number;
    handledSilenceForTurn: boolean;
  }>({
    speaking: false,
    startedAt: 0,
    lastSoundAt: 0,
    peakRms: 0,
    handledSilenceForTurn: true,
  });
  const lastFillerAtRef = useRef<number>(0);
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

  const preloadSantaFillers = useCallback(async () => {
    if (!fillersLoadingRef.current.batch1) {
      fillersLoadingRef.current.batch1 = true;
      try {
        const res = await fetch("./api/santa-fillers?batch=1");
        if (res.ok) {
          const data = (await res.json()) as {
            fillers?: Record<string, SantaFillerEntry>;
          };
          if (data.fillers) {
            santaFillersRef.current = {
              ...santaFillersRef.current,
              ...data.fillers,
            };
          }
        }
      } catch {
        fillersLoadingRef.current.batch1 = false;
      }
    }

    if (!fillersLoadingRef.current.batch2) {
      fillersLoadingRef.current.batch2 = true;
      try {
        const res = await fetch("./api/santa-fillers?batch=2");
        if (res.ok) {
          const data = (await res.json()) as {
            fillers?: Record<string, SantaFillerEntry>;
          };
          if (data.fillers) {
            santaFillersRef.current = {
              ...santaFillersRef.current,
              ...data.fillers,
            };
          }
        }
      } catch {
        fillersLoadingRef.current.batch2 = false;
      }
    }
  }, []);

  const fetchIvrAudio = useCallback(
    async (kind: "welcome" | "elf_1" | "elf_2" | "elf_3") => {
      const cached = ivrCacheRef.current.get(kind);
      if (cached) return cached;

      const res = await fetch("./api/ivr-audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      });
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
    },
    []
  );

  const cancelTimers = useCallback(() => {
    if (waitingForResponseTimerRef.current !== null) {
      clearTimeout(waitingForResponseTimerRef.current);
      waitingForResponseTimerRef.current = null;
    }
    if (networkStallTimerRef.current !== null) {
      clearTimeout(networkStallTimerRef.current);
      networkStallTimerRef.current = null;
    }
  }, []);

  const cleanupMediaAndSocket = useCallback(() => {
    cancelTimers();
    isFillerPlayingRef.current = false;
    pendingSantaChunksRef.current = [];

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
    if (playerRef.current) {
      playerRef.current.close();
      playerRef.current = null;
    }
    currentChildTranscriptIdRef.current = null;
    currentSantaTranscriptIdRef.current = null;
  }, [cancelTimers]);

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

  const playElfChoice = useCallback(
    async (choice: ElfChoice) => {
      const sessionId = callSessionIdRef.current;
      const player = playerRef.current;
      if (!player) return;

      player.stopIvr();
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

      try {
        const entry = await fetchIvrAudio(kind);
        if (callSessionIdRef.current !== sessionId) return;
        setIsLoadingIvr(false);

        if (entry.transcript) {
          appendTranscript("lutin", labelMap[choice], entry.transcript);
        }

        await player.playWavBase64(entry.audioBase64, {
          withSongBackdrop: choice === "3",
        });
      } catch (err: unknown) {
        if (callSessionIdRef.current !== sessionId) return;
        setIsLoadingIvr(false);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Erreur audio avec l'Atelier des Lutins."
        );
      }
    },
    [appendTranscript, fetchIvrAudio]
  );

  const drawNextClipKey = useCallback(
    (
      pool: string[],
      deckRef: React.MutableRefObject<string[]>,
      lastKeyRef: React.MutableRefObject<string | null>
    ): string | null => {
      const fillers = santaFillersRef.current;
      const available = pool.filter((k) => Boolean(fillers[k]?.audioBase64));
      if (available.length === 0) return null;

      deckRef.current = deckRef.current.filter((k) => available.includes(k));
      if (deckRef.current.length === 0) {
        deckRef.current = shuffleKeys(available, lastKeyRef.current);
      }
      const nextKey = deckRef.current.shift()!;
      lastKeyRef.current = nextKey;
      return nextKey;
    },
    []
  );

  const triggerSantaFiller = useCallback(
    (kind: "busy" | "louder" | "network") => {
      const player = playerRef.current;
      if (!player || phaseRef.current !== "santa_live") return;
      if (isFillerPlayingRef.current || player.isPlayingPcmOrIvr()) return;

      let key: string | null = null;
      if (kind === "busy") {
        key = drawNextClipKey(ALL_BUSY_KEYS, busyDeckRef, lastBusyKeyRef);
      } else if (kind === "louder") {
        key = drawNextClipKey(ALL_LOUDER_KEYS, louderDeckRef, lastLouderKeyRef);
      } else {
        key = drawNextClipKey(ALL_NETWORK_KEYS, networkDeckRef, lastNetworkKeyRef);
      }

      if (!key) return;
      const entry = santaFillersRef.current[key];
      if (!entry?.audioBase64) return;

      isFillerPlayingRef.current = true;
      appendTranscript("santa", "Père Noël", entry.transcript);

      void player
        .playWavBase64(entry.audioBase64, {
          santaTone: true,
          onEnded: () => {
            isFillerPlayingRef.current = false;
            const queued = pendingSantaChunksRef.current;
            pendingSantaChunksRef.current = [];
            if (queued.length > 0 && playerRef.current) {
              for (const chunk of queued) {
                playerRef.current.enqueuePcm24k(chunk, true);
              }
            }
          },
        })
        .catch(() => {
          isFillerPlayingRef.current = false;
          const queued = pendingSantaChunksRef.current;
          pendingSantaChunksRef.current = [];
          for (const chunk of queued) {
            playerRef.current?.enqueuePcm24k(chunk, true);
          }
        });
    },
    [appendTranscript, drawNextClipKey]
  );

  // Trigger network relocation message if browser connection drops mid-call
  useEffect(() => {
    const onOffline = () => {
      if (phaseRef.current === "santa_live") {
        triggerSantaFiller("network");
      }
    };
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, [triggerSantaFiller]);

  const connectToSantaLive = useCallback(async () => {
    const sessionId = callSessionIdRef.current;
    const player = playerRef.current;
    if (!player) return;

    player.stopIvr();
    player.clearPcmQueue();
    cancelTimers();
    isFillerPlayingRef.current = false;
    pendingSantaChunksRef.current = [];
    santaHasRespondedThisTurnRef.current = false;
    lastChildUtteranceRef.current = "";

    setIsLoadingIvr(false);
    setPhase("connecting_santa");
    setElfChoice(null);
    setErrorMessage(null);

    void preloadSantaFillers();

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
    const inputCtx = new AudioCtx({ sampleRate: 16000 });
    if (inputCtx.state === "suspended") {
      await inputCtx.resume();
    }
    inputCtxRef.current = inputCtx;

    const source = inputCtx.createMediaStreamSource(stream);
    const processor = inputCtx.createScriptProcessor(1024, 1, 1);
    processorRef.current = processor;

    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = new URL("./ws/santa-live", window.location.href);
    wsUrl.protocol = protocol;
    const ws = new WebSocket(wsUrl.toString());
    wsRef.current = ws;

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

      if (ws.readyState === WebSocket.OPEN) {
        const base64 = encodeFloat32ToPcm16Base64(inputData, inputCtx.sampleRate);
        ws.send(JSON.stringify({ type: "audio", data: base64 }));
      }

      const now = Date.now();
      const st = speechStateRef.current;
      const isSantaTalking =
        isFillerPlayingRef.current ||
        Boolean(playerRef.current?.isPlayingPcmOrIvr());

      if (!isSantaTalking && phaseRef.current === "santa_live") {
        if (rms > 0.009) {
          if (!st.speaking) {
            st.speaking = true;
            st.startedAt = now;
            st.peakRms = rms;
            st.handledSilenceForTurn = false;
            santaHasRespondedThisTurnRef.current = false;
            cancelTimers();
          } else if (rms > st.peakRms) {
            st.peakRms = rms;
          }
          st.lastSoundAt = now;
        } else if (
          st.speaking &&
          !st.handledSilenceForTurn &&
          now - st.lastSoundAt > 360
        ) {
          const speechDuration = st.lastSoundAt - st.startedAt;
          st.speaking = false;
          st.handledSilenceForTurn = true;

          if (speechDuration > 320 && !santaHasRespondedThisTurnRef.current) {
            const wasVeryQuiet = st.peakRms < 0.023;
            cancelTimers();

            // 1. If Gemini Live takes > 900ms, smoothly trigger non-repeating elf aside or speak-louder prompt
            waitingForResponseTimerRef.current = window.setTimeout(() => {
              if (
                callSessionIdRef.current !== sessionId ||
                santaHasRespondedThisTurnRef.current ||
                isFillerPlayingRef.current ||
                playerRef.current?.isPlayingPcmOrIvr()
              ) {
                return;
              }

              const t = Date.now();
              if (!navigator.onLine || ws.readyState !== WebSocket.OPEN) {
                if (t - lastNetworkPromptAtRef.current > 8000) {
                  lastNetworkPromptAtRef.current = t;
                  triggerSantaFiller("network");
                }
                return;
              }

              if (wasVeryQuiet && t - lastLouderPromptAtRef.current > 12000) {
                lastLouderPromptAtRef.current = t;
                triggerSantaFiller("louder");
              } else if (!wasVeryQuiet && t - lastFillerAtRef.current > 4500) {
                lastFillerAtRef.current = t;
                triggerSantaFiller("busy");
              }
            }, 900);

            // 2. If network is severely stalled (> 4.5s with zero server response), ask child to change spot for better reception
            networkStallTimerRef.current = window.setTimeout(() => {
              if (
                callSessionIdRef.current !== sessionId ||
                santaHasRespondedThisTurnRef.current ||
                isFillerPlayingRef.current ||
                playerRef.current?.isPlayingPcmOrIvr()
              ) {
                return;
              }
              const t = Date.now();
              if (t - lastNetworkPromptAtRef.current > 14000) {
                lastNetworkPromptAtRef.current = t;
                triggerSantaFiller("network");
              }
            }, 4500);
          }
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

          if (isFillerPlayingRef.current) {
            pendingSantaChunksRef.current.push(msg.data);
          } else {
            void player.ensureResumed().then(() => {
              player.enqueuePcm24k(msg.data!, true);
            });
          }
        } else if (msg.type === "interrupted") {
          pendingSantaChunksRef.current = [];
          if (isFillerPlayingRef.current) {
            player.stopIvr();
            isFillerPlayingRef.current = false;
          }
          player.clearPcmQueue();
          currentSantaTranscriptIdRef.current = null;
        } else if (msg.type === "inputTranscript" && msg.text) {
          currentSantaTranscriptIdRef.current = null;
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
          currentSantaTranscriptIdRef.current = appendTranscript(
            "santa",
            "Père Noël",
            msg.text,
            currentSantaTranscriptIdRef.current
          );
        } else if (msg.type === "turnComplete") {
          // Track repeated child phrases so we can remind Santa gently if needed
          if (currentChildTranscriptIdRef.current) {
            setTranscripts((prev) => {
              const latest = prev.find(
                (t) => t.id === currentChildTranscriptIdRef.current
              );
              if (latest) {
                const normalized = latest.text.trim().toLowerCase();
                if (
                  normalized &&
                  normalized === lastChildUtteranceRef.current &&
                  ws.readyState === WebSocket.OPEN
                ) {
                  ws.send(
                    JSON.stringify({
                      type: "text",
                      text: "[Note interne : l'enfant vient de répéter la même information. Confirme simplement avec chaleur que tu l'as bien notée et pose une question différente sur un autre sujet de Noël, sans te répéter.]",
                    })
                  );
                }
                lastChildUtteranceRef.current = normalized;
              }
              return prev;
            });
          }
          currentSantaTranscriptIdRef.current = null;
          currentChildTranscriptIdRef.current = null;
        } else if (msg.type === "error") {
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
      if (phaseRef.current === "santa_live") {
        triggerSantaFiller("network");
      }
      setErrorMessage(
        "La ligne avec le Pôle Nord grésille. Vérifiez votre connexion."
      );
    };

    ws.onclose = () => {
      if (callSessionIdRef.current !== sessionId) return;
      if (phaseRef.current === "connecting_santa") {
        setErrorMessage("Impossible de joindre le Père Noël pour le moment.");
        setPhase("ivr_welcome");
      }
    };
  }, [
    appendTranscript,
    cancelTimers,
    preloadSantaFillers,
    triggerSantaFiller,
  ]);

  const startCall = useCallback(async () => {
    if (phaseRef.current !== "idle" && phaseRef.current !== "ended") return;
    if (endedTimeoutRef.current !== null) {
      clearTimeout(endedTimeoutRef.current);
      endedTimeoutRef.current = null;
    }

    cleanupMediaAndSocket();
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

    const player = new PhoneOutputPlayer(speakerRef.current);
    playerRef.current = player;
    await player.ensureResumed();

    stopRingRef.current = startRingtoneLoop(
      player.ctx,
      () => speakerRef.current
    );

    void preloadSantaFillers();
    const welcomePromise = fetchIvrAudio("welcome").catch((err: unknown) => ({
      error:
        err instanceof Error
          ? err.message
          : "Impossible de joindre l'Atelier du Père Noël.",
    }));

    ringTimeoutRef.current = window.setTimeout(async () => {
      if (callSessionIdRef.current !== sessionId) return;
      if (stopRingRef.current) {
        stopRingRef.current();
        stopRingRef.current = null;
      }

      setPhase("ivr_welcome");
      setIsLoadingIvr(true);

      const result = await welcomePromise;
      if (callSessionIdRef.current !== sessionId) return;
      setIsLoadingIvr(false);

      if ("error" in result) {
        setErrorMessage(result.error);
        return;
      }

      if (result.transcript) {
        appendTranscript("atelier", "Atelier du Père Noël", result.transcript);
      }
      await player.playWavBase64(result.audioBase64);
    }, 3600);
  }, [
    appendTranscript,
    cleanupMediaAndSocket,
    dialedNumber,
    fetchIvrAudio,
    preloadSantaFillers,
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

      if (currentPhase === "ivr_welcome" || currentPhase === "ivr_elf") {
        if (digit === "*") {
          void connectToSantaLive();
        } else if (digit === "1" || digit === "2" || digit === "3") {
          void playElfChoice(digit);
        }
      }
    },
    [connectToSantaLive, playElfChoice]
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
        (/enchanté|content de te parler/.test(allSantaText) &&
          allChildText.length > 4),
      ageMentioned: /\b\d{1,2}\s*ans\b|\bun an\b/.test(allChildText),
      goodBehaviorMentioned:
        /\bsage\b|\boui\b|\bgentil|\bgentille|\bécole|\bbien\b/.test(
          allChildText
        ) && /sage/.test(allSantaText),
      wishesMentioned:
        /cadeau|voudrais|aimerai|liste|noël|vélo|poupée|lego|jeu|train|livre|jouet|peluche/.test(
          allChildText
        ),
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
