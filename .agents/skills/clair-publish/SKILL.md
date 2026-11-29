---
name: clair-publish
description: Modifier, tester et publier le site Clair et sa recherche sémantique ou hybride depuis le dépôt GitHub lesmandats. Utiliser pour le sélecteur de mandat, les filtres, le chatbot contextuel, les embeddings et le workflow GitHub Pages.
---

# Publier Clair

1. Lire `AGENTS.md`, `package.json`, `config.json`, `mandats/index.json` et `.github/workflows/publish.yml`. Vérifier `git status` et le HEAD distant ; préserver le travail existant. Travailler dans une branche dédiée, jamais directement sur `main`.
2. Pour les données, suivre `clair-data`. Modifier `web/` pour la consultation et `editor/` pour l’éditeur local. Ne pas éditer manuellement `dist/`, les index, ni les JSON et fiches générés des mandats.
   Conserver le classement interne par pays et type défini dans `mandats/index.json`. Utiliser le résolveur Python pour les chemins de stockage ; les URL publiques conservent l’identifiant du mandat. Afficher le type et respecter `showCountries: false` pour masquer le pays dans l’interface publique. Les liens GitHub désignent les fiches du commit publié ; ne pas les présenter comme des copies intégrales de pages externes.
3. Exécuter `python scripts/data_cli.py sync`, `npm run prepare:data`, `npm test`, puis `npm run build`. Vérifier tous les mandats du catalogue. Réutiliser le cache de vecteurs : il dépend du texte et du modèle. Committer le catalogue et les CSV, état, alias, JSON et fiches modifiés par la préparation ; la CI exige des sorties cohérentes.
4. Vérifier la version de corpus des index et données de chaque mandat. Tester une recherche sémantique, une hybride, une sélection vide, une question contextuelle et un changement de mandat. Vérifier que `M-001` dans un corpus ne récupère ni résultats, favoris, citations ni conversation d’un autre. Ne pas annoncer la génération Chrome comme testée si seule la recherche fonctionne.
5. Examiner le diff et ouvrir une PR vers `main`. Vérifier que la branche contient la dernière version de sa cible ; si elle avance, rebaser et relancer la CI. Exiger deux revues approuvées et `clair-validation` réussi avant fusion. S’arrêter tant que ces conditions manquent ; ne pas s’auto-approuver ni contourner les protections.
6. Effectuer uniquement la fusion par rebase autorisée. Le push issu de cette fusion déclenche le déploiement ; vérifier les jobs et l’URL retournée. Une PR ne publie pas en production. L’exception de contournement réservée au propriétaire est uniquement manuelle ; les agents ne l’utilisent pas à sa place.

## Règles techniques

- Servir des fichiers statiques sur GitHub Pages. Exécuter le RAG dans le navigateur ; garder le MCP et l’éditeur sur la machine locale. Ne pas ajouter de token GitHub, clé API ou mot de passe au code public.
- Relire la cible distante avant le rebase ; ne jamais forcer `main`. Garder la CI sans commit/push, avec `contents: read` pour la validation. Refuser les sorties générées périmées.
- Exécuter le contrôle sur toutes les PR vers `main`, sans filtre de chemins. Conserver le contrôle d’ascendance de la cible courante et la protection exigeant une branche à jour lors de la fusion.
- Maintenir une configuration partagée pour le modèle, sa révision, sa dimension, son pooling et ses préfixes. Un changement de modèle invalide le cache correspondant.
- Restreindre les candidats au mandat et aux filtres avant classement. Montrer le contexte du chatbot ; conserver les réserves avec les extraits. Une même famille de filtre combine ses valeurs par OU, plusieurs familles par ET.
- Ne pas élargir silencieusement une sélection vide, mélanger les historiques de mandats ou comparer automatiquement leurs taux. Conserver un repli explicite par mots-clés sans le présenter comme une recherche sémantique.
- Exporter uniquement les CSV enregistrés du mandat sélectionné, avec un nom d’archive contextualisé. Ne pas publier les brouillons de l’éditeur.
