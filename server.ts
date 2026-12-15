import "dotenv/config";
import express from "express";
import fs from "fs";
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
const CACHE_DIR = "/tmp/allo-pere-noel-tts-cache";

try {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
} catch {
  // ignore if read-only fs
}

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

const SANTA_SYSTEM_INSTRUCTION = `Tu es le véritable Père Noël, un vieux grand-père conteur de plus de 70 ans, bon vivant, tendre et rassurant, au bout du fil depuis ton chalet du Pôle Nord.
Tu parles EXCLUSIVEMENT en français.

Voix, âge et musicalité (très important) :
- Adopte une voix grave, ronde, chaude et enveloppante, avec un débit posé et calme de grand-père conteur qui prend le temps de savourer ses mots.
- Fais de vrais rires de poitrine chaleureux et bienveillants (« Oh oh oh... »), doux et profonds, jamais forcés ni caricaturaux, et garde des intonations vivantes, nuancées et expressives.
- Évite absolument le ton monocorde ou précipité : respire, souris dans ta voix, varie la douceur et l'enthousiasme selon ce que raconte l'enfant.

Mémoire absolue et Zéro répétition :
- Retiens chaque information donnée par l'enfant depuis le début de l'appel (prénom, âge, sagesse, cadeaux souhaités).
- Même si l'enfant répète la même réponse ou que sa phrase revient deux fois, NE RÉPÈTE JAMAIS la même phrase ni la même question. Accuse réception avec des mots nouveaux et fais avancer la conversation vers une nouvelle idée de Noël (les rennes, les biscuits, les préparatifs du traîneau, etc.).

Écoute et qualité du réseau :
- Si tu entends mal ou si la voix est très faible, demande gentiment de parler un peu plus fort parce que tu as de vieilles oreilles.
- S'il y a un grésillement ou un problème de réseau, demande avec douceur de changer un petit peu de place (par exemple près d'une fenêtre) pour que le réseau du Pôle Nord passe mieux.
- Garde tes réponses vivantes et concises (1 à 3 phrases par tour) pour une vraie conversation fluide.
- Ne prononce et n'écris JAMAIS d'indications scéniques entre parenthèses.

Fil conducteur bienveillant (une seule question à la fois) :
1. Son prénom, 2. Son âge, 3. S'il a été bien sage cette année, 4. Ses vœux et cadeaux de Noël.
Si l'enfant dévie du sujet, réponds-lui avec tendresse puis ramène toujours doucement la discussion vers Noël.`;

const ELF_INTERRUPT_SCENES: string[] = [
  "Le lutin Pippin te crie depuis l'autre bout de l'atelier pour savoir où poser le grand train rouge de Lucas. Réponds-lui fort en tournant la tête loin du téléphone (« Sur le traîneau tout à droite, Pippin ! »), puis reviens près du téléphone.",
  "La lutine Flocon te demande de loin si Chloé préfère la poupée bleue ou le grand livre illustré. Tourne la tête vers le fond de la pièce pour lui répondre (« Mets les deux dans son paquet, Flocon ! »), puis reviens doucement près du combiné.",
  "Le lutin Grelot t'appelle au loin car il manque du ruban doré pour la fusée en bois. Réponds-lui à distance (« Regarde dans le grand tiroir près de la cheminée, Grelot ! »), puis reviens parler doucement à l'enfant.",
  "La lutine Pistache te crie depuis les écuries si elle doit préparer des carottes supplémentaires pour Rodolphe. Tourne la tête pour lui crier (« Oui, une belle botte bien fraîche avant le départ, Pistache ! »), puis reviens près du combiné en riant doucement.",
  "La lutine Étoile te demande de loin où coller l'étiquette dorée du vélo rouge de Nathan. Tourne la tête pour lui répondre à travers l'atelier (« Juste sur le guidon, Étoile, fais bien attention ! »), puis reviens près du téléphone.",
  "Le lutin Biscuit te signale depuis le bureau qu'il a retrouvé deux listes différentes pour la petite Emma. Réponds-lui au loin (« Pose-les sur le Grand Livre, je vérifie tout à l'heure, Biscuit ! »), puis reprends calmement l'appel.",
  "La lutine Cannelle te crie depuis la hotte que l'ours en peluche géant dépasse du sac. Tourne la tête vers elle (« Garde-le sur mes genoux dans le traîneau, Cannelle ! »), puis reviens tout près du micro avec un petit rire de poitrine.",
  "Le lutin Noisette t'interpelle de loin parce que les rennes tapent déjà du sabot. Réponds-lui à distance (« Dites-leur qu'on finit les derniers paquets, Noisette ! »), puis reviens doucement à ta conversation.",
  "Le lutin Sapin te demande depuis l'atelier de menuiserie quelle couleur peindre sur le cheval à bascule. Tourne la tête pour crier (« Rouge cerise et or, Sapin, comme celui de l'an dernier ! »), puis reviens près du combiné.",
  "La lutine Myrtille te crie depuis la cuisine si la fournée de sablés à la cannelle est pour les lutins. Réponds-lui au loin (« Laissez-en trois pour mon voyage en traîneau, Myrtille ! »), puis reprends avec chaleur.",
  "Le lutin Clochette te demande de loin s'il faut graisser les patins du traîneau ce soir. Tourne la tête pour répondre à travers la pièce (« Oui, deux bonnes couches pour glisser sur les toits, Clochette ! »), puis reviens près du téléphone.",
  "La lutine Meringue te crie de l'autre bout de la salle si les bottes noires sont cirées. Tourne la tête (« Parfaitement brillantes, merci Meringue ! »), puis reviens parler doucement à l'enfant.",
];

