# Les Mandats/Clair

### Les engagements publics, leurs bilans et leurs sources.

Clair aide à comprendre ce qui a été promis pendant un mandat, à consulter son bilan et à retrouver les éléments qui le documentent. L’interface relie chaque mesure à ses preuves, citations et sources, avec une recherche documentaire et un assistant contextuel.

**[Explorer le site](https://omni60sec.github.io/lesmandats/)** · **[Documentation](docs/README.md)** · **[Installer l’éditeur](docs/installation.md)** · **[Contribuer](CONTRIBUTING.md)** · **[Changelog](CHANGELOG.md)**

[![Validation et publication](https://github.com/omni60sec/lesmandats/actions/workflows/publish.yml/badge.svg?branch=main)](https://github.com/omni60sec/lesmandats/actions/workflows/publish.yml)

## Ce que permet Clair

| Besoin | Fonctionnalités |
| --- | --- |
| Explorer un mandat | Type présidentiel, municipal ou autre ; choix par personne, fonction, territoire ou période ; filtres multiples |
| Comprendre une mesure | Fiche détaillée, bilan, preuves, citations, sources et limites ; lien direct partageable |
| Retrouver une information | Recherche par mots-clés, par le sens ou en mode hybride ; résultats limités au mandat et aux filtres choisis |
| Poser une question | Assistant en bas à droite, question proposée dans chaque fiche, réponse progressive et historique de session |
| Organiser sa lecture | Favoris, comparaison de mesures d’un même mandat et export CSV de la sélection |
| Enrichir le corpus | Éditeur local pour créer un mandat, ajouter, modifier ou supprimer des lignes avec aperçu avant enregistrement |

Le premier corpus couvre **[le mandat présidentiel d’Emmanuel Macron, de 2017 à 2022](mandats/france/presidentiels/emmanuel-macron-2017-2022/)** : 704 mesures et 1 121 sources référencées. Il est classé dans [les mandats présidentiels](mandats/france/presidentiels/). L’organisation permet aussi d’ajouter un mandat municipal sans changer le format des données. Chaque mandat conserve sa méthode d’évaluation, en tenant compte des compétences de la fonction et des acteurs concernés. Les bilans et leurs réserves proviennent du corpus documenté ; l’assistant aide à les consulter.

## Commencer

**Pour consulter**, ouvrir [le site public](https://omni60sec.github.io/lesmandats/). Aucun compte n’est nécessaire. La navigation et les mots-clés restent utilisables sans modèle d’IA.

**Pour modifier les données**, récupérer une copie du dépôt et suivre le [guide d’installation Docker Compose ou Conda](docs/installation.md). L’éditeur s’ouvre dans le navigateur et enregistre les CSV localement. Le [guide d’édition](docs/edition.md) décrit les formulaires et la prévisualisation ; la publication passe ensuite par une PR.

**Pour développer**, suivre le [guide de contribution](CONTRIBUTING.md). Il regroupe l’installation, les contrôles et la procédure de publication.

## Où sont le site et les données ?

| Dossier | Rôle | À modifier directement ? |
| --- | --- | --- |
| [`web/`](web/) | Interface publique : affichage, filtres, fiches et chatbot | Oui, pour faire évoluer le site |
| [`editor/`](editor/) | Interface d’édition qui fonctionne avec le serveur Python local | Oui, pour faire évoluer l’éditeur |
| [`mandats/`](mandats/) | Catalogue, données CSV et documents propres à chaque mandat | Le catalogue et les CSV ; voir [les données](docs/donnees.md) |
| [`scripts/`](scripts/) | Validation, préparation des données, construction du site, éditeur et outils MCP | Oui, pour faire évoluer le fonctionnement |
| [`tests/`](tests/) | Vérifications des données, de l’éditeur et de la recherche | Oui, avec les changements concernés |
| [`docs/`](docs/) | Guides d’utilisation et documentation technique | Oui |
| `dist/` | Site assemblé, prêt à être hébergé ; créé par le build et exclu de Git | Non, il est régénéré |

Les CSV de `mandats/<pays>/<groupe>/<id>/data/csv/` sont **la seule source de données éditable**. Les JSON, fiches documentaires et index sont produits par les scripts. Il n’y a plus de classeur Excel à maintenir. Deux mandats peuvent utiliser `M-001` sans partager leurs mesures, sources ou discussions.

Le classement interne suit **pays → type → mandat** pour permettre une extension du catalogue. Le niveau pays est conservé dans les dossiers et les métadonnées, sans être proposé comme choix dans le site public actuellement. Les trois types sont **présidentiel**, **municipal** et **autre**. Le champ « fonction » reste libre ; le classement n’attribue aucun verdict.

Les **fiches de sources sur GitHub** sont des notices générées depuis les CSV. Elles permettent de lire les références et de retrouver leurs liens d’origine ; elles ne sont pas des copies intégrales des documents. Le corpus actuel ne contient pas encore d’originaux archivés dans `documents/`. Voir [sources, fiches GitHub et documents](docs/sources.md).

**GitHub contient les sources ; GitHub Pages héberge le site.** Après fusion d’une PR dans `main`, GitHub Actions valide les CSV, prépare les données, assemble `web/` dans `dist/` et publie le résultat. Une PR ouverte ne remplace pas la version en ligne.

L’adresse de référence du projet est celle de GitHub Pages. Voir [le schéma d’architecture et de publication](docs/architecture.md) pour comprendre le rôle de `web/` et la construction du site.

## Comment fonctionne l’assistant ?

Clair recherche d’abord des passages dans le mandat sélectionné, en tenant compte des filtres ou de la mesure ouverte. Orama combine les mots-clés et les vecteurs du modèle multilingue E5. Les vecteurs des documents sont préparés lors du build ; le navigateur calcule celui de la question. Le cache réutilise les textes inchangés lorsqu’il est disponible.

Le module du chatbot se charge à son ouverture. Ses passages et vecteurs sont répartis en groupes thématiques chargés selon le périmètre ; les fichiers publics sont vérifiés et réutilisés en cache. Des variantes compressées sont utilisées lorsque le navigateur le permet, avec repli sur les fichiers ordinaires. Voir [les chargements, caches et mesures](docs/performances.md).

Sur un appareil compatible, **Gemini Nano dans Chrome** peut rédiger une réponse à partir des passages retrouvés. Les modèles s’exécutent localement, sans clé d’API payante. Si la génération est indisponible, les passages et leurs références restent accessibles. Si l’index sémantique, E5 ou ses vecteurs sont indisponibles, la recherche reprend automatiquement par mots-clés dans le même contexte. Le mode réellement utilisé est affiché et conservé dans l’historique de l’onglet. Si les passages requis ne peuvent pas être chargés dans la bonne version, une erreur explicite est affichée.

Les modèles et données nécessitent un téléchargement initial. Les prérequis, limites et replis sont détaillés dans le [guide de compatibilité](docs/compatibilite.md). Une réponse générée doit être vérifiée dans les sources citées.

## Contribuer avec confiance

Les changements passent par une PR : **deux approbations, contrôle `clair-validation`, branche à jour et fusion par rebase**. Le propriétaire conserve son exception manuelle. L’éditeur et le MCP n’effectuent pas de publication automatique.

- [Corriger une donnée ou proposer une évolution](https://github.com/omni60sec/lesmandats/issues/new/choose)
- [Préparer une contribution](CONTRIBUTING.md)
- [Connecter une IA au dépôt ou au MCP local](docs/ai.md)
- [Comprendre le périmètre de sécurité](SECURITY.md)
- [Consulter les changements](CHANGELOG.md) et [préparer une version](docs/versions.md)

Le projet utilise un numéro de version commun au code et aux données. Les changements en attente sont regroupés dans le changelog ; les versions publiées sont repérées par un tag GitHub et une release après validation de `main`. La première release prévue est `1.0.0` ; le numéro déclaré ne signifie pas qu’elle a déjà été publiée.

Le code utilise notamment Python, JavaScript, Orama et Transformers.js. Les documents et citations gardent leur provenance et leurs droits propres. Aucune licence générale de réutilisation du code ou du corpus n’est définie à ce stade.
