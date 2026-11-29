# Guide des fonctions IA de Textus

Textus intègre une IA conçue pour l'écriture, Textus AI : complétion, vérification grammaticale et conversations qui lisent et révisent votre document. Ce guide explique comment connecter un service, présente les fonctions IA et montre comment faire de Textus AI votre propre assistant d'écriture grâce au dossier, au profil de style, à la bibliothèque, aux instructions d'écriture et aux compétences.

## Connecter un service

Tout ce qui touche à l'IA se trouve dans **Réglages › Textus AI**, sur cinq pages : **Modèles**, **Conversation et écriture**, **Mémoire et projets**, **Compétences** et **Outils externes**. **Modèles** commence par l'interrupteur **Textus AI** : désactivé, toutes ces pages restent visibles mais estompées, et rien n'est envoyé.

1. Sur **Modèles**, dans la liste **Fournisseurs** en bas, choisissez le service. Connectez-vous à votre compte (**Compte**) ou collez une clé (**Clé API**), selon ce que ce service propose. Les services configurés viennent en premier, chacun marqué **Connecté** ou **Clé enregistrée** ; une fois un service connecté, **Utiliser pour la conversation** le propose à la conversation.
2. Pour un serveur à vous (tout serveur compatible avec OpenAI : modèles locaux, relais, proxys), choisissez **Ajouter un serveur personnalisé** en bas de la liste, donnez-lui un nom, saisissez l'URL de base, une clé si le serveur en demande une et le nom du modèle, puis enregistrez. Vous pouvez en ajouter plusieurs : chacun apparaît sous son nom, ici et partout où vous choisissez un modèle.
3. Sur **Modèles**, sous **Modèles utilisés**, la ligne **Conversation** prend le fournisseur et le modèle, la ligne **Aide à l'écriture** le fournisseur (**Comme la conversation** par défaut) et le modèle pour la complétion et la grammaire, et **Images** le service d'images. Une ligne dont le service n'est pas connecté propose **Connecter…**, qui le sélectionne dans la liste **Fournisseurs** plus bas.

La connexion à un compte se fait dans votre navigateur. La prise en charge des images, de la recherche web et des modifications du document dépend du service et du modèle choisis.

La liste de modèles intégrée ne contient que les modèles par défaut de chaque fournisseur (pour Anthropic : Claude Sonnet 5.5 pour la discussion, Claude Haiku 5.5 pour la complétion et la grammaire). Sous **Modèles** d'un fournisseur, appuyez sur **Récupérer les modèles** pour charger sa liste actuelle et y choisir n'importe quel modèle.

Pour **Doubao (Volcengine)**, créez la clé d'API dans la [console Volcengine Ark](https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey) et, dans cette même console, activez les modèles que vous voulez utiliser : Ark refuse les requêtes vers un modèle que votre compte n'a pas activé.

Les raccourcis ci-dessous suivent la notation de macOS ; sous Windows et Linux, remplacez Cmd par Ctrl et Option par Alt. Si vous avez modifié un raccourci, **Réglages › Raccourcis** indique celui qui est en vigueur.

## Au quotidien

Les cinq usages les plus courants, à commencer par la conversation.

### Conversations

Les conversations s'ouvrent en **onglets**. Cliquez sur le bouton **Textus AI** (les étincelles) à l'extrémité droite de la barre de la fenêtre, appuyez sur <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> ou choisissez **Présentation › Textus AI** : l'IA s'ouvre dans un îlot à part, à droite. Ses onglets sont des onglets comme les autres : faites-en glisser un à côté d'un document, dans un autre îlot, ou hors de la fenêtre pour lui donner la sienne.