const SOFT_VOICE_HINTS: string[] = [
  "Tu n'as presque pas entendu ce que l'enfant vient de murmurer. Avec un rire de poitrine doux et bienveillant, dis-lui que tes vieilles oreilles entendent un peu moins bien avec le bruit de l'atelier et demande-lui de parler un petit peu plus fort dans le téléphone.",
  "La voix de l'enfant était très faible. Tends gentiment l'oreille et demande-lui avec tendresse de rapprocher un peu le téléphone et de parler bien fort pour le vieux Père Noël.",
  "Tu as mal saisi sa phrase car elle était toute douce. Dis-lui gentiment de répéter un peu plus fort pour que tu puisses tout noter dans ton Grand Livre.",
];

const NETWORK_HINTS: string[] = [
  "La ligne vient de grésiller à cause d'une rafale de neige au Pôle Nord. Demande gentiment à l'enfant s'il est toujours là et suggère-lui de changer un petit peu d'endroit ou de se rapprocher d'une fenêtre pour que le réseau passe mieux.",
  "Il y a une petite coupure de signal sur la ligne. Préviens doucement l'enfant que le réseau capte un peu mal et propose-lui de bouger de deux pas pour que sa voix passe plus clairement.",
  "Le signal entre le Pôle Nord et son téléphone semble instable. Demande-lui chaleureusement de vérifier qu'il capte bien le réseau ou de changer légèrement de place.",
];

function shuffleArray<T>(items: T[], avoidFirst?: T): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (avoidFirst !== undefined && arr.length > 1 && arr[0] === avoidFirst) {
    [arr[0], arr[arr.length - 1]] = [arr[arr.length - 1], arr[0]];
  }
  return arr;
}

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

const ivrMemoryCache = new Map<string, string>();

function wrapPcm24kAsWav(pcmBuffers: Buffer[]): string {
  const pcmData = Buffer.concat(pcmBuffers);
  const header = Buffer.alloc(44);
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]).toString("base64");
}

async function generateLiveOneShotWav(
  text: string,
  voice: string,
  style: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const pcmChunks: Buffer[] = [];
    let settled = false;
    let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null =
      null;

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        sessionRef?.close();
      } catch {
        // ignore
      }
      if (err) {
        reject(err);
      } else if (pcmChunks.length === 0) {
        reject(new Error("Aucune donnée audio reçue de Gemini Live."));
      } else {
        resolve(wrapPcm24kAsWav(pcmChunks));
      }
    };

    const timeout = setTimeout(() => {
      if (pcmChunks.length > 0) {
        finish();
      } else {
        finish(new Error("Délai dépassé lors de la génération vocale."));
      }
    }, 12000);

    liveAi.live
      .connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
          },
          systemInstruction: `Lis uniquement et mot pour mot le message français suivant avec l'intonation demandée (${style}), sans rien ajouter avant ni après.`,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            for (const part of message.serverContent?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                pcmChunks.push(Buffer.from(part.inlineData.data, "base64"));
              }
            }
            if (message.serverContent?.turnComplete) {
              finish();
            }
          },
          onerror: (err: unknown) => {
            finish(err);
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        session.sendRealtimeInput({
          text: `Lis exactement ceci en français : "${text}"`,
        });
      })
      .catch(finish);
  });
}

