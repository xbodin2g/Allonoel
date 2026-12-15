import { useState } from "react";
import { Download, Share } from "lucide-react";
import { usePWAInstall } from "@/src/hooks/usePWAInstall";

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#172128] hover:bg-[#1E2B34] text-white text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348]"
      >
        <Download className="w-3.5 h-3.5 text-[#D4A348]" />
        <span>Installer l’app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#172128] hover:bg-[#1E2B34] text-white text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348]"
        >
          <Download className="w-3.5 h-3.5 text-[#D4A348]" />
          <span>Installer sur iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#141D22] p-6 shadow-2xl space-y-4">
              <h3
                id="ios-install-title"
                className="font-display text-lg font-semibold text-white"
              >
                Installer sur iPhone ou iPad
              </h3>
              <ol className="space-y-2 text-sm text-[#C6D0D5] list-decimal list-inside">
                <li>
                  Appuyez sur le bouton{" "}
                  <strong className="text-white inline-flex items-center gap-1">
                    Partager <Share className="w-3.5 h-3.5 inline" />
                  </strong>{" "}
                  dans Safari.
                </li>
                <li>
                  Faites défiler et choisissez{" "}
                  <strong className="text-white">
                    Sur l’écran d’accueil
                  </strong>
                  .
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#C82333] hover:bg-[#DF293B] text-white text-sm font-semibold transition-colors"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
