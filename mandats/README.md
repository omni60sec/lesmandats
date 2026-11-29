# Mandats documentés

Les corpus sont classés par **pays → type de mandat → mandat**. Chacun conserve ses engagements, bilans, preuves, sources et documents. Le [catalogue](index.json) décrit les pays et les mandats disponibles.

## Pays disponible

| Pays | Corpus documenté |
| --- | --- |
| **[France](france/)** | [Emmanuel Macron — mandat présidentiel 2017–2022](france/presidentiels/emmanuel-macron-2017-2022/) |

La France est le seul pays enregistré actuellement. Aucun autre pays ou mandat municipal n’est ajouté à titre d’exemple.

## Organisation

Le catalogue contient `countries`, `defaultCountry` et les mandats. Le champ `country` rattache chaque mandat à un pays ; `territory` décrit son périmètre, par exemple une commune. Ces informations ont des rôles distincts.

| `type` dans le catalogue | Groupe à l’intérieur du pays |
| --- | --- |
| `presidentiel` | `presidentiels/` |
| `municipal` | `municipaux/` |
| `autre` | `autres/` |

Les dossiers sont créés lorsque des mandats y sont ajoutés. Chaque mandat contient `data/csv/` pour ses sept tables éditables, `documents/` pour les sources fournies, puis `data/normalized/` et `content/` pour les sorties générées.

Le type sert au classement ; la fonction précise reste libre dans `office`. Une mesure `M-001` appartient à son mandat. Ni le pays ni le type ne déterminent automatiquement une méthode ou un verdict.

Pour ajouter un mandat réel, utiliser [l’éditeur local](../docs/edition.md) ou le [guide des données](../docs/donnees.md#ajouter-un-mandat). Les preuves, réserves et responsabilités d’une personne ou d’une équipe doivent être documentées dans ce corpus.
