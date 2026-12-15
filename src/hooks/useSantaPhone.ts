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
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const callSessionIdRef = useRef<number>(0);
  const ivrCacheRef = useRef<
    Map<string, { audioBase64: string; transcript: string }>
  >(new Map());

  const currentChildTranscriptIdRef = useRef<string | null>(null);
  const currentSantaTranscriptIdRef = useRef<string | null>(null);
  const lastChildUtteranceRef = useRef<string>("");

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

    player.stopIvr();
    player.clearPcmQueue();
    cancelTimers();
    santaHasRespondedThisTurnRef.current = false;
    lastChildUtteranceRef.current = "";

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
      const isSantaTalking = Boolean(playerRef.current?.isPlayingPcmOrIvr());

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
          now - st.lastSoundAt > 380
        ) {
          const speechDuration = st.lastSoundAt - st.startedAt;
          st.speaking = false;
          st.handledSilenceForTurn = true;

          if (speechDuration > 350 && !santaHasRespondedThisTurnRef.current) {
            const wasVeryQuiet = st.peakRms < 0.022;
            cancelTimers();

            // If child whispered and Live didn't trigger after 1.6s, ask Santa via Live to ask them to speak louder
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
              }, 1600);
            }

            // If network stalled for > 3.8s with zero response, ask child to move for better reception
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
            }, 3800);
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
          void player.ensureResumed().then(() => {
            player.enqueuePcm24k(msg.data!, true);
          });
        } else if (msg.type === "interrupted") {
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
          const cleanText = msg.text.replace(/\([^)]*\)\s*/g, "");
          if (cleanText) {
            currentSantaTranscriptIdRef.current = appendTranscript(
              "santa",
              "Père Noël",
              cleanText,
              currentSantaTranscriptIdRef.current
            );
          }
        } else if (msg.type === "turnComplete") {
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
                      text: "[Note interne : l'enfant vient de répéter la même chose. Confirme brièvement que c'est bien noté et change de sujet vers un autre détail de Noël sans te répéter.]",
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
      setErrorMessage(
        "La ligne avec le Pôle Nord grésille. Vérifiez votre connexion ou changez d'endroit."
      );
    };

    ws.onclose = () => {
      if (callSessionIdRef.current !== sessionId) return;
      if (phaseRef.current === "connecting_santa") {
        setErrorMessage("Impossible de joindre le Père Noël pour le moment.");
        setPhase("ivr_welcome");
      }
    };
  }, [appendTranscript, cancelTimers]);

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
  }, [appendTranscript, cleanupMediaAndSocket, dialedNumber, fetchIvrAudio]);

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