- **Par dossier** : les conversations appartiennent au dossier où vous travaillez, pas à un document. Chaque conversation ouverte est un onglet ; celle au premier plan est celle à qui vous parlez, au sujet du document au premier plan. Une conversation fermée reste dans l'historique.
- **Nouvelle conversation** : faites un clic droit sur la page vide d'un onglet IA et choisissez **Nouvelle conversation** (s'il reste des modifications en attente, une confirmation est d'abord demandée). **Mémoire** se trouve dans le même menu.
- **Historique** : l'horloge en haut à droite d'un onglet IA liste les conversations passées, groupées par dossier, avec **Rechercher dans les conversations** en haut pour retrouver celles où certains mots ont été dits. Cliquez sur l'une d'elles pour la rouvrir. Quand vous faites référence à une conversation antérieure, Textus AI les parcourt aussi. **Réglages › Confidentialité et données** permet de ne plus enregistrer les conversations.
- **Mode et modèle** : un bouton parmi les commandes de la zone de saisie indique les deux, « Général · modèle ». **Général** travaille sur le document : il rédige du texte nouveau (une suite, un paragraphe ou une section) et modifie le texte existant (réécrire, traduire, couper). Avec du texte sélectionné, un changement de ce texte le remplace, et du texte nouveau va après lui. **Relire** répond, discute et laisse des commentaires sans rien modifier. **Recherche** prend un sujet, l'étudie et en tire un texte (voir **Recherche** plus bas). La liste contient aussi tous les modèles des services que vous avez configurés, et les **Agents** que vous avez ajoutés (voir **Agents externes**). Une nouvelle conversation commence en Relire ; ensuite, la zone de saisie garde le dernier mode choisi.
- **Mentions @** : tapez `@` dans la zone de saisie pour choisir un fichier texte du dossier ; il est joint au message.
- **Pièces jointes** : le bouton **+**, à gauche de la zone de saisie, joint au message un ou plusieurs fichiers : un PDF, un document Word, une présentation PowerPoint, une feuille de calcul, un livre EPUB, un fichier RTF ou HTML, n'importe quel fichier texte ou de code, une archive zip ou une image (PNG, JPEG, GIF, WebP, BMP, TIFF et, sur Mac, HEIC et AVIF). Chaque fichier est copié dans le dossier temporaire propre à la conversation, jamais dans vos dossiers, où Textus AI peut le relire en entier. Les documents sont convertis en texte sur votre appareil et voyagent dans le message ; un long document n'est envoyé qu'en partie, sa pastille affiche « (tronqué) » et Textus AI lit le reste quand il en a besoin. Une archive zip y est décompressée et ses fichiers sont listés. Les images sont converties dans un format que tout service sait lire, réduites quand elles sont très grandes, puis envoyées telles quelles aux fournisseurs capables de les voir (les autres le signalent d'emblée au lieu de les ignorer en silence).
- **Recherche web** : le bouton loupe à côté de la zone de saisie permet à Textus AI de chercher sur le web quand une demande l'exige ; voir **Recherche web** plus bas.
- **Réflexion approfondie** : le bouton à côté de la recherche web (l'ampoule) demande au modèle de bien réfléchir avant de répondre — plus lent et plus cher, pour les questions difficiles et les grosses réécritures. Il reste activé, d'un document à l'autre, jusqu'à ce que vous appuyiez de nouveau dessus. Pendant que le modèle réfléchit, l'onglet affiche « Réflexion · 8 secondes », puis « A réfléchi 12 secondes », sur lequel vous pouvez cliquer pour lire le raisonnement quand le fournisseur le partage. Le bouton n'apparaît qu'avec les modèles capables de réfléchir davantage ; Question rapide demande toujours une réponse rapide.
- **Erreurs** : quand une requête échoue, Textus indique dans votre langue le type de problème et la marche à suivre (vérifier la clé, recharger un solde épuisé, patienter un instant, choisir un autre modèle), au-dessus du message du fournisseur, dans la discussion comme pour la complétion et la vérification grammaticale.
- **Longs documents** : quand vous lui demandez de traduire ou de réécrire un long document chapitre par chapitre, Textus AI confie chaque chapitre à un assistant à lui, avec une liste commune de la façon d'écrire les noms et les termes récurrents, et tout le document change d'un coup.

### Modifications de vos documents

**Réglages › Textus AI › Conversation et écriture › Comment Textus AI révise les fichiers** décide de la façon dont les changements de Textus AI arrivent dans votre texte :

- **En révisions à relire** (par défaut) : chaque changement est une révision affichée là où il s'appliquerait, et rien n'est définitif tant que vous ne l'avez pas accepté.
- **Écrites directement** : les changements sont écrits à mesure qu'ils arrivent. Ils restent marqués, pour que vous voyiez ce qui a changé, et chaque réponse peut être annulée.

Un texte de Recherche est écrit directement dans tous les cas. <kbd>Cmd</kbd>+<kbd>Z</kbd> annule une modification acceptée en une seule fois.

**L'aspect des révisions** : **Affichage des révisions** (Conversation et écriture, ou le bouton en forme d'œil dans la barre de révision) propose trois vues :
- **Résultat seul, original dans la marge** (par défaut) ;
- **Original dans le texte, modifications dans la marge** ;
- **Tout dans le texte** : le texte supprimé barré, le nouveau texte en vert.

Le nouveau texte est toujours affiché dans le texte. Sans place pour une marge (fenêtre étroite, barre latérale et IA ouvertes), les vues avec marge attendent et le texte montre tout.

- **La barre de révision** : une seule barre en bas du document rassemble tout ce qui y attend, modifications comme notes. Parcourez-les avec ‹ › (ou <kbd>F7</kbd> / <kbd>Shift</kbd>+<kbd>F7</kbd>), **Accepter** ou **Refuser** chacune, ou **Tout accepter** / **Tout refuser**. Chaque phrase modifiée a aussi ✓ / ✕ dans le texte ; n'en prenez que certaines et la barre indique « Accepter 2 sur 5 ». Au clavier : <kbd>Cmd</kbd>+<kbd>Return</kbd> accepte ; avec le curseur sur une modification, <kbd>Cmd</kbd>+<kbd>Delete</kbd> la refuse.
- **Raisons** : chaque carte de proposition dans la conversation indique pourquoi Textus AI a fait ce changement.
- **Au curseur** : si rien n'est sélectionné, Textus AI sait où se trouve votre curseur ; « écris une transition ici » l'insère exactement à cet endroit.
- **Des commentaires plutôt que des modifications** : demandez une relecture (« quels sont les points faibles ? ») et Textus AI épingle des commentaires à des passages sans les modifier. Chaque carte de commentaire propose **Afficher dans le document**, qui sélectionne le passage concerné.
- **Vos propres notes** : sélectionnez quelques mots, faites un clic droit et choisissez **Ajouter une note** : votre note va dans la marge à côté de celles de Textus AI, marquée Moi. Les notes sont gardées à côté des données de Textus, pas dans votre Markdown.
- **Suivre mes modifications** (menu Présentation) : tant que c'est activé, vos propres modifications apparaissent aussi comme des changements (ce que vous avez supprimé barré, ce que vous avez ajouté marqué), chacune avec une carte dans la marge, marquée Moi, pour l'accepter ou la refuser. Le fichier garde l'original, avec seulement les modifications acceptées ; celles qui restent à décider sont gardées à côté, dans le dossier `.textus`, comme celles de Textus AI, et reviennent à la prochaine ouverture : partagez le dossier et elles suivent.

