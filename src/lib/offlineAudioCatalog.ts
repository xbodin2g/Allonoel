import type { IvrKind } from "@/src/hooks/useSantaPhone";

export interface OfflineAudioClip {
  url: string;
  transcript: string;
}

export const OFFLINE_IVR_CATALOG: Record<IvrKind, OfflineAudioClip> = {
  welcome: {
    url: "./audio/welcome.mp3",
    transcript:
      "Bonjour et bienvenue sur la ligne magique de l'Atelier du Père Noël ! Vous êtes en relation avec notre chalet du Pôle Nord. Pour parler directement au Père Noël, appuyez dès maintenant sur la touche étoile. Sinon, découvrez nos lutins : tapez 1 pour écouter les bêtises des lutins, tapez 2 pour entendre nos vœux de Noël, ou tapez 3 pour chanter une chanson féérique avec nous.",
  },
  elf_1: {
    url: "./audio/elf_1.mp3",
    transcript:
      "Hi hi hi ! Ici Pippin, le lutin farceur ! Cette semaine à l'atelier, on a caché toutes les clochettes du traîneau dans les grandes bottes du Père Noël, et on a remplacé le sucre glace des sablés par des flocons de neige ! Le Père Noël a fait une drôle de tête, mais il a tellement ri que sa barbe blanche en tremblait ! Si tu veux lui parler en direct, appuie vite sur la touche étoile.",
  },
  elf_2: {
    url: "./audio/elf_2.mp3",
    transcript:
      "Douce magie de Noël à toi ! Ici Flocon et tous les lutins de l'atelier. Nous préparons les cadeaux avec des rubans dorés et beaucoup d'amour, tandis que les rennes s'entraînent déjà à voler parmi les étoiles. Nous te souhaitons un Noël rempli de rires, de câlins et de merveilleux souvenirs. Pour parler directement au Père Noël, appuie sur la touche étoile.",
  },
  elf_3: {
    url: "./audio/elf_3.mp3",
    transcript:
      "Youpi, chantons ensemble ! Les lutins accordent leurs petits grelots... C'est parti ! Vive le vent, vive le vent, vive le vent d'hiver, qui s'en va sifflant, soufflant dans les grands sapins verts ! Oh ! Vive le temps, vive le temps, vive le temps d'hiver, boule de neige et jour de l'an, et joyeux Noël sur terre ! Bravo ! Appuie sur la touche étoile dès que tu veux parler au Père Noël.",
  },
  not_understood: {
    url: "./audio/not_understood.mp3",
    transcript:
      "Je n'ai pas compris votre choix. Pour parler directement au Père Noël, appuyez sur la touche étoile. Sinon, tapez 1 pour écouter les bêtises des lutins, tapez 2 pour nos vœux de Noël, ou tapez 3 pour chanter une chanson féérique.",
  },
  goodbye: {
    url: "./audio/goodbye.mp3",
    transcript:
      "Merci d'avoir appelé l'Atelier du Père Noël ! Tous les lutins vous souhaitent un merveilleux Noël rempli de magie. Au revoir et à très bientôt !",
  },
};

