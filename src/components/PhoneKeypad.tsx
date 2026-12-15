import { Delete, Phone, Star } from "lucide-react";

interface PhoneKeypadProps {
  dialedNumber: string;
  onPressDigit: (digit: string) => void;
  onBackspace: () => void;
  onCallSanta: () => void;
}

const KEYPAD_KEYS: Array<{ digit: string; sub: string; highlight?: boolean }> = [
  { digit: "1", sub: "Lutins" },
  { digit: "2", sub: "ABC" },
  { digit: "3", sub: "DEF" },
  { digit: "4", sub: "GHI" },
  { digit: "5", sub: "JKL" },
  { digit: "6", sub: "MNO" },
  { digit: "7", sub: "PQRS" },
  { digit: "8", sub: "TUV" },
  { digit: "9", sub: "WXYZ" },
  { digit: "*", sub: "Père Noël", highlight: true },
  { digit: "0", sub: "+" },
  { digit: "#", sub: "Atelier" },
];

export function PhoneKeypad({
  dialedNumber,
  onPressDigit,
  onBackspace,
  onCallSanta,
}: PhoneKeypadProps) {
  return (
    <div className="flex flex-col items-center justify-between h-full pt-3 pb-2">
      {/* Caller Display Area */}
      <div className="w-full text-center px-2 mb-4">
        <p className="text-xs text-[#9AA6AD] tracking-wide mb-1.5">
          Ligne directe · Pôle Nord
        </p>
        <div className="min-h-[44px] flex items-center justify-center gap-2 relative">
          <span
            className={`font-mono tabular-nums tracking-wider transition-colors ${
              dialedNumber
                ? "text-2xl font-semibold text-white"
                : "text-xl font-medium text-[#6F7E86]"
            }`}
          >
            {dialedNumber || "25 12 2026"}
          </span>
          {dialedNumber && (
            <button
              type="button"
              onClick={onBackspace}
              aria-label="Effacer le dernier chiffre"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#9AA6AD] hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348]"
            >
              <Delete className="w-5 h-5" />
            </button>
          )}
        </div>
        <p className="text-xs text-[#D4A348] mt-1">
          Composez un numéro ou appelez directement le Père Noël
        </p>
      </div>

      {/* Tactile 3x4 Telephone Keypad */}
      <div
        className="grid grid-cols-3 gap-x-4 gap-y-3 w-full max-w-[280px] mb-6"
        role="group"
        aria-label="Clavier du téléphone"
      >
        {KEYPAD_KEYS.map((item) => (
          <button
            key={item.digit}
            type="button"
            onClick={() => onPressDigit(item.digit)}
            className={`group flex flex-col items-center justify-center h-[68px] w-full rounded-full border transition-all duration-150 active:scale-[0.94] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              item.highlight
                ? "bg-[#1B272E] border-[#D4A348]/45 hover:bg-[#23333C] hover:border-[#D4A348]"
                : "bg-[#172128] border-white/10 hover:bg-[#1E2B34] hover:border-white/20"
            }`}
          >
            <span
              className={`font-mono tabular-nums text-2xl font-semibold leading-none ${
                item.highlight ? "text-[#F3C86A]" : "text-white"
              }`}
            >
              {item.digit}
            </span>
            <span
              className={`text-[10px] font-medium tracking-wide mt-1 ${
                item.highlight ? "text-[#D4A348]" : "text-[#8A979E]"
              }`}
            >
              {item.sub}
            </span>
          </button>
        ))}
      </div>

      {/* Special Dedicated Santa Call Button */}
      <div className="w-full max-w-[296px] flex flex-col items-center gap-2.5">
        <button
          type="button"
          onClick={onCallSanta}
          className="w-full min-h-[56px] px-5 py-3.5 rounded-full bg-[#C82333] hover:bg-[#D62839] active:scale-[0.98] text-white font-semibold text-base flex items-center justify-center gap-3 shadow-lg shadow-[#C82333]/25 border border-[#F3C86A]/35 transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3C86A]"
        >
          <Phone className="w-5 h-5 fill-current" />
          <span>Appeler le Père Noël</span>
          <Star className="w-4 h-4 text-[#F3C86A]" />
        </button>
        <p className="text-[11px] text-[#8A979E] text-center">
          L’Atelier décroche après quelques sonneries
        </p>
      </div>
    </div>
  );
}
