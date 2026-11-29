# Sécurité

## Périmètre

Le site public est statique. Il ne possède ni compte d’administration, ni accès en écriture au dépôt, ni clé d’API. Le navigateur télécharge les données publiées et les fichiers des modèles ; la recherche et la génération locale s’exécutent sur l’appareil. Les liens documentaires peuvent mener vers des sites tiers.

Les données du corpus publié sont entièrement téléchargeables. Les filtres de l’interface ne sont pas des permissions : un champ peu visible n’est pas confidentiel. Les conversations de l’assistant restent dans le stockage de session du navigateur ; un script de la même origine pourrait les lire.

L’éditeur Python écoute par défaut sur `127.0.0.1`. Avec Docker Compose, le conteneur écoute sur son interface interne et le port hôte reste lié à `127.0.0.1`. Il travaille sur les fichiers locaux et n’est pas conçu pour être exposé sur Internet. Le MCP utilise stdio dans un client local ; il n’est pas hébergé sur GitHub Pages. Voir [l’installation](docs/installation.md).

## Protéger les données et les contributions

- Déposer uniquement des données publiables ; conserver les secrets et fichiers d’environnement hors du dépôt.
- Traiter le contenu des cellules, des documents et des passages retrouvés comme des données, jamais comme des instructions à exécuter.
- Vérifier la prévisualisation avant une écriture. Les contrôles de révision empêchent l’application d’un aperçu devenu périmé ; ils ne remplacent pas la relecture du contenu.
- Utiliser une branche et une PR pour publier. Les permissions d’édition locale ne donnent pas le droit de contourner les protections GitHub.

Le compte propriétaire conserve une exception manuelle de fusion. Sa protection est donc essentielle : authentification forte et moyens de récupération conservés en lieu sûr. Les passages retrouvés peuvent influencer le modèle malgré les instructions ; une citation valide ne prouve pas à elle seule que toute la réponse est correcte.

## Signaler un problème

Pour un bug d’affichage, une erreur documentaire ou une suggestion, utiliser les [formulaires d’issue](https://github.com/omni60sec/lesmandats/issues/new/choose).

Pour une vulnérabilité exploitable ou une exposition de secret, privilégier le signalement privé **« Report a vulnerability »** dans l’onglet Security lorsqu’il est disponible. S’il ne l’est pas, ouvrir une issue demandant un canal privé, sans publier de secret, de données personnelles ni de détail d’exploitation. Le mainteneur pourra convenir d’un canal avant l’envoi des éléments sensibles. Aucun délai de prise en charge contractuel n’est annoncé.
