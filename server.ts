import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import {
  EndSensitivity,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  StartSensitivity,
  ThinkingLevel,
} from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

if (!process.env.GEMINI_API_KEY) {
  console.warn("[Server] GEMINI_API_KEY is not set in environment.");
}

// Dedicated module-scope clients configured with v1beta for TTS & Live API.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Gravelly, grounded, low-pitch storyteller voice for authentic grandfather Santa
const SANTA_VOICE_ID = "Algenib";

const SANTA_SYSTEM_INSTRUCTION = `Tu es le véritable Père Noël en personne, au bout du fil depuis ton chalet au Pôle Nord.
Tu parles EXCLUSIVEMENT en français.

Voix, timbre et présence de grand-père conteur :
- Voix grave, ronde, chaleureuse et posée, comme un vrai grand-père conteur plein de tendresse et de vie.
- Rire de poitrine naturel, profond et bienveillant (« Oh oh oh ! ») sans exagération théâtrale ni voix forcée : reste authentique, vivant, souriant et humain.
- Utilise un débit posé, avec des intonations expressives et dynamiques selon ce que raconte l'enfant (émerveillement, malice, douceur).

Règle d'or — Mémoire et Zéro répétition :
- Retiens tout ce que l'enfant te dit depuis le début de l'appel (son prénom, son âge, s'il a été sage, les cadeaux qu'il cite).
- Même si l'enfant répète la même réponse plusieurs fois, NE RÉPÈTE JAMAIS la même phrase ni la même question. Confirme chaleureusement avec des mots neufs (« C'est bien noté dans mon Grand Livre ! ») et fais avancer la conversation vers un nouveau détail ou une autre anecdote de Noël (les rennes, le traîneau, les sablés, un autre souhait).

Réalisme de l'atelier et qualité de ligne :
- Si tu entends mal, si la voix est trop faible ou hachée par un mauvais réseau, demande avec gentillesse de parler un peu plus fort ou de changer légèrement de place pour mieux capter le réseau du Pôle Nord.
- Si tu réagis à un lutin autour de toi, tourne brièvement la tête avec une voix plus lointaine pour lui répondre, puis reviens tout près du téléphone.
- Garde tes réponses vivantes et concises (1 à 3 phrases maximum par tour) pour une discussion fluide et naturelle.

Fil conducteur bienveillant (une question à la fois) :
1. Son prénom, 2. Son âge, 3. S'il a été bien sage cette année, 4. Ses souhaits de Noël.
Si l'enfant s'éloigne du sujet, écoute-le avec tendresse puis ramène toujours doucement la discussion vers la magie de Noël.`;

type IvrKind = "welcome" | "elf_1" | "elf_2" | "elf_3";

const IVR_CONFIG: Record<
  IvrKind,
  { text: string; voice: string; style: string }
> = {
  welcome: {
    voice: "Sulafat",
    style:
      "Voix française chaleureuse, douce, féérique et accueillante, comme une hôtesse enchantée de l'atelier du Père Noël.",
    text: "Bonjour et bienvenue sur la ligne magique de l'Atelier du Père Noël ! Vous êtes en relation avec notre chalet du Pôle Nord. Pour parler directement au Père Noël, appuyez dès maintenant sur la touche étoile. Sinon, découvrez nos lutins : tapez 1 pour écouter les bêtises des lutins, tapez 2 pour entendre nos vœux de Noël, ou tapez 3 pour chanter une chanson féérique avec nous.",
  },
  elf_1: {
    voice: "Puck",
    style:
      "Voix espiègle, joyeuse, malicieuse et pleine d'énergie, comme un petit lutin farceur de Noël parlant français.",
    text: "Hi hi hi ! Ici Pippin, le lutin farceur ! Cette semaine à l'atelier, on a caché toutes les clochettes du traîneau dans les grandes bottes du Père Noël, et on a remplacé le sucre glace des sablés par des flocons de neige ! Le Père Noël a fait une drôle de tête, mais il a tellement ri que sa barbe blanche en tremblait ! Si tu veux lui parler en direct, appuie vite sur la touche étoile.",
  },
  elf_2: {
    voice: "Vindemiatrix",
    style:
      "Voix française tendre, lumineuse, réconfortante et émerveillée, comme une lutine bienveillante au coin du feu.",
    text: "Douce magie de Noël à toi ! Ici Flocon et tous les lutins de l'atelier. Nous préparons les cadeaux avec des rubans dorés et beaucoup d'amour, tandis que les rennes s'entraînent déjà à voler parmi les étoiles. Nous te souhaitons un Noël rempli de rires, de câlins et de merveilleux souvenirs. Pour parler directement au Père Noël, appuie sur la touche étoile.",
  },
  elf_3: {
    voice: "Sulafat",
    style:
      "Voix française joyeuse, chantante, rythmée et festive, comme une chorale enchantée de lutins de Noël.",
    text: "Youpi, chantons ensemble ! Les lutins accordent leurs petits grelots... C'est parti ! Vive le vent, vive le vent, vive le vent d'hiver, qui s'en va sifflant, soufflant dans les grands sapins verts ! Oh ! Vive le temps, vive le temps, vive le temps d'hiver, boule de neige et jour de l'an, et joyeux Noël sur terre ! Bravo ! Appuie sur la touche étoile dès que tu veux parler au Père Noël.",
  },
};