export const OFFLINE_SANTA_CLIPS = {
  greeting: {
    url: "./audio/santa_greeting.mp3",
    transcript:
      "Oh oh oh... Allô, bonjour ! Je vois que tu appelles des assurances Guemas ! J'ai bien connu Monsieur Guemas, je lui ai déjà livré plein de cadeaux ! Bienvenue depuis mon petit chalet du Pôle Nord. Dis-moi, quel est ton prénom ?",
  },
  afterName: [
    {
      url: "./audio/santa_after_name_1.mp3",
      transcript:
        "Oh oh oh, enchanté ! Quel joli prénom ! Attends une petite seconde... Sur le traîneau tout à droite, Pippin, pas dans mes bottes ! Oh pardon, c'était mon lutin farceur au fond de l'atelier. Dis-moi, quel âge as-tu cette année ?",
    },
    {
      url: "./audio/santa_after_name_2.mp3",
      transcript:
        "Oh oh oh, comme je suis heureux d'entendre ta voix ! Une toute petite seconde... Oui, une belle botte de carottes bien fraîche pour Rodolphe, Pistache ! Pardon, mes lutins préparent déjà les rennes. Et dis-moi, quel âge as-tu ?",
    },
  ],
  afterAge: {
    url: "./audio/santa_after_age.mp3",
    transcript:
      "Oh oh oh ! Comme le temps passe vite ! J'inscris tout cela dans mon Grand Livre doré... Et dis-moi avec ta petite voix sincère : est-ce que tu as été bien sage cette année ?",
  },
  afterSage: [
    {
      url: "./audio/santa_after_sage_1.mp3",
      transcript:
        "Oh oh oh, ça me fait tellement chaud au cœur d'entendre ça ! Attends une petite seconde... Regarde dans le grand tiroir près de la cheminée, Grelot ! Voilà, excuse-moi. Dis au vieux Père Noël : quel beau cadeau te ferait le plus plaisir sous le sapin ?",
    },
    {
      url: "./audio/santa_after_sage_2.mp3",
      transcript:
        "Merveilleux ! Tu mérites une belle étoile dorée dans mon Grand Livre ! Attends une seconde... Mets les deux paquets dans la hotte rouge, Flocon ! Oh oh oh, ils n'arrêtent pas ce soir ! Dis-moi, quel cadeau souhaites-tu pour Noël ?",
    },
  ],
  afterGift: {
    url: "./audio/santa_after_gift.mp3",
    transcript:
      "Oh oh oh, quelle magnifique idée de cadeau ! Je le note tout de suite avec ma plume magique dans mon Grand Livre pour que les lutins le préparent avec grand soin ! Avant que je reparte nourrir mes rennes, veux-tu que je te raconte une courte histoire de Noël ?",
  },
  stories: [
    {
      url: "./audio/santa_story_1.mp3",
      transcript:
        "Avec grand plaisir ! Ferme un instant les yeux... Hier soir, une petite étoile timide s'était perdue dans la tempête de neige, alors Rodolphe a allumé son nez rouge tout brillant pour lui montrer le chemin du sapin. Depuis, elle veille tout en haut de l'arbre ! Oh oh oh... Il est temps pour moi d'atteler le traîneau. Joyeux Noël ! Au revoir !",
    },
    {
      url: "./audio/santa_story_2.mp3",
      transcript:
        "Écoute bien cette petite histoire du Pôle Nord ! Ce matin, un petit écureuil malicieux s'était glissé dans mon atelier pour goûter aux sablés à la cannelle, et il a aidé les lutins à nouer les rubans dorés avec sa jolie queue en panache ! Oh oh oh... Je dois maintenant retourner auprès de mes rennes. Joyeux Noël ! Au revoir !",
    },
  ],
  noStoryBye: {
    url: "./audio/santa_no_story_bye.mp3",
    transcript:
      "Oh oh oh, je comprends bien ! Je garde précieusement ta liste dans ma hotte magique. Passe un merveilleux Noël rempli de rires et de câlins ! Au revoir et à très bientôt !",
  },
  louder: {
    url: "./audio/santa_louder_1.mp3",
    transcript:
      "Oh oh oh... Tes petits mots étaient tout doux et mes vieilles oreilles entendent moins bien avec le bruit des lutins ! Parle un tout petit peu plus fort dans le téléphone pour le Père Noël !",
  },
  stillThere: {
    url: "./audio/santa_still_there.mp3",
    transcript:
      "Allô ? Es-tu toujours là ? Approche-toi un petit peu du téléphone pour que j'entende bien ta jolie voix !",
  },
} as const;

export function hasStoryNoIntent(text: string): boolean {
  return /\b(non|pas d'histoire|pas envie|non merci|pas besoin|ça va|ca va)\b/i.test(
    text
  );
}
