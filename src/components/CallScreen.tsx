import { useState } from "react";
import {
  Grid3X3,
  Mic,
  MicOff,
  PhoneOff,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  CallPhase,
  CallTranscriptItem,
  ElfChoice,
} from "@/src/hooks/useSantaPhone";

interface CallScreenProps {
  phase: CallPhase;
  elfChoice: ElfChoice | null;
  callSeconds: number;
  isSpeakerOn: boolean;
  isMuted: boolean;
  isKeypadOpen: boolean;
  isLoadingIvr: boolean;
  voiceLevel: number;
  micLevel: number;
  errorMessage: string | null;
  latestTranscript?: CallTranscriptItem;
  onToggleSpeaker: () => void;
  onToggleMute: () => void;
  onToggleKeypad: () => void;
  onPressDigit: (digit: string) => void;
  onHangUp: () => void;
}

const PORTRAIT_MAP = {
  atelier: "./src/assets/images/atelier_portrait_1797338565593.jpg",
  elf: "./src/assets/images/elf_portrait_1797338566068.jpg",
  santa: "./src/assets/images/santa_portrait_1797338566090.jpg",
};

const IN_CALL_KEYS: Array<{ digit: string; label: string; isSanta?: boolean }> = [
  { digit: "1", label: "Bêtises" },
  { digit: "2", label: "Vœux" },
  { digit: "3", label: "Chanson" },
  { digit: "4", label: "GHI" },
  { digit: "5", label: "JKL" },
  { digit: "6", label: "MNO" },
  { digit: "7", label: "PQRS" },
  { digit: "8", label: "TUV" },
  { digit: "9", label: "WXYZ" },
  { digit: "*", label: "Père Noël", isSanta: true },
  { digit: "0", label: "+" },
  { digit: "#", label: "#" },
];

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function CallScreen({
  phase,
  elfChoice,
  callSeconds,
  isSpeakerOn,
  isMuted,
  isKeypadOpen,
  isLoadingIvr,
  voiceLevel,
  micLevel,
  errorMessage,
  latestTranscript,
  onToggleSpeaker,
  onToggleMute,
  onToggleKeypad,
  onPressDigit,
  onHangUp,
}: CallScreenProps) {
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});

  const callerInfo = (() => {
    if (phase === "connecting_santa" || phase === "santa_live") {
      return {
        key: "santa",
        src: PORTRAIT_MAP.santa,
        name: "Père Noël",
        subtitle:
          phase === "connecting_santa"
            ? "Mise en relation magique..."
            : `En direct · Pôle Nord · ${formatDuration(callSeconds)}`,
      };
    }
    if (phase === "ivr_elf") {
      const elfTitles: Record<ElfChoice, string> = {
        "1": "Lutin Pippin · Bêtises",
        "2": "Lutine Flocon · Vœux",
        "3": "Chorale des Lutins",
      };
      return {
        key: "elf",
        src: PORTRAIT_MAP.elf,
        name: elfChoice ? elfTitles[elfChoice] : "Atelier des Lutins",
        subtitle: isLoadingIvr
          ? "Connexion au lutin..."
          : `Atelier du Père Noël · ${formatDuration(callSeconds)}`,
      };
    }
    if (phase === "ringing") {
      return {
        key: "atelier",
        src: PORTRAIT_MAP.atelier,
        name: "Atelier du Père Noël",
        subtitle: "Sonnerie en cours...",
      };
    }
    if (phase === "ended") {
      return {
        key: "atelier",
        src: PORTRAIT_MAP.atelier,
        name: "Appel terminé",
        subtitle: `Durée · ${formatDuration(callSeconds)}`,
      };
    }
    return {
      key: "atelier",
      src: PORTRAIT_MAP.atelier,
      name: "Atelier du Père Noël",
      subtitle: isLoadingIvr
        ? "Ouverture de la boîte vocale..."
        : `Boîte vocale · ${formatDuration(callSeconds)}`,
    };
  })();

  const ringScale = 1 + Math.min(0.14, voiceLevel * 0.14);

  return (
    <div className="flex flex-col items-center justify-between h-full pt-2 pb-2">
      {/* Caller Identity Header */}
      <div className="flex flex-col items-center text-center w-full">
        <div className="relative mb-3">
          {/* Audio-reactive outer halo */}
          <div
            className={`absolute -inset-2 rounded-full transition-transform duration-100 pointer-events-none ${
              phase === "santa_live"
                ? "bg-[#D4A348]/20 border border-[#D4A348]/50"
                : phase === "ringing"
                ? "bg-[#C82333]/20 border border-[#C82333]/40"
                : "bg-white/5 border border-white/15"
            }`}
            style={{ transform: `scale(${ringScale})` }}
          />
          {!imgFailed[callerInfo.key] ? (
            <img
              src={callerInfo.src}
              alt={callerInfo.name}
              referrerPolicy="no-referrer"
              onError={() =>
                setImgFailed((prev) => ({ ...prev, [callerInfo.key]: true }))
              }
              className="relative w-24 h-24 rounded-full object-cover border-2 border-[#D4A348]/60 shadow-lg"
            />
          ) : (
            <div className="relative w-24 h-24 rounded-full bg-[#1C2830] border-2 border-[#D4A348]/60 flex items-center justify-center text-white font-display text-2xl">
              {callerInfo.name.charAt(0)}
            </div>
          )}
        </div>

        <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
          {callerInfo.name}
        </h2>
        <p className="text-xs text-[#A8B4BA] font-mono tabular-nums mt-1">
          {callerInfo.subtitle}
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mt-2 px-3 py-2 rounded-xl bg-[#C82333]/15 border border-[#C82333]/40 text-xs text-[#FCA5A5] max-w-[300px]"
          >
            {errorMessage}
          </div>
        )}
      </div>

      {/* Middle Area: Either In-Call Keypad (IVR / toggled) or Live Voice Visualizer */}
      <div className="w-full flex-1 flex flex-col items-center justify-center my-3">
        {isKeypadOpen && phase !== "ended" ? (
          <div className="w-full max-w-[272px] flex flex-col items-center">
            {(phase === "ivr_welcome" || phase === "ivr_elf") && (
              <p className="text-[11px] text-[#F3C86A] text-center mb-2.5">
                Tapez <strong className="font-mono">*</strong> pour le Père
                Noël · <strong className="font-mono">1</strong>,{" "}
                <strong className="font-mono">2</strong> ou{" "}
                <strong className="font-mono">3</strong> pour les lutins
              </p>
            )}
            <div className="grid grid-cols-3 gap-2.5 w-full">
              {IN_CALL_KEYS.map((k) => {
                const isActiveChoice =
                  phase === "ivr_elf" && elfChoice === k.digit;
                return (
                  <button
                    key={k.digit}
                    type="button"
                    onClick={() => onPressDigit(k.digit)}
                    className={`flex flex-col items-center justify-center h-[52px] rounded-2xl border transition-all duration-150 active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
                      k.isSanta
                        ? "bg-[#C82333]/25 border-[#F3C86A]/70 hover:bg-[#C82333]/40 text-white"
                        : isActiveChoice
                        ? "bg-[#15803D]/30 border-[#4ADE80]/60 text-white"
                        : "bg-[#18232A] border-white/10 hover:bg-[#213039] text-white"
                    }`}
                  >
                    <span className="font-mono tabular-nums text-lg font-semibold leading-none">
                      {k.digit}
                    </span>
                    <span
                      className={`text-[10px] mt-0.5 truncate max-w-full px-1 ${
                        k.isSanta ? "text-[#F3C86A] font-medium" : "text-[#9AA6AD]"
                      }`}
                    >
                      {k.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="w-full flex flex-col items-center justify-center px-3">
            {/* Dual Live Voice Bars (Santa / Child Mic) */}
            <div
              className="flex items-center justify-center gap-1.5 h-12 mb-3"
              aria-hidden="true"
            >
              {[0.4, 0.7, 1, 0.85, 1, 0.65, 0.4].map((weight, i) => {
                const activeLevel =
                  voiceLevel > 0.04 ? voiceLevel : micLevel * 0.7;
                const heightPx = Math.max(
                  6,
                  Math.round(6 + activeLevel * 38 * weight)
                );
                return (
                  <span
                    key={i}
                    className={`w-1.5 rounded-full transition-all duration-75 ${
                      voiceLevel > 0.04
                        ? "bg-[#D4A348]"
                        : micLevel > 0.04 && !isMuted
                        ? "bg-[#4ADE80]"
                        : "bg-white/20"
                    }`}
                    style={{ height: `${heightPx}px` }}
                  />
                );
              })}
            </div>

            {phase === "santa_live" && (
              <div className="text-center max-w-[290px]">
                <p className="text-xs text-[#D4A348] font-medium mb-1.5 flex items-center justify-center gap-1.5">
                  <Star className="w-3.5 h-3.5" />
                  <span>
                    {isMuted
                      ? "Votre micro est coupé"
                      : "Parlez librement au Père Noël"}
                  </span>
                </p>
                {latestTranscript && (
                  <p className="text-xs text-[#C6D0D5] leading-relaxed line-clamp-3">
                    « {latestTranscript.text} »
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Real Phone Action Controls */}
      <div className="w-full max-w-[292px] flex flex-col items-center gap-4">
        {(phase === "ivr_welcome" || phase === "ivr_elf") && (
          <button
            type="button"
            onClick={() => onPressDigit("*")}
            className="w-full min-h-[44px] px-4 py-2 rounded-full bg-[#D4A348] hover:bg-[#E0B158] active:scale-[0.98] text-[#0B1114] font-semibold text-sm flex items-center justify-center gap-2 transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Star className="w-4 h-4" />
            <span>Touche * · Parler au Père Noël</span>
          </button>
        )}

        <div className="grid grid-cols-3 gap-3 w-full">
          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={isMuted}
            disabled={phase === "ended"}
            className={`flex flex-col items-center justify-center min-h-[64px] rounded-2xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              isMuted
                ? "bg-white text-[#0B1114] border-white"
                : "bg-[#18232A] text-white border-white/10 hover:bg-[#202E37]"
            }`}
          >
            {isMuted ? (
              <MicOff className="w-5 h-5 mb-1" />
            ) : (
              <Mic className="w-5 h-5 mb-1" />
            )}
            <span className="text-[11px] font-medium whitespace-nowrap">
              {isMuted ? "Micro coupé" : "Couper micro"}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleKeypad}
            aria-pressed={isKeypadOpen}
            disabled={phase === "ended"}
            className={`flex flex-col items-center justify-center min-h-[64px] rounded-2xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              isKeypadOpen
                ? "bg-white text-[#0B1114] border-white"
                : "bg-[#18232A] text-white border-white/10 hover:bg-[#202E37]"
            }`}
          >
            <Grid3X3 className="w-5 h-5 mb-1" />
            <span className="text-[11px] font-medium whitespace-nowrap">
              Clavier
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleSpeaker}
            aria-pressed={isSpeakerOn}
            disabled={phase === "ended"}
            className={`flex flex-col items-center justify-center min-h-[64px] rounded-2xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              isSpeakerOn
                ? "bg-white text-[#0B1114] border-white"
                : "bg-[#18232A] text-white border-white/10 hover:bg-[#202E37]"
            }`}
          >
            {isSpeakerOn ? (
              <Volume2 className="w-5 h-5 mb-1" />
            ) : (
              <VolumeX className="w-5 h-5 mb-1" />
            )}
            <span className="text-[11px] font-medium whitespace-nowrap">
              Haut-parleur
            </span>
          </button>
        </div>

        {/* Hang Up Button */}
        <button
          type="button"
          onClick={onHangUp}
          aria-label="Raccrocher l'appel"
          className="w-16 h-16 rounded-full bg-[#C82333] hover:bg-[#DF293B] active:scale-[0.95] text-white flex items-center justify-center shadow-lg shadow-[#C82333]/35 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <PhoneOff className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}