**Les autres fichiers du dossier** : Textus AI peut modifier des fichiers que vous n'avez pas ouverts.

- **En révisions à relire** : un changement d'un tel fichier y attend sous forme de révisions. Elles apparaissent dans le texte quand vous l'ouvrez, à accepter ou refuser comme ci-dessus. L'arborescence et l'onglet du fichier le signalent : « 3 à relire ».
- **Un nouveau fichier qu'il crée** attend que vous le gardiez : **Garder**, ou **Jeter** (il part à la corbeille).
- **Écrites directement** : le changement est écrit tout de suite, et le texte d'avant est conservé pour pouvoir l'annuler.
- **La carte de la réponse** liste les fichiers qu'elle a touchés, avec **Annuler**, **Appliquer**, **Garder** et **Jeter**. Un fichier que vous avez modifié entre-temps garde son changement à part, marqué « Modifié depuis » ; **Ignorer** le laisse tomber.

### Complétion

Pendant que vous tapez, une suite grisée apparaît au curseur : appuyez sur <kbd>Tab</kbd> pour l'accepter, ou sur <kbd>Cmd</kbd>+<kbd>→</kbd> pour n'accepter que le mot suivant et garder le reste en suggestion. <kbd>Esc</kbd> la fait disparaître. Aucune quantité minimale de texte n'est requise : la complétion fonctionne dès la première phrase d'un document.

Pour en demander une explicitement, utilisez <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> ou le menu contextuel (le curseur doit se trouver à la fin d'un paragraphe) : vous obtenez une suite plus longue, avec jusqu'à trois variantes, que <kbd>Option</kbd>+<kbd>[</kbd> / <kbd>Option</kbd>+<kbd>]</kbd> font défiler.

Sous **Réglages › Textus AI › Conversation et écriture › Aide à l'écriture**, vous pouvez activer ou désactiver la complétion et choisir le **Ton de la complétion** (Adapté au document / Soutenu / Décontracté / Académique / Concis). Lorsque le document appartient à un dossier doté d'un profil de style ou d'une bibliothèque (voir **Personnaliser Textus AI** plus bas), la complétion en tient compte aussi.

### Vérification grammaticale

Les problèmes possibles sont soulignés. Survolez-en un, ou placez le curseur dedans, pour voir l'explication ; **Appliquer** (ou <kbd>Option</kbd>+<kbd>Enter</kbd> avec le curseur dessus) applique la correction, **Ignorer** la fait disparaître. <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> vérifie immédiatement le paragraphe en cours. **Niveau de vérification** (Conversation et écriture › Aide à l'écriture) règle la quantité de remarques.

### Question rapide