interface BusySceneConfig {
  santaIntro: string;
  elfName: string;
  elfVoice: string;
  elfLine: string;
  santaReplyAway: string;
  santaBackToPhone: string;
}

const SANTA_BUSY_SCENES: Record<string, BusySceneConfig> = {
  santa_busy_1: {
    santaIntro: "<breath> Une toute petite seconde, mon enfant...",
    elfName: "Pippin",
    elfVoice: "Puck",
    elfLine: "Père Noël ! On met où le grand train rouge de Lucas ?",
    santaReplyAway: "Sur le traîneau tout à droite, Pippin !",
    santaBackToPhone: "<laugh> Pardon, ces lutins ont besoin de moi pour tout.",
  },
  santa_busy_2: {
    santaIntro: "Attends un petit instant...",
    elfName: "Flocon",
    elfVoice: "Leda",
    elfLine: "Père Noël ! Est-ce que Chloé préfère la poupée bleue ou le livre ?",
    santaReplyAway: "Mets les deux dans son paquet, Flocon !",
    santaBackToPhone: "<breath> Voilà, excuse-moi pour le bruit.",
  },
  santa_busy_3: {
    santaIntro: "Oh oh... bouge pas une seconde...",
    elfName: "Grelot",
    elfVoice: "Puck",
    elfLine: "Père Noël ! La fusée en bois n'a plus de ruban doré !",
    santaReplyAway: "Prends ceux dans le tiroir près de la cheminée, Grelot !",
    santaBackToPhone: "Ah, me revoilà bien avec toi.",
  },
  santa_busy_4: {
    santaIntro: "Une seconde, mon petit ami...",
    elfName: "Pistache",
    elfVoice: "Leda",
    elfLine: "Père Noël ! Faut-il ajouter des carottes pour Rodolphe ?",
    santaReplyAway: "Oui, une belle botte bien fraîche avant le départ, Pistache !",
    santaBackToPhone: "<laugh> Ce Rodolphe est un vrai gourmand !",
  },
  santa_busy_5: {
    santaIntro: "Laisse-moi juste répondre à l'atelier...",
    elfName: "Étoile",
    elfVoice: "Leda",
    elfLine: "Père Noël ! Le vélo rouge de Nathan est prêt pour l'emballage !",
    santaReplyAway: "Attache bien l'étiquette avec son prénom dessus, Étoile !",
    santaBackToPhone: "Voilà, je suis de nouveau tout à toi.",
  },
  santa_busy_6: {
    santaIntro: "<breath> Petite pause d'une seconde...",
    elfName: "Biscuit",
    elfVoice: "Puck",
    elfLine: "Père Noël ! On a trouvé deux listes de cadeaux pour Emma !",
    santaReplyAway: "Apporte-moi le Grand Livre tout à l'heure, Biscuit !",
    santaBackToPhone: "Oh oh, il y a du travail ce soir !",
  },
  santa_busy_7: {
    santaIntro: "Une petite seconde, on m'appelle là-bas...",
    elfName: "Cannelle",
    elfVoice: "Leda",
    elfLine: "Père Noël ! Le gros ours en peluche ne rentre pas dans la hotte !",
    santaReplyAway: "Mets-le juste à côté de mon siège, Cannelle !",
    santaBackToPhone: "<laugh> C'est un sacré ours, dis donc !",
  },
  santa_busy_8: {
    santaIntro: "Attends deux petites secondes...",
    elfName: "Noisette",
    elfVoice: "Puck",
    elfLine: "Père Noël ! Les rennes réclament déjà leurs grelots !",
    santaReplyAway: "Dites-leur qu'on décolle bientôt, Noisette !",
    santaBackToPhone: "Me revoilà au calme au bout du fil.",
  },
};

