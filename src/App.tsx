import { useCallback, useEffect, useState } from "react";
import { Maximize2, Minimize2, Phone, PhoneOff, Smartphone } from "lucide-react";
import { CallScreen } from "@/src/components/CallScreen";
import { OfflineIndicator } from "@/src/components/OfflineIndicator";
import { PhoneKeypad } from "@/src/components/PhoneKeypad";
import { PWAInstallButton } from "@/src/components/PWAInstallButton";
import { WorkshopGuide } from "@/src/components/WorkshopGuide";
import { useSantaPhone } from "@/src/hooks/useSantaPhone";

const SNOWFLAKES = [
  { left: "6%", size: 4, duration: "13s", delay: "0s" },
  { left: "16%", size: 3, duration: "17s", delay: "2s" },
  { left: "29%", size: 5, duration: "15s", delay: "5s" },
  { left: "43%", size: 3, duration: "19s", delay: "1s" },
  { left: "58%", size: 4, duration: "14s", delay: "3.5s" },
  { left: "72%", size: 5, duration: "16s", delay: "0.5s" },
  { left: "84%", size: 3, duration: "18s", delay: "4s" },
  { left: "93%", size: 4, duration: "12s", delay: "2.5s" },
];

export default function App() {
  const {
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
    isLoadingIvr,
    voiceLevel,
    micLevel,
    transcripts,
    checklist,
    startCall,
    hangUp,
    pressDigit,
    backspaceDigit,
  } = useSantaPhone();

  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Fallback: theater full-viewport mode remains active even inside sandboxed iframes
      }
      try {
        const orientation = screen.orientation as
          | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
          | undefined;
        await orientation?.lock?.("portrait");
      } catch {
        // Not all browsers permit programmatic orientation locking
      }
    } else {
      setIsFullscreen(false);
      try {
        const orientation = screen.orientation as
          | (ScreenOrientation & { unlock?: () => void })
          | undefined;
        orientation?.unlock?.();
      } catch {
        // ignore
      }
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {
        // ignore
      }
    }
  }, [isFullscreen]);

  const isCallActive = phase !== "idle";
  const latestTranscript =
    transcripts.length > 0 ? transcripts[transcripts.length - 1] : undefined;

  const phoneHandset = (
    <div
      className={`rounded-[44px] border border-white/15 bg-[#11181D] shadow-2xl p-5 flex flex-col ${
        isFullscreen ? "w-full max-w-[420px] min-h-[660px]" : "min-h-[650px]"
      }`}
    >
      {/* Top Phone Hardware Bar */}
      <div className="flex items-center justify-between px-3 pb-3 mb-2 border-b border-white/10">
        <span className="text-[11px] font-medium text-[#9AA6AD]">
          Pôle Nord
        </span>
        <div
          className="w-16 h-1.5 rounded-full bg-white/15"
          aria-hidden="true"
        />
        <span className="text-[11px] font-mono tabular-nums text-[#9AA6AD]">
          25 Déc
        </span>
      </div>

      {/* Dynamic Screen Content */}
      <div className="flex-1 flex flex-col">
        {!isCallActive ? (
          <PhoneKeypad
            dialedNumber={dialedNumber}
            onPressDigit={pressDigit}
            onBackspace={backspaceDigit}
            onCallSanta={() => void startCall()}
          />
        ) : (
          <CallScreen
            phase={phase}
            elfChoice={elfChoice}
            callSeconds={callSeconds}
            isSpeakerOn={isSpeakerOn}
            isMuted={isMuted}
            isKeypadOpen={isKeypadOpen}
            isLoadingIvr={isLoadingIvr}
            voiceLevel={voiceLevel}
            micLevel={micLevel}
            errorMessage={errorMessage}
            latestTranscript={latestTranscript}
            onToggleSpeaker={() => setIsSpeakerOn((s) => !s)}
            onToggleMute={() => setIsMuted((m) => !m)}
            onToggleKeypad={() => setIsKeypadOpen((k) => !k)}
            onPressDigit={pressDigit}
            onHangUp={hangUp}
          />
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B1114] text-[#F5F6F7] relative overflow-x-hidden flex flex-col">
      {/* Subtle nocturnal winter snowfall */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
        aria-hidden="true"
      >
        {SNOWFLAKES.map((flake, idx) => (
          <span
            key={idx}
            className="snowflake absolute top-0 rounded-full bg-white/40"
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
            }}
          />
        ))}
      </div>

      {/* Fullscreen Theater View when toggled */}
      {isFullscreen ? (
        <div className="fixed inset-0 z-50 bg-[#0B1114] flex flex-col items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-[420px] flex items-center justify-end gap-2 mb-3">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#141D22] hover:bg-[#1D2930] text-xs font-medium text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348]"
            >
              <Minimize2 className="w-3.5 h-3.5 text-[#D4A348]" />
              <span>Quitter plein écran</span>
            </button>
          </div>
          {phoneHandset}
        </div>
      ) : (
        <>
          {/* Top Bar Contract: 3 zones separated by gap-8 */}
          <header className="relative z-10 border-b border-white/10 bg-[#0B1114]/90 backdrop-blur-md">
            <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
              <a
                href="#telephone"
                className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
              >
                Allô Père Noël
              </a>

              <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#A8B4BA]">
                <a
                  href="#telephone"
                  className="hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Téléphone
                </a>
                <a
                  href="#touches-lutins"
                  className="hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Annuaire des lutins
                </a>
                <a
                  href="#journal-appel"
                  className="hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Journal d’appel
                </a>
              </nav>

              <div className="flex items-center gap-2.5 shrink-0">
                <PWAInstallButton />
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label="Passer en plein écran"
                  className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#172128] hover:bg-[#1E2B34] text-white text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348]"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-[#D4A348]" />
                  <span className="hidden sm:inline">Plein écran</span>
                </button>
                {isCallActive && phase !== "ended" ? (
                  <button
                    type="button"
                    onClick={hangUp}
                    className="px-4 py-2 rounded-lg bg-[#C82333] hover:bg-[#DF293B] text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    <span>Raccrocher</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCall()}
                    className="px-4 py-2 rounded-lg bg-[#C82333] hover:bg-[#DF293B] text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3C86A]"
                  >
                    <Phone className="w-3.5 h-3.5 fill-current" />
                    <span>Appeler le Père Noël</span>
                  </button>
                )}
              </div>
            </div>
          </header>

          {/* Main Content */}
          <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 lg:py-12">
            <div className="grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-10 lg:gap-14 items-start">
              {/* Left Focal Anchor: Realistic Christmas Telephone Handset */}
              <section
                id="telephone"
                aria-label="Téléphone du Père Noël"
                className="w-full max-w-[400px] mx-auto lg:mx-0"
              >
                {phoneHandset}
              </section>

              {/* Right Companion Column: IVR Directory & Live Transcript */}
              <WorkshopGuide
                phase={phase}
                elfChoice={elfChoice}
                transcripts={transcripts}
                checklist={checklist}
                onTriggerIvrChoice={(digit) => pressDigit(digit)}
                onCallSanta={() => void startCall()}
              />
            </div>
          </main>
        </>
      )}

      <OfflineIndicator />

      {/* Mobile Portrait Orientation Lock Prompt */}
      <div
        role="alert"
        className="portrait-lock-overlay fixed inset-0 z-[100] bg-[#0B1114]/98 backdrop-blur-md flex-col items-center justify-center p-6 text-center gap-4"
      >
        <div className="w-14 h-14 rounded-2xl border border-[#D4A348]/40 bg-[#141D22] flex items-center justify-center">
          <Smartphone className="w-7 h-7 text-[#D4A348]" />
        </div>
        <h2 className="font-display text-xl font-semibold text-white">
          Mode portrait requis
        </h2>
        <p className="text-sm text-[#A8B4BA] max-w-xs">
          Tenez votre téléphone à la verticale pour utiliser le combiné Allô Père
          Noël comme un vrai téléphone.
        </p>
      </div>
    </div>
  );
}
