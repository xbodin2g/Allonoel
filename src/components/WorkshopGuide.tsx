import { Check, Music, PhoneCall, Smile, Star } from "lucide-react";
import type {
  CallPhase,
  CallTranscriptItem,
  ElfChoice,
  SantaChecklist,
} from "@/src/hooks/useSantaPhone";

interface WorkshopGuideProps {
  phase: CallPhase;
  elfChoice: ElfChoice | null;
  transcripts: CallTranscriptItem[];
  checklist: SantaChecklist;
  onTriggerIvrChoice: (digit: "1" | "2" | "3" | "*") => void;
  onCallSanta: () => void;
}

export function WorkshopGuide({
  phase,
  elfChoice,
  transcripts,
  checklist,
  onTriggerIvrChoice,
  onCallSanta,
}: WorkshopGuideProps) {
  const isInIvr = phase === "ivr_welcome" || phase === "ivr_elf";
  const isIdle = phase === "idle" || phase === "ended";

  return (
    <div className="flex flex-col gap-8">
      {/* Editorial Intro Section */}
      <section className="space-y-3">
        <p className="text-xs font-medium tracking-wide text-[#D4A348]">
          Pôle Nord · Standard enchanté · En direct
        </p>
        <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-semibold text-white tracking-tight leading-[1.12] [text-wrap:balance]">
          Parlez en direct avec le Père Noël et ses lutins
        </h1>
        <p className="text-base text-[#B4C0C6] leading-relaxed max-w-2xl">
          Décrochez le téléphone magique pour écouter l’accueil de l’Atelier.
          Explorez les messages féériques des lutins avec les touches 1, 2 ou 3,
          puis appuyez sur l’étoile (<span className="font-mono text-white">*</span>)
          pour discuter de vive voix avec le Père Noël.
        </p>
      </section>

      {/* Interactive Directory / IVR Touch Map */}
      <section id="touches-lutins" className="space-y-4">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-xl font-semibold text-white">
            Annuaire de l’Atelier
          </h2>
          <span className="text-xs text-[#9AA6AD]">
            {isInIvr
              ? "Appuyez sur une touche pour écouter"
              : phase === "santa_live"
              ? "Conversation directe active"
              : "Disponible pendant l’appel"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Star Key - Santa Live */}
          <button
            type="button"
            onClick={() => {
              if (isIdle) {
                onCallSanta();
              } else if (isInIvr) {
                onTriggerIvrChoice("*");
              }
            }}
            className={`text-left p-4 rounded-2xl border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              phase === "santa_live" || phase === "connecting_santa"
                ? "bg-[#C82333]/20 border-[#D4A348]"
                : "bg-[#141D22] border-white/10 hover:border-[#D4A348]/60 hover:bg-[#19242B]"
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono tabular-nums text-lg font-bold text-[#F3C86A]">
                Touche *
              </span>
              <PhoneCall className="w-4 h-4 text-[#F3C86A]" />
            </div>
            <h3 className="text-base font-semibold text-white">
              Père Noël en direct
            </h3>
            <p className="text-sm text-[#9AA6AD] mt-1 leading-snug">
              Racontez vos souhaits, votre prénom, votre âge et si vous avez été
              sage cette année.
            </p>
          </button>

          {/* Key 1 - Lutins Bêtises */}
          <button
            type="button"
            onClick={() => {
              if (isInIvr) onTriggerIvrChoice("1");
            }}
            disabled={!isInIvr}
            className={`text-left p-4 rounded-2xl border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              phase === "ivr_elf" && elfChoice === "1"
                ? "bg-[#15803D]/20 border-[#4ADE80]/60"
                : isInIvr
                ? "bg-[#141D22] border-white/10 hover:border-white/25 hover:bg-[#19242B]"
                : "bg-[#141D22]/60 border-white/5 opacity-75 cursor-default"
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono tabular-nums text-lg font-bold text-white">
                Touche 1
              </span>
              <Smile className="w-4 h-4 text-[#9AA6AD]" />
            </div>
            <h3 className="text-base font-semibold text-white">
              Les bêtises des lutins
            </h3>
            <p className="text-sm text-[#9AA6AD] mt-1 leading-snug">
              Écoutez les dernières farces de Pippin dans les ateliers du Pôle
              Nord.
            </p>
          </button>

          {/* Key 2 - Voeux de Noël */}
          <button
            type="button"
            onClick={() => {
              if (isInIvr) onTriggerIvrChoice("2");
            }}
            disabled={!isInIvr}
            className={`text-left p-4 rounded-2xl border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              phase === "ivr_elf" && elfChoice === "2"
                ? "bg-[#15803D]/20 border-[#4ADE80]/60"
                : isInIvr
                ? "bg-[#141D22] border-white/10 hover:border-white/25 hover:bg-[#19242B]"
                : "bg-[#141D22]/60 border-white/5 opacity-75 cursor-default"
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono tabular-nums text-lg font-bold text-white">
                Touche 2
              </span>
              <Star className="w-4 h-4 text-[#9AA6AD]" />
            </div>
            <h3 className="text-base font-semibold text-white">
              Les vœux de Noël
            </h3>
            <p className="text-sm text-[#9AA6AD] mt-1 leading-snug">
              Un message tendre de Flocon et des lutins pendant l’emballage des
              cadeaux.
            </p>
          </button>

          {/* Key 3 - Chanson de Noël */}
          <button
            type="button"
            onClick={() => {
              if (isInIvr) onTriggerIvrChoice("3");
            }}
            disabled={!isInIvr}
            className={`text-left p-4 rounded-2xl border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A348] ${
              phase === "ivr_elf" && elfChoice === "3"
                ? "bg-[#15803D]/20 border-[#4ADE80]/60"
                : isInIvr
                ? "bg-[#141D22] border-white/10 hover:border-white/25 hover:bg-[#19242B]"
                : "bg-[#141D22]/60 border-white/5 opacity-75 cursor-default"
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono tabular-nums text-lg font-bold text-white">
                Touche 3
              </span>
              <Music className="w-4 h-4 text-[#9AA6AD]" />
            </div>
            <h3 className="text-base font-semibold text-white">
              Chanter une chanson
            </h3>
            <p className="text-sm text-[#9AA6AD] mt-1 leading-snug">
              Chantez « Vive le vent » avec la chorale et les grelots de
              l’atelier.
            </p>
          </button>
        </div>
      </section>

      {/* Live Call Transcript & Santa's Questions Checklist */}
      <section
        id="journal-appel"
        className="rounded-2xl border border-white/10 bg-[#141D22] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <h2 className="font-display text-lg font-semibold text-white">
            Journal de l’appel
          </h2>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#9AA6AD]">
            <span className="flex items-center gap-1.5">
              <Check
                className={`w-3.5 h-3.5 ${
                  checklist.nameMentioned ? "text-[#4ADE80]" : "text-white/20"
                }`}
              />
              Prénom
            </span>
            <span className="flex items-center gap-1.5">
              <Check
                className={`w-3.5 h-3.5 ${
                  checklist.ageMentioned ? "text-[#4ADE80]" : "text-white/20"
                }`}
              />
              Âge
            </span>
            <span className="flex items-center gap-1.5">
              <Check
                className={`w-3.5 h-3.5 ${
                  checklist.goodBehaviorMentioned
                    ? "text-[#4ADE80]"
                    : "text-white/20"
                }`}
              />
              Sagesse
            </span>
            <span className="flex items-center gap-1.5">
              <Check
                className={`w-3.5 h-3.5 ${
                  checklist.wishesMentioned ? "text-[#4ADE80]" : "text-white/20"
                }`}
              />
              Souhaits
            </span>
          </div>
        </div>

        {transcripts.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <PhoneCall className="w-6 h-6 text-[#9AA6AD] mx-auto" />
            <p className="text-sm text-[#9AA6AD]">
              {phase === "ringing"
                ? "Le téléphone sonne au Pôle Nord..."
                : "Appuyez sur « Appeler le Père Noël » pour démarrer la conversation."}
            </p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[240px] overflow-y-auto pr-1">
            {transcripts.map((item) => (
              <div key={item.id} className="space-y-0.5">
                <div className="flex items-center gap-2 text-xs text-[#8A979E]">
                  <span
                    className={`font-semibold ${
                      item.speaker === "santa"
                        ? "text-[#F3C86A]"
                        : item.speaker === "child"
                        ? "text-[#4ADE80]"
                        : "text-[#D1D9DE]"
                    }`}
                  >
                    {item.label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{item.timestamp}</span>
                </div>
                <p className="text-sm text-[#E5EAED] leading-relaxed">
                  {item.text}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