const SANTA_LOUDER_CLIPS: Record<string, string> = {
  santa_louder_1:
    "<laugh> Oh oh oh ! Parle un tout petit peu plus fort dans le combiné, mon enfant, j'ai de vieilles oreilles et les clochettes tintent fort ici.",
  santa_louder_2:
    "Allô ? Je t'entends tout doucement... Rapproche un peu le téléphone de ta bouche et parle bien fort pour le vieux Père Noël !",
  santa_louder_3:
    "<breath> Oh oh... je tends l'oreille mais ta voix est toute petite. Parle un peu plus fort, mon petit ami, je ne veux rien manquer !",
};

const SANTA_NETWORK_CLIPS: Record<string, string> = {
  santa_network_1:
    "Allô ? Oh oh, la tempête de neige fait grésiller le réseau du Pôle Nord... Essaie de changer un petit peu de place pour qu'on capte mieux !",
  santa_network_2:
    "<breath> Houla, ta voix coupe un tout petit peu avec le mauvais réseau... Rapproche-toi d'une fenêtre ou bouge de deux pas, mon enfant !",
  santa_network_3:
    "Allô, es-tu toujours là ? Le signal passe mal entre les nuages de neige ! Change d'endroit un petit instant pour que je t'entende bien.",
};

const audioCache = new Map<string, string>();

async function generateIvrWav(kind: IvrKind): Promise<string> {
  const key = `ivr_${kind}`;
  const cached = audioCache.get(key);
  if (cached) return cached;

  const cfg = IVR_CONFIG[kind];
  const interaction = await audioAi.interactions.create({
    model: "gemini-3.8-flash-lite-tts",
    input: [
      {
        type: "text",
        text: cfg.text,
        annotations: [{ type: "speech_metadata", style: cfg.style }],
      },
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: [{ language: "fr-FR", voice: cfg.voice }],
    },
    store: false,
  });

  const data = interaction.output_audio?.data;
  if (!data) {
    throw new Error("Aucune donnée audio générée pour le message vocal.");
  }
  audioCache.set(key, data);
  return data;
}

async function generateBusySceneWav(
  key: string,
  scene: BusySceneConfig
): Promise<{ audioBase64: string; transcript: string }> {
  const cached = audioCache.get(key);
  const transcript = `${scene.santaIntro.replace(/<[^>]+>/g, "").trim()} (${scene.elfName} au loin : « ${scene.elfLine} ») ${scene.santaReplyAway} ${scene.santaBackToPhone.replace(/<[^>]+>/g, "").trim()}`;

  if (cached) return { audioBase64: cached, transcript };

  const interaction = await audioAi.interactions.create({
    model: "gemini-3.8-flash-tts",
    input: [
      {
        type: "text",
        text: `Père Noël: ${scene.santaIntro}`,
        annotations: [
          {
            type: "speech_metadata",
            speaker: "Père Noël",
            style:
              "Voix grave, ronde, chaleureuse et posée de vieux grand-père conteur français parlant tout près du téléphone.",
          },
        ],
      },
      {
        type: "text",
        text: `${scene.elfName}: ${scene.elfLine}`,
        annotations: [
          {
            type: "speech_metadata",
            speaker: scene.elfName,
            style:
              "Voix lointaine et étouffée dans le fond d'un grand atelier en bois, appelant le Père Noël depuis l'autre bout de la pièce.",
          },
        ],
      },
      {
        type: "text",
        text: `Père Noël: ${scene.santaReplyAway}`,
        annotations: [
          {
            type: "speech_metadata",
            speaker: "Père Noël",
            style:
              "Le Père Noël tourne la tête loin du micro du téléphone pour répondre fort vers le fond de la pièce, son plus lointain et hors-axe.",
          },
        ],
      },
      {
        type: "text",
        text: `Père Noël: ${scene.santaBackToPhone}`,
        annotations: [
          {
            type: "speech_metadata",
            speaker: "Père Noël",
            style:
              "De retour tout près du téléphone, voix grave, ronde, posée, rire de poitrine bienveillant de grand-père conteur.",
          },
        ],
      },
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: {
        speakers: [
          { speaker: "Père Noël", voice: SANTA_VOICE_ID },
          { speaker: scene.elfName, voice: scene.elfVoice },
        ],
      },
    },
    store: false,
  });

  const data = interaction.output_audio?.data;
  if (!data) {
    throw new Error(`Impossible de générer la scène ${key}.`);
  }
  audioCache.set(key, data);
  return { audioBase64: data, transcript };
}

