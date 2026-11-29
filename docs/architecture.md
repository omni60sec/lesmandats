# Comprendre l’architecture de Clair

Clair est un site statique construit à partir de CSV. Le dépôt contient les données, le code du site et les outils d’édition. L’adresse de référence du projet est **[Clair sur GitHub Pages](https://omni60sec.github.io/lesmandats/)**.

## À quoi servent les dossiers ?

| Dossier ou fichier | Rôle | À modifier directement ? |
| --- | --- | --- |
| `web/` | Interface publique : navigation, mesures, filtres, favoris et chatbot | Oui, pour faire évoluer le site |
| `editor/` | Interface d’édition locale des données, servie par Python | Oui, pour faire évoluer l’éditeur |
| `scripts/` | Validation, préparation, build, serveur d’édition et outils MCP | Oui, pour faire évoluer les traitements |
| `mandats/index.json` | Pays enregistrés, catalogue des mandats, pays et mandat par défaut | Oui, en respectant son schéma ; l’éditeur et le CLI peuvent créer un mandat |
| `mandats/france/` | Corpus du pays France, seul pays actuellement présent | Les mandats y sont rangés selon leur type |
| `mandats/france/presidentiels/`, `mandats/france/municipaux/`, `mandats/france/autres/` | Groupes correspondant aux types présidentiel, municipal et autre ; créés selon les mandats ajoutés | L’éditeur et le CLI rangent les nouveaux mandats dans leur groupe |
| `mandats/<pays>/<groupe>/<id>/data/csv/` | Les sept tables canoniques du mandat | Oui, avec l’éditeur, le CLI, le MCP ou une édition CSV validée |
| `mandats/<pays>/<groupe>/<id>/documents/` | Documents sources facultatifs, classés par identifiant de source | Oui, pour ajouter les documents à analyser |
| `mandats/<pays>/<groupe>/<id>/config.json` | Configuration de présentation du corpus | Oui |
| `mandats/<pays>/<groupe>/<id>/data/input-state.json` et `mandats/<pays>/<groupe>/<id>/data/aliases.json` | Suivi des changements et anciens identifiants du mandat | Gérés par les scripts |
| `mandats/<pays>/<groupe>/<id>/data/normalized/` | Données JSON, passages de recherche et version du corpus | Générés ; à committer après préparation |
| `mandats/<pays>/<groupe>/<id>/content/` | Fiches Markdown de mesures et de sources, lisibles dans GitHub | Générées ; à committer après préparation |
| `docs/` | Guides d’utilisation et documentation technique | Oui |
| `tests/` | Vérifications des données, de l’éditeur, du MCP et de la recherche | Oui, avec les changements concernés |
| `config.json` | Présentation du site, options d’affichage et modèle de recherche commun | Oui |
| `.github/workflows/publish.yml` | Vérification des PR et publication GitHub Pages | Oui, avec les précautions de publication |
| `dist/` | Site complet prêt à servir : pages, code, données et vecteurs | Généré à chaque build, ignoré par Git |

Dans `web/`, `index.html` définit la page, `style.css` sa présentation et `app.js` la navigation. `chat-bootstrap.js` charge le module `rag.mjs` à la première ouverture du chatbot ; `search-core.mjs` réalise la recherche. Le build copie les fichiers de l’interface dans `dist/` et rassemble les modules avec leurs dépendances dans `dist/assets/`.

Dans les chemins ci-dessus, `<pays>` correspond au champ `country` du mandat, référencé dans `countries` ; la valeur actuelle est `france`. `<groupe>` correspond à `presidentiels`, `municipaux` ou `autres`, selon `type`. Le corpus existant se trouve dans [`mandats/france/presidentiels/emmanuel-macron-2017-2022/`](../mandats/france/presidentiels/emmanuel-macron-2017-2022/). `office` conserve la fonction exacte et `territory` précise le périmètre du mandat, par exemple une commune : ce champ ne remplace pas le pays.

Le classement par pays prépare l’organisation interne du dépôt. Avec `showCountries: false` dans `config.json`, le site public ne présente pas de sélecteur ou de badge de pays. Le numéro du projet est déclaré dans `package.json` ; la création d’un tag ou d’une release reste une opération distincte.

**Pour changer l’apparence ou le comportement du site, modifier `web/`.** Pour changer un engagement ou un bilan, modifier les CSV du mandat. Les fiches et JSON générés servent à lire, contrôler et publier les données ; ils ne constituent pas une seconde source à entretenir manuellement.

## Des CSV au site publié

```mermaid
flowchart TD
    data["CSV et documents du mandat"] --> prepare["Préparation Python"]
    prepare --> generated["JSON et fiches générés"]
    generated --> build["Build Node"]
    web["Interface web/"] --> build
    build --> dist["dist/ · site statique"]
    dist -->|"CI réussie après fusion dans main"| pages["GitHub Pages"]
```

1. **Vérifier les données.** `python scripts/data_cli.py sync` contrôle les relations et reconnaît les renommages exacts d’identifiants. L’état et les alias restent propres à chaque mandat.
2. **Préparer les contenus.** `npm run prepare:data` synchronise les CSV puis produit les fiches, les tables JSON, les passages de recherche et une empreinte de version. Les documents réellement présents dans le dossier du mandat peuvent enrichir ces passages. Les URL mentionnées dans les données ne sont pas téléchargées automatiquement.
3. **Construire le site.** `npm run build` vérifie que les fichiers préparés sont à jour, reconstruit `dist/`, assemble le code navigateur et prépare les vecteurs de recherche. Le cache réutilise les vecteurs des textes inchangés quand il est disponible.
4. **Publier la version validée.** La CI vérifie les données générées, lance les tests et construit la recherche hybride. Sur une PR, elle valide sans publier. Après fusion dans `main`, le workflow déploie `dist/` sur GitHub Pages.

Les CSV et les fichiers générés suivis par Git doivent être committés ensemble dans la branche de travail. La CI refuse des sorties périmées et ne crée pas de commit à votre place. Les règles de contribution demandent deux approbations, une branche à jour et une fusion par rebase ; voir le [guide de contribution](../CONTRIBUTING.md).

Pour prévisualiser le site public localement, construire puis servir `dist/` :

```sh
npm run prepare:data
npm run build
python -m http.server 8080 --directory dist
```

Ouvrir ensuite `http://localhost:8080`. `npm run build:lexical` permet un build sans vecteurs pour les essais rapides. `npm run dev` démarre actuellement **l’éditeur en mode démonstration** ; le parcours ci-dessus permet de prévisualiser la consultation publique.

## Des mandats indépendants

Chaque mandat possède ses mesures, sources, documents, alias et fichiers de recherche. `M-001` dans une mairie peut désigner autre chose que `M-001` dans une présidence.

Le build produit `dist/mandats.json` pour le catalogue public. Chaque entrée référence les données de consultation et un manifeste RAG par des fichiers dont le nom contient l’empreinte du contenu. Les passages et vecteurs sont découpés en groupes thématiques dans `dist/mandats/<id>/rag/`. `data.json` et `rag/manifest.json` restent disponibles pour compatibilité. Les chemins publiés restent fondés sur l’identifiant : le pays et le groupe de rangement du dépôt ne s’ajoutent pas aux URL publiques. Le navigateur vérifie les empreintes et la cohérence de version ; les filtres, favoris et discussions restent associés au mandat. Voir [Chargement et caches](performances.md).

## Où fonctionne le RAG ?

Le RAG recherche des passages pertinents avant de demander une réponse rédigée. Les vecteurs sont calculés au build, puis publiés en fichiers statiques par groupe thématique. Le lecteur charge les groupes utiles à la sélection et déduplique les passages partagés avant de construire l’index. Dans le navigateur, Transformers.js calcule le vecteur de la question et Orama effectue la recherche lexicale, sémantique ou hybride, dans le mandat et les filtres choisis. En mode mots-clés, les vecteurs et E5 ne sont pas nécessaires.

Lorsque l’appareil le permet, la Prompt API de Chrome utilise Gemini Nano pour rédiger à partir des passages retrouvés. Sans cette génération, les passages et leurs références restent consultables. Les modèles nécessitent un téléchargement initial ; les questions sont traitées sur l’appareil. Aucun serveur de base vectorielle ni serveur d’IA propre au projet n’est nécessaire sur GitHub Pages.

Les limites matérielles et les modes de secours sont détaillés dans [Compatibilité](compatibilite.md).

Les fiches `content/sources/*.md` offrent une référence lisible sur GitHub. Elles sont générées depuis les CSV et ne remplacent pas le document original. Le manifeste actuel ne recense aucun document original fourni ; voir [Sources et documents](sources.md) pour distinguer les liens et ajouter une copie documentaire.

## Édition locale et MCP

L’éditeur sert l’interface `editor/` localement, avec Python ou Docker Compose. Le port accessible depuis l’ordinateur reste lié à `127.0.0.1` ; l’écoute interne du conteneur permet le passage par Docker. Le volume Compose monte toujours `mandats/` : le classement en groupes ne change pas ce montage. L’éditeur prévisualise les modifications, contrôle la révision, enregistre les CSV et prépare les fiches. Il ne publie pas le site. Voir [Installation](installation.md) et [Édition locale](edition.md).

`python scripts/mcp_server.py` expose les mêmes données à un assistant compatible MCP, par **stdio**, sur la machine locale. Ses outils lisent le catalogue, le schéma et les lignes, puis prévisualisent et appliquent les changements autorisés dans un mandat explicite. Il ne lance pas de publication GitHub. `AGENTS.md` et les procédures du dépôt expliquent comment travailler ; les outils exécutables sont dans le serveur Python. Voir [Utilisation avec une IA](ai.md).

## GitHub et GitHub Pages

| Élément | Ce qu’il représente | Comment il se met à jour |
| --- | --- | --- |
| [Dépôt GitHub](https://github.com/omni60sec/lesmandats) | Sources, données et historique du projet | Commits proposés dans une PR |
| [GitHub Pages](https://omni60sec.github.io/lesmandats/) | Site public de référence construit depuis le dépôt | Automatiquement après fusion dans `main` et réussite de la CI |
| Éditeur local et MCP | Outils de travail sur une copie locale du dépôt | Enregistrer localement, puis proposer les changements par PR |

Le dossier `web/` contient le code de l’interface. Le build le transforme, avec les données préparées, en site statique dans `dist/`. Le workflow publie ce résultat sur GitHub Pages après fusion dans `main` et validation ; une modification locale ou une PR ouverte ne remplace pas le site en ligne.

`dist/` peut aussi être servi par un autre hébergement statique, à la racine ou dans un sous-dossier, en conservant son arborescence. Les chemins des données et des assets sont relatifs à la page. GitHub Pages est la destination configurée, mais aucune API GitHub n’est nécessaire à l’affichage ou à la recherche. `repository.url` et `repository.ref` dans `config.json` définissent les liens vers les fiches du dépôt. Utiliser HTTPS en production pour les API du navigateur ; `localhost` convient aux essais locaux. La génération avec l’IA de Chrome reste facultative.
