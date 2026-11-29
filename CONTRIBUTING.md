# Contribuer à Clair

Une correction de données, un problème reproductible ou une amélioration précise peut être proposé depuis [les issues](https://github.com/omni60sec/lesmandats/issues/new/choose). Pour une correction, indiquer le mandat, les identifiants concernés et une source vérifiable. Les modifications du dépôt passent par une branche et une pull request vers `main`.

## Préparer son environnement

Pour démarrer l’éditeur avec Docker Compose ou Conda, suivre le [guide d’installation](docs/installation.md). Les commandes ci-dessous décrivent l’environnement Python/Node utilisé pour développer et exécuter tous les contrôles.

Utiliser **Python 3.12** et **Node.js 22**, sur Mac ou Linux. Le verrouillage des données utilise `fcntl` ; Windows natif n’est pas pris en charge. Depuis un clone du dépôt ou de votre fork :

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-mcp.txt
npm ci --onnxruntime-node-install-cuda=skip
git switch -c contribution/ma-modification
```

`requirements-mcp.txt` inclut les dépendances des données et celles nécessaires aux tests MCP. Les premiers téléchargements des dépendances et du modèle de recherche nécessitent une connexion Internet.

## Corriger les données

Commencer par `python scripts/data_cli.py list`, puis choisir le mandat concerné. Un identifiant comme `M-001` peut exister dans plusieurs mandats : toujours préciser les deux.

Lancer `python scripts/editor_server.py`, choisir le mandat, modifier les lignes, prévisualiser le lot puis appliquer. Pour découvrir l’interface ou faire des essais, utiliser **`python scripts/editor_server.py --demo`** : cette copie temporaire ne modifie pas les données du dépôt. Le [guide de l’éditeur](docs/edition.md) détaille les relations, suppressions et exports.

Les sept CSV de `mandats/<pays>/<type-de-mandat>/<id>/data/csv/` sont la référence. Le catalogue précise le pays et le type ; par exemple, le corpus initial est dans `mandats/france/presidentiels/emmanuel-macron-2017-2022/`. En édition directe, conserver l’UTF-8, le séparateur `;`, les guillemets CSV et les colonnes du schéma courant :

```sh
python scripts/data_cli.py --mandat ID_DU_MANDAT schema
python scripts/data_cli.py --mandat ID_DU_MANDAT sync
```

Remplacer `ID_DU_MANDAT` par l’identifiant du catalogue. Conserver les citations exactes, la provenance et les réserves ; joindre les sources qui justifient une correction. Ne pas inventer de verdict ni recycler un identifiant. Un renommage est reconnu seulement si tous les autres champs sont identiques et la correspondance unique. Examiner les dépendances avant une suppression.

Ne pas modifier à la main `data/input-state.json`, `data/aliases.json`, `data/normalized/` ou `content/` à l’intérieur d’un mandat : les scripts les produisent. Pour créer un mandat vide ou utiliser les lots JSON, suivre le [guide des données](docs/donnees.md).

## Modifier le code

`web/` contient la consultation publique, `editor/` l’interface d’édition et `scripts/` les traitements locaux. Utiliser le mode démo pour les essais de l’éditeur. Pour consulter une construction rapide du site :

```sh
npm run prepare:data
npm run build:lexical
python -m http.server 8080 --directory dist
```

Ouvrir ensuite <http://localhost:8080>. Ce build vérifie le parcours par mots-clés ; le build complet ci-dessous prépare aussi la recherche sémantique. Ne pas éditer `dist/` ni les index générés.

Vérifier le comportement changé et ajouter un test pertinent si nécessaire. Pour les filtres ou le chatbot, essayer une sélection vide et un changement de mandat : références, favoris et discussions doivent rester dans leur corpus. Décrire séparément ce qui a été vérifié dans la recherche et dans la génération Chrome.

## Préparer et faire relire la PR

Avant la PR, exécuter les contrôles communs aux données et au code :

```sh
python scripts/data_cli.py sync
npm run prepare:data
npm test
npm run build
git diff --check
git status --short
```

Examiner le diff et inclure dans le commit les changements voulus du catalogue, des CSV et de leurs sorties générées : état, alias, JSON normalisés et fiches de chaque mandat concerné. Ne pas ajouter `dist/`, les caches, l’environnement virtuel ou des secrets. La CI refuse les sorties périmées et ne les commite pas à votre place.

Dans la PR, expliquer le problème, le résultat obtenu et les vérifications réalisées ; pour les données, préciser le mandat, les identifiants et les sources. Signaler honnêtement un contrôle non exécuté.

Consigner les changements visibles dans la section **Non publié** du [changelog](CHANGELOG.md). Il n’est pas nécessaire de créer une version à chaque PR : le [guide des versions](docs/versions.md) décrit la préparation d’une publication regroupant les changements validés.

La fusion requiert **deux revues approuvées**, le contrôle **`clair-validation` réussi** et une branche à jour avec sa cible. Si `main` avance, rebaser la branche sur sa dernière version et relancer les contrôles. La fusion se fait **par rebase uniquement** ; ne pas pousser directement ni forcer `main`, s’auto-approuver ou contourner les protections.

Le propriétaire `omni60sec` dispose d’une exception strictement manuelle dans GitHub : « Merge without waiting for requirements to be met (bypass rules) », puis « Rebase and merge ». Cette exception ne donne aucune autorisation de contournement à une IA. La publication du site intervient après fusion ; une PR ne publie pas en production.