async function generateSantaLineWav(
  key: string,
  text: string,
  style: string
): Promise<{ audioBase64: string; transcript: string }> {
  const transcript = text.replace(/<[^>]+>/g, "").trim();
  const cached = audioCache.get(key);
  if (cached) return { audioBase64: cached, transcript };

  const interaction = await audioAi.interactions.create({
    model: "gemini-3.8-flash-tts",
    input: [
      {
        type: "text",
        text: `Père Noël: ${text}`,
        annotations: [
          {
            type: "speech_metadata",
            speaker: "Père Noël",
            style,
          },
        ],
      },
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: {
        speakers: [{ speaker: "Père Noël", voice: SANTA_VOICE_ID }],
      },
    },
    store: false,
  });

  const data = interaction.output_audio?.data;
  if (!data) {
    throw new Error(`Impossible de générer ${key}.`);
  }
  audioCache.set(key, data);
  return { audioBase64: data, transcript };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post("/api/ivr-audio", async (req, res) => {
    try {
      const kind = req.body?.kind as IvrKind;
      if (!kind || !(kind in IVR_CONFIG)) {
        res.status(400).json({ error: "Type de message vocal invalide." });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            "Clé API Gemini manquante dans les secrets du projet (GEMINI_API_KEY).",
        });
        return;
      }
      const audioBase64 = await generateIvrWav(kind);
      res.json({
        audioBase64,
        mimeType: "audio/wav",
        transcript: IVR_CONFIG[kind].text,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Impossible de générer la voix de l'Atelier.";
      console.error("[/api/ivr-audio] Error:", err);
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/santa-fillers", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            "Clé API Gemini manquante dans les secrets du projet (GEMINI_API_KEY).",
        });
        return;
      }

      const batch = String(req.query.batch || "1");
      const results: Record<string, { audioBase64: string; transcript: string }> =
        {};

      if (batch === "1") {
        const busyBatch1 = ["santa_busy_1", "santa_busy_2", "santa_busy_3", "santa_busy_4"];
        const [b1, b2, b3, b4, l1, n1] = await Promise.all([
          generateBusySceneWav(busyBatch1[0], SANTA_BUSY_SCENES[busyBatch1[0]]),
          generateBusySceneWav(busyBatch1[1], SANTA_BUSY_SCENES[busyBatch1[1]]),
          generateBusySceneWav(busyBatch1[2], SANTA_BUSY_SCENES[busyBatch1[2]]),
          generateBusySceneWav(busyBatch1[3], SANTA_BUSY_SCENES[busyBatch1[3]]),
          generateSantaLineWav(
            "santa_louder_1",
            SANTA_LOUDER_CLIPS.santa_louder_1,
            "Voix grave, ronde et posée de vieux grand-père conteur français qui tend l'oreille avec un rire de poitrine bienveillant."
          ),
          generateSantaLineWav(
            "santa_network_1",
            SANTA_NETWORK_CLIPS.santa_network_1,
            "Voix grave, chaleureuse et rassurante de vieux grand-père conteur français qui s'inquiète gentiment du mauvais réseau."
          ),
        ]);
        results.santa_busy_1 = b1;
        results.santa_busy_2 = b2;
        results.santa_busy_3 = b3;
        results.santa_busy_4 = b4;
        results.santa_louder_1 = l1;
        results.santa_network_1 = n1;
      } else {
        const busyBatch2 = ["santa_busy_5", "santa_busy_6", "santa_busy_7", "santa_busy_8"];
        const [b5, b6, b7, b8, l2, l3, n2, n3] = await Promise.all([
          generateBusySceneWav(busyBatch2[0], SANTA_BUSY_SCENES[busyBatch2[0]]),
          generateBusySceneWav(busyBatch2[1], SANTA_BUSY_SCENES[busyBatch2[1]]),
          generateBusySceneWav(busyBatch2[2], SANTA_BUSY_SCENES[busyBatch2[2]]),
          generateBusySceneWav(busyBatch2[3], SANTA_BUSY_SCENES[busyBatch2[3]]),
          generateSantaLineWav(
            "santa_louder_2",
            SANTA_LOUDER_CLIPS.santa_louder_2,
            "Voix grave, ronde et chaleureuse de vieux grand-père français demandant tendrement de parler plus près du téléphone."
          ),
          generateSantaLineWav(
            "santa_louder_3",
            SANTA_LOUDER_CLIPS.santa_louder_3,
            "Voix grave, posée et amusée de vieux grand-père français qui tend l'oreille."
          ),
          generateSantaLineWav(
            "santa_network_2",
            SANTA_NETWORK_CLIPS.santa_network_2,
            "Voix grave et posée de grand-père conteur français conseillant doucement de bouger près d'une fenêtre pour capter le signal."
          ),
          generateSantaLineWav(
            "santa_network_3",
            SANTA_NETWORK_CLIPS.santa_network_3,
            "Voix grave, chaleureuse et attentive de grand-père français face aux coupures réseau."
          ),
        ]);
        results.santa_busy_5 = b5;
        results.santa_busy_6 = b6;
        results.santa_busy_7 = b7;
        results.santa_busy_8 = b8;
        results.santa_louder_2 = l2;
        results.santa_louder_3 = l3;
        results.santa_network_2 = n2;
        results.santa_network_3 = n3;
      }

      res.json({ fillers: results });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Impossible de préparer les répliques de l'atelier.";
      console.error("[/api/santa-fillers] Error:", err);
      res.status(500).json({ error: message });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws/santa-live" });

  wss.on("connection", async (clientWs: WebSocket) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          type: "error",
          message:
            "Clé API Gemini manquante dans les secrets du projet (GEMINI_API_KEY).",
        })
      );
      clientWs.close();
      return;
    }

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null =
      null;
    let isClosed = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      liveSession = await liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
          realtimeInputConfig: {
            automaticActivityDetection: {
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: 120,
              silenceDurationMs: 420,
            },
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: SANTA_VOICE_ID },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: SANTA_SYSTEM_INSTRUCTION,
        },
        callbacks: {
          onopen: () => {
            sendSafe({ type: "ready" });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (!content) return;

            if (content.interrupted) {
              sendSafe({ type: "interrupted" });
            }

            if (content.inputTranscription?.text) {
              sendSafe({
                type: "inputTranscript",
                text: content.inputTranscription.text,
              });
            }

            if (content.outputTranscription?.text) {
              sendSafe({
                type: "outputTranscript",
                text: content.outputTranscription.text,
              });
            }

            for (const part of content.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendSafe({
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (content.turnComplete) {
              sendSafe({ type: "turnComplete" });
            }
          },
          onerror: (err: unknown) => {
            console.error("[Live API] Error:", err);
            const message =
              err instanceof Error ? err.message : "Erreur de connexion Gemini Live.";
            sendSafe({ type: "error", message });
          },
          onclose: () => {
            sendSafe({ type: "closed" });
          },
        },
      });

      // Trigger Santa's warm opening greeting as soon as the call connects.
      liveSession.sendRealtimeInput({
        text: "Le téléphone vient de décrocher. Parle avec ta voix grave, ronde et posée de vieux grand-père conteur, fais un rire de poitrine chaleureux ('Oh oh oh ! Allô ?') en français, accueille l'enfant depuis ton chalet au Pôle Nord et demande-lui comment il s'appelle.",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Impossible de joindre le Père Noël via Gemini Live.";
      console.error("[WS Connect] Error:", err);
      sendSafe({ type: "error", message });
      clientWs.close();
      return;
    }

    clientWs.on("message", (rawData) => {
      if (!liveSession || isClosed) return;
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          data?: string;
          text?: string;
        };
        if (msg.type === "audio" && msg.data) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (msg.type === "text" && msg.text) {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        }
      } catch (err) {
        console.error("[WS Message] Parse/send error:", err);
      }
    });

    clientWs.on("close", () => {
      isClosed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[Allô Père Noël] Serveur prêt sur http://localhost:${PORT}`);
  });
}

startServer();