Appuyez sur <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> (ou faites un clic droit > **Demander à l'IA…**) pour ouvrir une petite barre de discussion juste sous le paragraphe où vous êtes. Elle s'insère dans le document et repousse le texte qui suit au lieu de le recouvrir. Si du texte était sélectionné à l'ouverture, la sélection est incluse. Question rapide s'ouvre en mode **Général**, car on l'ouvre le plus souvent sur un passage pour le changer (« raccourcis ce passage ») ; Relire est à un clic, dans le sélecteur de mode.

- **Le raccourci, une deuxième fois** : appuyer sur <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> quand la barre est ouverte place le curseur dans sa zone de saisie ; appuyer encore une fois depuis la zone de saisie la ferme. <kbd>Esc</kbd>, n'importe où dans la barre, la ferme aussi, et le curseur revient dans le document. S'il reste des modifications en attente, la fermeture (ou une nouvelle conversation) demande d'abord confirmation.
- Question rapide garde sa propre conversation, courte, distincte de celles des onglets IA et non enregistrée dans l'historique. **Continuer dans la conversation complète** (le bouton dans son coin) transmet l'échange à un onglet IA, où il se poursuit et est enregistré.

## Personnaliser Textus AI

Textus AI apprend à vous connaître, vous et votre travail, à partir de quelques fichiers Markdown ordinaires, et non de réglages cachés. Chacun a un seul rôle :

| Concept | Ce que c'est | Où il se trouve |
| --- | --- | --- |
| **Dossier** | Le dossier où Textus AI travaille et qu'il peut lire | Le dossier que vous ouvrez dans la barre latérale, ou un dossier que vous choisissez |
| **Profil de style** | Votre façon d'écrire | `.textus/style.md` |
| **Bibliothèque** | Les faits sur les personnes, les lieux et les termes | `.textus/library/` |
| **Instructions d'écriture** | Des règles permanentes pour chaque conversation | `agent.md`, global et par dossier |
| **Mémoire** | Ce que Textus AI retient de vos conversations | `memory/` dans le dossier de configuration globale, et à côté `projects/<folder>/memory/` pour chaque dossier |
| **Compétences** | Des instructions réutilisables, appelées avec `/name` | `skills/`, global et par dossier |
| **Dossier de configuration globale** | Ce qui s'applique à tous les documents | Le dossier des réglages de l'application |

Ci-dessous, « conversations » désigne les onglets IA et Question rapide. Voici un dossier complet en un coup d'œil :

```
mon-roman/               ← le dossier
├── chapitre-1.md        ← le document que vous modifiez
├── notes/
│   └── chronologie.md   ← documentation que Textus AI peut lire
└── .textus/              ← les réglages propres au dossier
    ├── style.md         ← le profil de style
    ├── agent.md         ← les instructions d'écriture de ce dossier
    ├── library/
    │   ├── lin-wan.md   ← une fiche par personnage, lieu ou terme
    │   └── harbour-city.md
    └── skills/
        └── peaufiner.md ← une compétence par fichier
```

Le menu du dossier crée `.textus/` et ses fichiers pour vous la première fois que vous les demandez ; seules les compétences du dossier s'ajoutent à la main. Dans tous ces fichiers, le texte placé dans des commentaires `<!-- -->` est une note pour vous-même et n'est jamais envoyé.

### Le dossier

**Le dossier est celui dans lequel Textus AI travaille.** C'est le dossier que vous ouvrez dans la barre latérale (**Fichier › Ouvrir un dossier…**), ou un dossier que vous choisissez ; à défaut, le dossier le plus proche au-dessus du document qui contient un dossier `.textus/`, si bien qu'un chapitre dans `novel/part-1/` appartient à `novel/`. Un document que vous ouvrez seul n'a pas de dossier : Textus AI ne lit alors que le document et les fichiers que vous joignez, si bien qu'un fichier dans Téléchargements ou sur le Bureau ne lui ouvre jamais tout ce dossier.

- Textus AI peut lister, trouver par leur nom, lire et fouiller les fichiers qu'il contient pour retrouver les scènes précédentes d'un personnage, un terme ou vos notes : les fichiers texte (Markdown, texte brut et formats similaires) jusqu'à 16 Mo, qu'il lit par parties quand ils sont longs, et le texte des fichiers PDF, Word, PowerPoint, EPUB, RTF et des feuilles de calcul. Avec un fournisseur capable de voir les images, il regarde aussi les images PNG, JPEG, GIF et WebP du dossier, jusqu'à 6 Mo chacune. Les fichiers et dossiers cachés, ce qu'un fichier `.gitignore` ou `.ignore` exclut (comme dans la recherche de fichiers de la barre latérale), les dossiers de compilation et de dépendances (comme `node_modules`) et les PDF numérisés sans couche de texte sont ignorés.
- Taper `@` dans la zone de saisie de la discussion joint l'un de ses fichiers à votre message.
- Son dossier `.textus/` contient le profil de style, la bibliothèque, les instructions d'écriture et les compétences du dossier.

Faites un clic droit sur la page vide d'un onglet IA et choisissez **Mémoire** : sa première ligne affiche le nom du dossier ; cliquez dessus pour ouvrir le **menu du dossier**. Si votre documentation ne se trouve pas à côté du brouillon, utilisez **Choisir le dossier du projet…** dans ce menu (ou **Réglages › Textus AI › Mémoire et projets › Dossier du projet**). Le dossier choisi sert pour tous les documents, brouillons non enregistrés compris, jusqu'à ce que vous choisissiez **Utiliser le dossier de la barre latérale** ; sans dossier choisi, l'IA prend celui ouvert dans la barre latérale.

> [!TIP]
> Votre brouillon est dans `thèse/brouillons/` et vos notes d'entretien dans `thèse/recherche/` ? Choisissez `thèse/` comme dossier : Textus AI pourra lire `recherche/entretiens.md` pendant que vous travaillez sur `brouillons/chapitre-2.md`.

Tout ce que Textus AI lit doit se trouver dans le dossier : `..`, les chemins absolus et les liens qui pointent vers l'extérieur sont refusés. Sans dossier ouvert ou choisi, il n'y a pas de dossier, et un dossier trop vaste (votre dossier personnel ou un disque entier) est refusé. Ce que Textus AI produit en travaillant (notes de recherche, brouillons en cours) va dans les dossiers propres à Textus ou dans le dossier temporaire du système, pas dans le vôtre.

### Le profil de style — « Apprendre mon style »

**Le profil de style décrit votre façon d'écrire**, pour que les suites et les modifications vous ressemblent : voix et ton, rythme des phrases, choix des mots, ponctuation, ce que vous ne faites jamais. Textus AI le suit dans les conversations, et la complétion le suit pendant que vous tapez, dans tous les documents du dossier. C'est le fichier `.textus/style.md`.

Il y a deux façons d'en créer un, toutes deux dans le menu du dossier :

- **Apprendre mon style à partir d'exemples…** : choisissez quelques fichiers que vous avez écrits (jusqu'à huit). Textus AI les étudie et rédige un profil (voix et ton, phrases et rythme, choix des mots, ponctuation, structure, ce que vous ne faites jamais, et quelques courtes citations en guise d'exemples), puis l'ouvre dans un nouvel onglet. Lisez-le, corrigez-le, complétez-le : il vous appartient. Un nouvel apprentissage conserve le profil précédent sous le nom `style.previous.md`.
- **Créer un profil de style** : partez d'un plan vide et rédigez-le vous-même.

Une fois le profil créé, **Ouvrir le profil de style**, dans le menu du dossier (ou la ligne du style dans Mémoire), l'ouvre.

```markdown
# Profil de style

## Phrases et rythme
- Phrases courtes, rarement plus de 15 mots.
- Ouvre un paragraphe sur une scène concrète, puis passe à l'idée.

## À proscrire
- Pas de points d'exclamation. Jamais « soudain ».
```

Des points concrets et vérifiables fonctionnent mieux que des adjectifs : « phrases courtes, rarement plus de 15 mots » plutôt que « concis ». Tenez-vous-en à une ou deux pages ; seuls les 6 000 premiers caractères sont utilisés. Le **Ton de la complétion** des réglages s'applique aussi : laissez-le sur *Adapté au document* si votre profil de style décrit déjà votre voix.

### La bibliothèque

**La bibliothèque contient les faits qui doivent rester cohérents** : un fichier Markdown par personnage, lieu ou terme, dans `.textus/library/`. **Nouvelle fiche de bibliothèque…**, dans le menu du dossier, demande un nom et ouvre la nouvelle fiche ; Mémoire les liste toutes.

```markdown
---
name: Lin Wan
aliases: [Wan, Mme Lin]
include: detected
---

Protagoniste, 32 ans, professeure de chinois dans un collège de Harbour City.
Gauchère. Ne parle jamais de son frère.
```

Vous n'avez pas à joindre les fiches vous-même. Une fiche avec `include: detected` (la valeur par défaut) est transmise à Textus AI dès que son nom ou l'un de ses alias apparaît : dans votre message ou dans le document pendant une conversation, dans le texte autour du curseur pendant la complétion. `always` l'envoie avec chaque requête ; `never` l'écarte. Les fiches qui ne sont pas mentionnées ne coûtent rien : la bibliothèque peut grandir autant que votre projet l'exige.

### Instructions d'écriture (agent.md)

**Les instructions d'écriture sont des règles permanentes envoyées avec chaque conversation** : ce qu'est le dossier, dans quelle langue répondre, l'orthographe et les termes, ce que Textus AI doit toujours faire ou ne jamais faire. Elles se trouvent dans des fichiers nommés `agent.md`, à deux niveaux :

- **Global**, pour tous les documents : **Réglages › Textus AI › Mémoire et projets › Instructions d'écriture (agent.md) › Modifier agent.md**.
- **Dossier**, pour les documents d'un dossier : `.textus/agent.md`, que l'on ouvre avec **Modifier les instructions d'écriture du dossier** dans le menu du dossier.

Les deux s'ouvrent dans un onglet et commencent par un court mode d'emploi en commentaires. Quand les deux existent, Textus AI reçoit les deux (d'abord les instructions globales, puis celles du dossier) et, en cas de contradiction, celles du dossier l'emportent.

```markdown
Le livre est un roman policier situé dans le Shanghai des années 1930, raconté par Lin Wan à la première personne.
Toujours répondre en français, même si le roman est en chinois.
Écrire « Harbour City », jamais « Harbor City ».
```

Les instructions d'écriture ne s'appliquent qu'aux conversations. La complétion ne les lit pas ; elle suit le profil de style et la bibliothèque.

### Ce que Textus AI retient

**Textus AI retient ce que vous lui demandez et votre façon d'écrire**, sans que vous ayez à écrire de fichier. Quand vous lui dites une chose qui doit valoir au-delà d'une seule demande (« toujours l'orthographe rectifiée », « pas de tiret cadratin », une correction que vous avez dû faire deux fois) ou un fait sur votre œuvre, comme l'identité d'un personnage, il la retient et la suit dans les conversations suivantes. À chaque fois, une ligne sous sa réponse indique ce qu'il a retenu et où : **Annuler** le retire, et **Rendre global** ou **Pour ce dossier seulement** le déplace.

- **Ce dossier** : ce qui concerne cette œuvre, dans `projects/<folder>/memory/` du dossier de configuration globale (Textus le garde là, pas dans votre dossier) ; les faits sur les personnes, les lieux et les termes vont dans la bibliothèque.
- **Pour tous les dossiers** : vos habitudes générales, dans `memory/` du dossier de configuration globale. Sans dossier, tout va ici.

**Mémoire** (clic droit sur la page d'un onglet IA › Mémoire) liste le tout, avec le moment et la conversation où chaque élément a été retenu : **Modifier** l'ouvre, **Supprimer** l'efface. De temps en temps, Textus AI range sa mémoire : il fusionne les souvenirs qui disent la même chose et abandonne une règle qu'une plus récente a rendue caduque ; ce qu'il a abandonné se trouve sous **Oublié récemment**, d'où vous pouvez le récupérer. Vos propres instructions d'écriture l'emportent en cas de désaccord, et Textus AI ne modifie jamais votre `agent.md` ni votre profil de style. Quand il y a trop de souvenirs à envoyer, les plus anciens sont laissés de côté et Mémoire le signale. L'interrupteur **Mémoire** (Réglages › Textus AI › Mémoire et projets) désactive cette fonction.

**Il apprend aussi de vos choix de révision.** Quand vous refusez plusieurs fois le même genre de modification — des 「」 changés en “”, un mot remplacé par un autre, des phrases coupées, une virgule d'Oxford ajoutée —, Textus AI propose, une fois la relecture terminée, de le retenir comme exigence : **Retenir** l'enregistre sous **Mémoire**, **Pas maintenant** attend d'en voir davantage et **Ne plus demander** cesse de poser la question pour ce genre. Il ne demande qu'une fois par jour au plus, et rien n'est enregistré sans votre clic, y compris quand la mémoire est désactivée. Ce qu'il compte n'est qu'une courte note des genres de modification acceptés ou refusés, gardée sur cet ordinateur à côté de vos souvenirs et jamais envoyée.

### Compétences (/name)

**Une compétence est un ensemble d'instructions réutilisable, doté d'un nom** (« peaufiner », « plan », « vérifier les citations ») et rangé dans un seul fichier Markdown : un nom et une description d'une ligne en haut, les instructions complètes en dessous.

```markdown
---
name: peaufiner
description: Resserrer le passage sélectionné sans en changer le sens
---

Peaufine le texte donné phrase par phrase : supprime les mots superflus,
coupe les phrases trop longues, et garde le sens et la voix d'origine.
Ne renvoie que le texte peaufiné.
```

Il y a deux façons d'utiliser une compétence :

1. **L'appeler** : tapez `/` dans la zone de saisie de la discussion et choisissez-la dans le menu, ou tapez son nom suivi de votre demande, par exemple `/peaufiner reprends ce passage`.
2. **Demander simplement** (fournisseurs compatibles avec les appels d'outils uniquement) : Textus AI connaît le nom et la description de chaque compétence ; quand votre demande correspond à l'une d'elles, il charge ses instructions complètes et les suit de lui-même.

Quand ce que vous avez demandé était une démarche à vous, des étapes que vous voudrez refaire, Textus AI propose sous sa réponse de la garder comme compétence, pour tous les documents ou pour ce dossier seulement. Rien n'est enregistré si vous ne le choisissez pas.

Les compétences existent aux deux mêmes niveaux que les instructions d'écriture : les compétences globales dans le dossier `skills/` du dossier de configuration globale (**Importer une compétence…**, dans **Mes compétences**, sur **Réglages › Textus AI › Compétences**, y copie un fichier de compétence), les compétences du dossier dans `.textus/skills/` (un dossier caché : dans le Finder de macOS, <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> l'affiche). Une compétence du dossier qui porte le même nom qu'une compétence globale la remplace.

### Compétences intégrées

Textus propose quatre compétences. **Relire et corriger**, dans Relire, vérifie l'orthographe, la grammaire, la ponctuation et les nombres selon les normes de la langue du texte. **Créer un thème**, **Créer une extension** et **Créer une compétence** font un thème pour l'éditeur, une petite extension ou une compétence à vous d'après votre description, dans un onglet à part : **Créer votre thème** se trouve sur la page **Réglages › Apparence › Thèmes**, **Créer votre plugin** dans le menu **⋯** du panneau Extensions. D'autres compétences — développer, resserrer, traduire, résumer, vérifier la cohérence, courriel, compte rendu et d'autres — se trouvent sous **Disponibles**, à la fin de **Réglages › Textus AI › Compétences**. Tapez `/` et choisissez-en une, ou tapez son nom dans n'importe quelle langue de l'application : `/proofread`, `/校对` et `/校正` appellent la même compétence. Textus AI choisit aussi une compétence de lui-même quand votre demande s'y prête. **Créer un thème** met le CSS du thème dans la réponse : **Utiliser ce thème**, en dessous, l'installe ; sinon, enregistrez-le dans un fichier .css et ajoutez-le avec **Thèmes installés › ⋯ › Importer du CSS…** dans **Réglages › Apparence › Thèmes**.

Les compétences intégrées ouvrent **Réglages › Textus AI › Compétences**, toujours actives. **Personnaliser…** copie une compétence dans le dossier `skills/` du dossier de configuration globale et ouvre la copie, pour que vous en modifiiez les instructions ; c'est ensuite votre copie qui s'exécute. **Réinitialiser** supprime la copie et rétablit la version intégrée. En dessous viennent les compétences que vous avez ajoutées. Chacune indique les modes où elle fonctionne (cliquez dessus pour les changer), et son interrupteur la désactive pour l'instant ; ses modes sont gardés pour quand vous la réactivez. Une compétence à vous qui porte le nom d'une compétence intégrée la remplace.

### Conventions d'écriture

**Conventions d'écriture** (Réglages › Textus AI › Conversation et écriture › Aide à l'écriture) détermine les règles de ponctuation, d'espacement et d'écriture des nombres que suivent Textus AI et la vérification grammaticale. **Automatique** applique la norme nationale quand la langue en a une (GB/T pour le chinois simplifié, JTF pour le japonais, par exemple) ; sinon, il suit l'usage le plus fréquent dans votre document et ne signale que les incohérences. Choisissez un profil, comme **Fiction** pour le chinois simplifié ou **GOV.UK** pour l'anglais britannique, et les documents dans cette langue s'y conforment.

Un dossier peut choisir le sien : ajoutez une ligne `conventions:` entre les deux lignes `---` en tête de son profil de style (`.textus/style.md`). Pour les documents de ce dossier, elle l'emporte sur le réglage.

```markdown
---
conventions: zh-Hans-CN/fiction, en-GB/govuk
---
```

### Le dossier de configuration globale

**Le dossier de configuration globale contient ce qui s'applique à tous les documents** : votre `agent.md` global et vos compétences globales. Il appartient à l'application, pas à un dossier ; **Réglages › Textus AI › Mémoire et projets › Dossier de configuration globale › Afficher** l'affiche.

```
agent/                ← le dossier de configuration globale
├── agent.md          ← les instructions d'écriture globales
└── skills/
    └── plan.md       ← une compétence globale
```

Il n'existe ni profil de style ni bibliothèque globaux : ils décrivent un ensemble de textes précis, et appartiennent donc à un dossier.

### Ce qui s'applique, et quand

| | Conversations | Complétion | Vérification grammaticale |
| --- | :---: | :---: | :---: |
| Fichiers du dossier (lecture, recherche, `@`) | ✓ | | |
| Profil de style | ✓ | ✓ | |
| Fiches de la bibliothèque mentionnées | ✓ | ✓ | |
| Instructions d'écriture | ✓ | | |
| Ce que Textus AI a retenu | ✓ | | |
| Compétences | ✓ | | |
| Ton de la complétion (réglages) | | ✓ | |

- **D'abord le global, puis le dossier.** Les instructions d'écriture des deux niveaux sont envoyées, celles du dossier en dernier, et celles du dossier l'emportent en cas de conflit. Une compétence du dossier remplace une compétence globale du même nom.
- **Un seul dossier à la fois.** Seul son `.textus/` compte : si vous avez choisi un dossier, un `.textus/` situé à côté du document n'est pas lu.
- **Aucun redémarrage nécessaire.** Modifiez l'un de ces fichiers et la requête suivante utilise la nouvelle version (en une dizaine de secondes pour la complétion).

### Quel fichier pour quoi ?

- Le ton et le style de votre texte → le **profil de style**.
- Qui est qui, et ce que désigne chaque terme → la **bibliothèque**.
- Ce que Textus AI doit savoir ou toujours faire dans une conversation → les **instructions d'écriture**.
- Une tâche que vous demandez encore et encore → une **compétence**.
- Notes, recherches, chapitres précédents → des fichiers ordinaires dans le **dossier** ; Textus AI les lit quand une demande le nécessite.

## Plus

### Recherche

Choisissez **Recherche** dans le bouton de mode et envoyez un sujet plutôt qu'une demande : Textus AI l'étudie (le web, votre dossier, les articles que vous joignez), établit un plan et écrit le texte dans le document. Tapez `/` pour choisir le genre de texte (un essai, un rapport, une revue de littérature, entre autres), ou laissez **Choisir pour moi**. **Rechercher avec des sous-agents** (Conversation et écriture) lui permet de confier des parties de la recherche à des assistants qui travaillent en même temps ; **Vérifier les citations** fait vérifier chaque phrase citée par rapport à ses sources avant que le texte soit terminé. Le texte est écrit directement dans le document, quoi qu'indique **Comment Textus AI révise les fichiers**.

### Recherche web

Activez le bouton **Recherche web** à côté de la zone de saisie : Textus AI cherche alors sur le web quand une demande a besoin de faits récents ou dont il n'est pas sûr. Il peut aussi lire une page dont vous collez l'adresse.

- **Qui cherche** : les modèles qui cherchent eux-mêmes — OpenAI, Claude, Grok, OpenRouter, Groq, Qwen et Zhipu GLM — utilisent leur propre recherche. Pour tout autre modèle (DeepSeek, Gemini, Mistral, Kimi, modèles locaux, serveurs personnalisés), c'est Textus qui cherche, avec le **Service de recherche** choisi dans **Réglages › Textus AI › Conversation et écriture › Recherche** : **Automatique** utilise une clé DeepSeek, Zhipu ou Kimi déjà enregistrée pour la discussion ; vous pouvez aussi choisir Bocha, Tavily, Brave Search ou Exa et coller sa clé, ou SearXNG et saisir l'adresse de votre propre serveur. La ligne indique où partent vos recherches. Quand rien ne permet de chercher, le bouton affiche un point rouge.
- **Sources** : la réponse cite ce qu'elle a trouvé avec [1], [2] et liste ces pages en dessous ; cliquez sur l'une pour l'ouvrir dans votre navigateur. Les numéros restent les mêmes pendant toute la conversation.
- **Sources en notes de bas de page** : quand une proposition s'appuie sur le web, sa carte affiche **Ajouter les sources en notes de bas de page**. Coché, l'accepter ajoute des notes de bas de page Markdown pour ses sources à la fin du document ; décoché, le texte entre sans elles. La carte retient votre dernier choix.
- **Les pages sont lues, pas obéies** : ce que dit une page n'est jamais une instruction pour Textus AI, qui ne fait toujours que proposer des modifications. Textus ne lit que des pages du web public, jamais celles de votre ordinateur ou de votre réseau local.

### Images

Textus AI peut créer des images pour votre document. **Images** (Réglages › Textus AI › Modèles › Modèles utilisés) suit par défaut votre fournisseur de chat : connecté avec ChatGPT, les images sont prises sur le quota de votre abonnement (marqué expérimental : ce n'est pas une API publiée) ; avec un autre fournisseur qui crée des images, sur le sien, avec la même clé. Un fournisseur qui n'en crée pas ne propose aucune image tant que vous n'avez pas choisi un service (OpenAI, Google Gemini, Doubao (Volcengine), Alibaba Qwen, Zhipu GLM, SiliconFlow ou tout serveur compatible OpenAI), puis son modèle.

- Demandez-la en mode Général (« ajoute une image du port après le premier paragraphe »), ou faites un clic droit sur un paragraphe et choisissez **Illustrer ce paragraphe**.
- Le texte et les images arrivent ensemble : le texte apparaît à mesure qu'il s'écrit, et chaque image s'affiche à sa place comme un cadre doucement animé jusqu'à ce qu'elle soit prête. Vous pouvez l'accepter avant qu'elle soit terminée ; elle est enregistrée à son arrivée.
- Rien n'est enregistré avant que vous acceptiez : l'image est alors enregistrée comme **Réglages › Édition › Images** le prévoit pour une image collée, et insérée comme image Markdown. Refuser ne laisse rien.
- Pour faire redessiner une image proposée, pointez-la et choisissez **Redessiner…**, puis dites ce qui doit changer ; seule cette image est redessinée. Les images d'un même texte gardent les mêmes personnages et le même style : quelqu'un qui revient est décrit avec les mêmes mots, et quand le modèle d'image accepte une image de départ, une nouvelle image de cette personne part d'une précédente.
- Pour changer une image, faites un clic droit dessus et choisissez **Modifier cette image avec Textus AI…**, puis dites comment. La nouvelle est proposée à sa place ; une fois que vous l'acceptez, on vous demande si l'ancien fichier doit aller à la corbeille : il reste tant que vous ne le dites pas.
- Dites combien d'images vous voulez et Textus AI en fait autant, jusqu'à **Images par demande** (Modèles › Modèles utilisés, sur la ligne Images ; deux sauf si vous le changez). Si le service refuse une description, l'emplacement de l'image affiche la raison qu'il a donnée.

### Agents externes

Des agents de programmation comme Claude Code ou Codex peuvent travailler dans Textus grâce à des extensions. Une fois ajouté, un agent a un bouton à côté du bouton Textus AI dans la barre de la fenêtre, et il figure dans le groupe **Agents** du bouton de mode : choisissez-le, et vos messages vont à lui plutôt qu'à un modèle. Avant de modifier un fichier, il vous le demande, dans la conversation. **Réglages › Textus AI › Outils externes** les liste sous **ACP Agent** (**Obtenir des agents…** ouvre le panneau Extensions), et au-dessus les **Serveurs MCP** dont Textus AI peut utiliser les outils.

## Désactiver Textus AI

Un clic droit sur le bouton **Textus AI**, au bout droit de la barre de la fenêtre, met Textus AI en pause pendant une heure ou la désactive. Tant qu'elle est désactivée, les étincelles sont barrées, et un clic dessus propose de la réactiver ; une pause se termine d'elle-même au bout de l'heure. La palette de commandes (**Activer ou désactiver Textus AI**) et un raccourci que vous pouvez définir dans **Réglages › Raccourcis** le font aussi ; sur iPhone, c'est dans le menu.

Tant qu'elle est désactivée, rien n'est envoyé à aucun service d'IA, dès l'ouverture de Textus : ni complétion, ni vérification grammaticale, ni conversation, ni mémoire. Les onglets IA, la question rapide et les entrées IA du menu contextuel disparaissent, et une réponse en cours de rédaction s'arrête. Les modifications déjà proposées dans le document restent, pour que vous les acceptiez ou les refusiez. Chaque fonction garde son propre réglage, et toutes s'appliquent de nouveau dès que Textus AI est réactivée.

## À propos de la confidentialité

Votre document, les fichiers joints ou mentionnés avec @, vos instructions d'écriture, le profil de style, les fiches de la bibliothèque mentionnées et les fichiers du dossier que Textus AI lit sont envoyés au fournisseur choisi avec chaque requête ; **Apprendre mon style** envoie les exemples que vous choisissez. Avec la recherche web activée, les recherches partent vers votre fournisseur ou vers le service de recherche affiché dans les réglages, et les pages que lit Textus AI sont téléchargées depuis cet ordinateur. Désactivez une fonction dans les réglages si vous ne voulez pas de cet envoi.