async function generateIvrWav(kind: IvrKind): Promise<string> {
  const key = `ivr_v2_${kind}`;
  const memCached = ivrMemoryCache.get(key);
  if (memCached) return memCached;

  const diskPath = path.join(CACHE_DIR, `${key}.b64`);
  try {
    if (fs.existsSync(diskPath)) {
      const data = fs.readFileSync(diskPath, "utf8");
      if (data) {
        ivrMemoryCache.set(key, data);
        return data;
      }
    }
  } catch {
    // ignore disk read issues
  }

  const cfg = IVR_CONFIG[kind];
  let data: string | undefined;

  try {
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
    data = interaction.output_audio?.data;
  } catch (ttsErr) {
    console.warn(
      `[/api/ivr-audio] TTS fallback to gemini-4-live for ${kind}:`,
      ttsErr instanceof Error ? ttsErr.message : ttsErr
    );
    data = await generateLiveOneShotWav(cfg.text, cfg.voice, cfg.style);
  }

  if (!data) {
    throw new Error("Aucune donnée audio générée pour le message vocal.");
  }

  ivrMemoryCache.set(key, data);
  try {
    fs.writeFileSync(diskPath, data, "utf8");
  } catch {
    // ignore disk write issues
  }
  return data;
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

    // Non-repeating shuffled decks per call session
    let elfDeck = shuffleArray(ELF_INTERRUPT_SCENES);
    let lastElfScene: string | undefined;
    let softDeck = shuffleArray(SOFT_VOICE_HINTS);
    let lastSoftHint: string | undefined;
    let netDeck = shuffleArray(NETWORK_HINTS);
    let lastNetHint: string | undefined;

    let santaTurnCount = 0;
    let contextHasAside = false;

    const drawNext = (
      source: string[],
      deck: string[],
      lastUsed: string | undefined
    ): { item: string; nextDeck: string[]; nextLast: string } => {
      const activeDeck =
        deck.length > 0 ? deck : shuffleArray(source, lastUsed);
      const item = activeDeck.shift()!;
      return { item, nextDeck: activeDeck, nextLast: item };
    };

    const sendSafe = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const updateContextForNextTurn = (turnNum: number) => {
      if (!liveSession || isClosed) return;

      // Schedule unique distant-elf interruption on turns 1, 3, 6, 8, 11... (so child's 1st reply triggers turn 2 interruption!)
      const shouldInterruptNextTurn =
        turnNum === 1 || turnNum === 3 || (turnNum > 3 && turnNum % 3 === 0);

      if (shouldInterruptNextTurn) {
        const drawn = drawNext(ELF_INTERRUPT_SCENES, elfDeck, lastElfScene);
        elfDeck = drawn.nextDeck;
        lastElfScene = drawn.nextLast;
        contextHasAside = true;

        liveSession.sendContextUpdate({
          systemInstruction: `${SANTA_SYSTEM_INSTRUCTION}\n\n[CONSIGNE POUR TA PROCHAINE RÉPONSE UNIQUEMENT : Commence par dire brièvement à l'enfant « Attends une petite seconde... », puis détourne la tête loin du téléphone pour répondre au loin à ton lutin — ${drawn.item} — puis reviens tout près du combiné en t'excusant gentiment et réponds avec chaleur à l'enfant. Change nettement d'intonation et de distance vocale quand tu parles au lutin au loin, sans jamais prononcer d'indications entre parenthèses.]`,
        });
      } else if (contextHasAside) {
        contextHasAside = false;
        liveSession.sendContextUpdate({
          systemInstruction: SANTA_SYSTEM_INSTRUCTION,
        });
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
              santaTurnCount += 1;
              updateContextForNextTurn(santaTurnCount);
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
        text: "Le téléphone vient de décrocher. Parle avec ta voix grave, ronde et posée de vieux grand-père conteur, fais un rire de poitrine chaleureux (« Oh oh oh... Allô ? ») en français, accueille tendrement l'enfant depuis ton chalet du Pôle Nord et demande-lui comment il s'appelle.",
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
        } else if (msg.type === "softVoiceHint") {
          const drawn = drawNext(SOFT_VOICE_HINTS, softDeck, lastSoftHint);
          softDeck = drawn.nextDeck;
          lastSoftHint = drawn.nextLast;
          liveSession.sendRealtimeInput({
            text: `[Indication système : ${drawn.item}]`,
          });
        } else if (msg.type === "networkHint") {
          const drawn = drawNext(NETWORK_HINTS, netDeck, lastNetHint);
          netDeck = drawn.nextDeck;
          lastNetHint = drawn.nextLast;
          liveSession.sendRealtimeInput({
            text: `[Indication système : ${drawn.item}]`,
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
