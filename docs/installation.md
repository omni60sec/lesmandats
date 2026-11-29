# Installer et lancer Clair

Choisir **Docker Compose** pour utiliser l’éditeur sans installer Python ou Node sur l’ordinateur. Choisir **Conda** pour disposer aussi de l’environnement de développement du site. Les deux parcours utilisent les mêmes CSV et la même interface.

Depuis un clone du dépôt, se placer à sa racine, où se trouvent `compose.yaml` et `environment.yml`. Une connexion Internet est nécessaire pour la première installation.

## Docker Compose — utiliser l’éditeur

Installer Docker avec Compose : [Docker Desktop](https://docs.docker.com/desktop/) sur Mac ou Windows, ou [Docker Engine et le plugin Compose](https://docs.docker.com/compose/install/linux/) sur Linux. Docker doit être démarré ; sur Windows, utiliser les conteneurs Linux.

```sh
docker compose up --build
```

Ouvrir **<http://127.0.0.1:8765/editor/>**. Choisir le mandat, prévisualiser les changements puis les enregistrer. Voir [le guide d’édition](edition.md).

Le dossier `mandats/` du dépôt est monté en écriture : les CSV et leurs fichiers générés restent sur l’ordinateur après l’arrêt du conteneur. Les fichiers Git et les identifiants GitHub ne sont pas montés. L’image contient seulement le serveur et l’interface de l’éditeur ; elle ne construit pas le site public et ne publie rien.

Arrêter avec `Ctrl+C`, puis nettoyer le conteneur et son réseau :

```sh
docker compose down
```

Cette commande conserve les données de `mandats/`. Après une mise à jour du code, relancer `docker compose up --build`.

### Essayer sur une copie temporaire

Arrêter d’abord l’éditeur normal pour libérer le port, puis lancer :

```sh
docker compose run --rm --build --service-ports editeur --demo
```

Les modifications de cette session sont temporaires. `Ctrl+C` arrête la démonstration. Le port reste publié sur `127.0.0.1:8765`.

### Droits des fichiers sous Linux

Le conteneur utilise un utilisateur non root, par défaut `1000:1000`. Si votre compte Linux a d’autres identifiants, les transmettre dans le terminal avant le lancement pour garder vos droits sur les fichiers :

```sh
export CLAIR_UID="$(id -u)"
export CLAIR_GID="$(id -g)"
docker compose up --build
```

Utiliser un compte ordinaire, pas root. Ne pas résoudre un problème de droits par un `chmod 777` du dépôt. Docker Desktop sur Mac et Windows gère habituellement le partage du dossier sans ce réglage.

### Port et isolation

Le port hôte est explicitement limité à `127.0.0.1`. Le serveur écoute sur `0.0.0.0` **à l’intérieur du conteneur** pour recevoir ce trafic ; les contrôles Host, Origin et du jeton de session restent actifs. Ne pas remplacer le port Compose par `8765:8765`, ni utiliser `--host 0.0.0.0` pour un lancement natif. L’éditeur reste un outil local, sans comptes utilisateurs.

Le système de fichiers de l’image est en lecture seule ; les fichiers temporaires et le verrou du catalogue utilisent un espace temporaire. Les écritures persistantes se limitent au dossier des mandats. Si le port 8765 est occupé, arrêter l’autre instance avant de relancer.

## Conda — éditer et développer

Avec une installation de Conda déjà disponible, sur **Mac ou Linux** :

```sh
conda env create -f environment.yml
conda activate clair
python scripts/editor_server.py
```

Le navigateur s’ouvre sur l’éditeur local. `Ctrl+C` arrête le serveur. Pour essayer sur une copie temporaire :

```sh
python scripts/editor_server.py --demo
```

L’environnement fournit Python 3.12, Node.js 22 et les dépendances Python, y compris celles du MCP et des tests. Node sert à développer et construire le site ; l’éditeur seul n’en a pas besoin. Windows natif n’est pas pris en charge par le verrouillage Python ; utiliser Docker pour l’éditeur.

Pour travailler sur le site, installer également les paquets JavaScript, puis lancer les contrôles :

```sh
npm ci --onnxruntime-node-install-cuda=skip
python scripts/data_cli.py sync
npm run prepare:data
npm test
npm run build
python -m http.server 8080 --directory dist
```

Consulter ensuite <http://localhost:8080>. Le premier build peut télécharger le modèle de recherche ; les suivants réutilisent les vecteurs disponibles en cache. Pour mettre à jour l’environnement après une évolution de `environment.yml` :

```sh
conda env update -f environment.yml --prune
```

Quitter l’environnement avec `conda deactivate`. La publication reste une étape distincte par branche et PR ; consulter [le guide de contribution](../CONTRIBUTING.md).

## Servir le site ailleurs

Après `npm run build`, copier le contenu de `dist/` sur un hébergement statique en conservant les sous-dossiers. Les données et les assets utilisent des chemins relatifs : le site peut être servi à la racine ou dans un sous-dossier. Utiliser HTTPS en production ; `localhost` reste adapté aux essais. GitHub Pages est l’hébergement configuré du projet, sans dépendance à son API pendant la consultation. Les liens vers les fiches GitHub se règlent dans `config.json` (`repository.url` et `repository.ref`). L’IA de Chrome reste une option selon le navigateur et l’appareil.
