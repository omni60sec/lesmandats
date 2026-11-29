# Versions et journal des changements

[Documentation](README.md) · [Journal des changements](../CHANGELOG.md) · [Contribuer](../CONTRIBUTING.md)

Clair utilise **une seule version pour le projet**, déclarée dans `package.json` et reportée dans `package-lock.json`. Les mandats n’ont pas de versions applicatives séparées : leurs empreintes de corpus servent à vérifier la cohérence des données et de la recherche.

La première release prévue est **1.0.0**. Le numéro déclaré et la configuration de présentation du site ne créent aucun tag ni aucune release. Une mise en ligne sur Pages et une GitHub Release sont deux actions distinctes.

## Choisir le numéro

| Changement | Niveau | Exemple après 1.0.0 |
| --- | --- | --- |
| Correction compatible, ajustement documentaire ou correction de données | `patch` | 1.0.1 |
| Fonctionnalité nouvelle compatible avec les usages et formats existants | `minor` | 1.1.0 |
| Changement incompatible qui impose une migration ou modifie les contrats existants | `major` | 2.0.0 |

Pour une release regroupant plusieurs changements, retenir le niveau le plus élevé. Chaque PR complète **Non publié** dans le [changelog](../CHANGELOG.md), sous Ajouts, Modifications, Corrections ou Suppressions. Décrire les effets utiles ; un historique de commits n’est pas nécessaire. Plusieurs PR peuvent être regroupées dans une version.

## Préparer une release dans une branche

Pour la première release, conserver **1.0.0**, déjà déclarée. Pour les suivantes, exécuter **une seule** des commandes selon le changement :

```sh
npm version patch --no-git-tag-version
npm version minor --no-git-tag-version
npm version major --no-git-tag-version
```

Ces commandes mettent à jour les fichiers de version sans créer de commit ni de tag. Vérifier ensemble `package.json` et `package-lock.json` dans le diff.

Lorsque la publication est planifiée, déplacer les entrées concernées sous un titre daté, par exemple `## 1.0.0 — YYYY-MM-DD`, avec la date retenue. Conserver **Non publié** pour les changements suivants et retirer sa mention de version prévue. Ne pas inventer de date tant que la publication n’est pas planifiée.

Inclure la version et le journal dans la même PR, puis suivre les [contrôles et règles de contribution](../CONTRIBUTING.md#préparer-et-faire-relire-la-pr). Une section préparée ne constitue pas une release publiée.

## Publier après la fusion

1. Après fusion dans `main`, vérifier le succès de la CI pour **le commit exact à publier**. Vérifier aussi le déploiement Pages si cette version est annoncée comme disponible sur le site.
2. Retenir le SHA du commit de `main` contenant la version et le changelog approuvés. Le rebase change les SHA de la branche PR. Si `main` avance ensuite, conserver le SHA validé pour cette release.
3. Dans [GitHub Releases](https://github.com/omni60sec/lesmandats/releases), créer le tag `v1.0.0` et la release **Clair 1.0.0** sur ce commit. Copier les notes correspondantes du changelog et relire avant publication. Pour une version suivante, remplacer le numéro.

Avec le CLI GitHub, préciser explicitement le SHA :

```sh
gh release create v1.0.0 --repo omni60sec/lesmandats --target SHA_DU_COMMIT_VALIDE --title "Clair 1.0.0" --notes-file NOTES_DE_VERSION.md
```

Remplacer les deux valeurs de substitution ; `NOTES_DE_VERSION.md` est un fichier local contenant les notes relues. Si le tag existe déjà, vérifier qu’il pointe sur le SHA retenu. Ne pas déplacer un tag publié : corriger dans une nouvelle version.

La création d’une release reste manuelle. GitHub Pages est publié par le workflow de `main`, indépendamment des tags ; voir [l’architecture et la publication](architecture.md#github-et-github-pages).
