# Journal des changements

Les changements en attente restent dans **Non publié**. La publication d’une version se vérifie dans son tag et sa GitHub Release ; une entrée dans ce fichier ne publie rien. Voir le [guide des versions](docs/versions.md).

## Non publié

Première version prévue : **1.0.0**. Le numéro existe dans les fichiers du projet ; sa présence ne signifie pas qu’un tag ou une release a déjà été publié.

### Ajouts

- Catalogue de mandats et corpus séparés : mesures, bilans, preuves, citations, sources et documents restent associés au mandat choisi.
- Pays explicite dans le catalogue et classement interne pays → type → mandat, avec affichage du pays masqué dans le site public actuel.
- Classement visible des mandats en présidentiel, municipal ou autre, avec une fonction libre pour préciser le rôle.
- Éditeur local avec création de mandat, formulaires, éléments liés, prévisualisation, enregistrement et export des CSV ; mode démo sur une copie temporaire.
- Outils CLI et MCP local pour lire et modifier les données, avec contrôle de révision et mandat explicite.
- Configuration Docker Compose pour lancer l’éditeur et environnement Conda pour éditer ou développer ; guide d’installation dédié.
- Recherche documentaire sémantique et hybride avec Orama et E5 ; génération locale facultative avec l’IA de Chrome.
- Chatbot contextuel, questions proposées dans les fiches, réponses progressives, historique de session et filtres à choix multiples.
- Documentation de l’architecture, des données, de l’édition, des contributions et de la sécurité ; formulaires d’issue et modèle de pull request.
- Guide de versionnement et journal des changements communs au projet.
- Présentation du projet configurable et préparation de la première version `1.0.0`.
- Liens vers les fiches de références sur GitHub et guide distinguant notices générées, documents originaux et captures externes.
- Icône de Clair dans l’onglet du site et de l’éditeur.
- Chargement du module RAG à l’ouverture du chatbot et groupes thématiques de passages et vecteurs chargés selon le périmètre de recherche.
- Cache IndexedDB des fichiers publics avec contrôle d’empreinte et de taille, limite de stockage et repli réseau ; les conversations restent séparées.
- Variantes Brotli avec décompression native détectée et repli sur les fichiers non compressés, sans dépendance à une compression HTTP automatique de l’hébergeur.
- Reprise automatique par mots-clés si l’index sémantique, E5 ou les vecteurs sont indisponibles, avec maintien du contexte, annonce du mode réel et conservation dans l’historique ; les erreurs de données restent explicites.

### Modifications

- CSV comme référence unique des tables, organisés dans `mandats/<pays>/<groupe>/<id>/data/csv/`, avec JSON et fiches générés pour la consultation.
- Classement du corpus Emmanuel Macron 2017–2022 dans `mandats/france/presidentiels/emmanuel-macron-2017-2022/`, sans changer les identifiants de mandat, de mesures ou les adresses publiques du corpus.
- Reconnaissance des renommages d’identifiants lorsque les autres champs sont identiques et la correspondance unique ; conservation des alias et réparation des références.
- Préparation des seuls fichiers modifiés et réutilisation des vecteurs inchangés lorsque le cache est disponible.
- Recherche, favoris et discussions isolés par mandat ; exports contextualisés.
- Validation sur toutes les PR, contrôle des fichiers générés, branche à jour et historique linéaire ; publication GitHub Pages après fusion dans `main`.
- Contribution par PR avec deux approbations et fusion par rebase ; exception manuelle du propriétaire conservée.
- Présentation du dépôt et clarification des rôles des sources, des outils locaux et de la publication GitHub Pages.
- Titre du site indépendant du mandat consulté : « Clair — Comprendre les engagements publics ».
- Liens et configuration actualisés pour le dépôt `omni60sec/lesmandats`.

### Corrections

- Échappement du champ « Documents cités » dans les cartes de mesures pour empêcher son interprétation comme HTML ; tests de non-régression sur l’affichage et les liens.
- Mise à jour ciblée de `sharp`, dépendance transitive de Transformers.js, vers 0.35.5 pour corriger les alertes de ses bibliothèques de traitement d’images ; recherche E5 réelle revérifiée sans migration majeure de Transformers.js.
- Lecture cohérente des changements CSV externes avant leur validation ; export bloqué tant que ces changements ne sont pas enregistrés par le parcours de validation.
- Rejet des écritures périmées, des mandats inconnus et des chemins non autorisés ; prévisualisations d’édition liées à leur mandat.

### Suppressions

- Import, export et synchronisation de classeurs ; les données se gèrent désormais en CSV.
- Dépendances et étapes de build dédiées aux classeurs.
- Ancien lanceur Mac `ouvrir-editeur.command`, remplacé par les parcours d’installation documentés.
