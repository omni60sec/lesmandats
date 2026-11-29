# Données et mandats

[Documentation](README.md) · [Guide de contribution](../CONTRIBUTING.md)

Les CSV sont la seule source de données éditable de Clair. Ce guide décrit leur organisation, les opérations en ligne de commande et la création d’un mandat. Pour travailler dans un formulaire, utiliser [l’éditeur local](edition.md). Pour les commandes ci-dessous, préparer d’abord l’environnement virtuel décrit dans le [guide de contribution](../CONTRIBUTING.md).

## Un dossier par mandat, des CSV comme seule référence

Le catalogue `mandats/index.json` décrit les pays et chaque mandat : identifiant, pays, type, titre, personne, fonction, territoire, années et date d’arrêté du bilan. Les données sont dans `mandats/<pays>/<groupe>/<id>/data/csv/`, avec sept tables UTF-8 séparées par des points-virgules. Les guillemets CSV standards préservent les citations contenant des retours à la ligne.

La France est le seul pays enregistré dans l’organisation interne. Le catalogue contient `countries: [{"id":"france","label":"France","code":"FR"}]` et `defaultCountry: "france"`. Chaque mandat français porte `country: "france"`. Le pays désigne le cadre national ; `territory` décrit le périmètre du mandat, par exemple « France » pour la présidence ou le nom d’une commune pour une mairie. Ce niveau de classement reste masqué dans l’interface publique actuelle.

| Type dans le catalogue | Libellé | Groupe de dossiers |
| --- | --- | --- |
| `presidentiel` | Présidentiel | `mandats/france/presidentiels/` |
| `municipal` | Municipal | `mandats/france/municipaux/` |
| `autre` | Autre | `mandats/france/autres/` |

Le corpus existant est [France → Présidentiel → Emmanuel Macron — 2017–2022](../mandats/france/presidentiels/emmanuel-macron-2017-2022/). Le classement détermine son dossier ; son identifiant reste `emmanuel-macron-2017-2022`. Les commandes CLI et les outils MCP utilisent toujours cet identifiant, sans lui ajouter le pays ni le groupe.

Le champ `office` (« fonction ») reste un texte libre, par exemple « Président de la République » ou « Maire ». Le type organise les corpus ; la méthode et les preuves fournies déterminent leur lecture. Pour un mandat municipal, renseigner la personne ou l’équipe indiquée par les sources et préciser les responsabilités dans les données : le classement ne produit pas automatiquement un jugement sur le maire ou son équipe.

| Table | Contenu |
| --- | --- |
| `mesures.csv` | Engagements et objectifs |
| `bilans.csv` | Verdicts, justifications et limites |
| `preuves.csv` | Faits établis et références |
| `citations.csv` | Citations exactes |
| `sources.csv` | Documents et provenance |
| `methode.csv` | Conventions d’évaluation |
| `thematiques.csv` | Liens entre thèmes et mesures |

Un identifiant comme `M-001` appartient à **un mandat précis**. Il peut exister dans plusieurs mandats sans désigner la même mesure. Les sources, documents, alias et bilans restent également dans leur mandat ; il n’existe pas de déduplication globale des sources. Le site conserve la recherche, le chatbot et les favoris dans ce même périmètre. Les résultats ne constituent pas un classement automatique entre fonctions ou périodes différentes.

`sources.csv` décrit les références et génère les fiches de `content/sources/`. Une fiche GitHub n’est pas une copie du document : les originaux facultatifs vont dans `documents/SRC-xxx/`. Le corpus actuel n’en fournit pas. Voir [le guide des sources](sources.md).

## Modifier les données simplement

**Avec une interface :** suivre [l’installation Docker Compose ou Conda](installation.md), puis choisir le mandat, chercher une ligne, modifier ses champs, prévisualiser et appliquer. L’éditeur actualise les CSV et les fiches locales. Le mode démo permet un essai sur une copie temporaire. Voir [le guide de l’éditeur](edition.md).

**Avec les scripts :**

```sh
pip install -r requirements.txt
python scripts/data_cli.py list
python scripts/data_cli.py --mandat ID_DU_MANDAT schema
python scripts/data_cli.py --mandat ID_DU_MANDAT show mesures --query M-001
```

Remplacer `ID_DU_MANDAT` par un identifiant du catalogue. L’option `--mandat` se place avant la commande. Pour modifier une ligne, préparer `operations.json` :

```json
[
  {"action":"update","table":"mesures","id":"M-001","changes":{"Sous-thème":"Accès territorial aux soins"}}
]
```

```sh
python scripts/data_cli.py --mandat ID_DU_MANDAT edit --operations operations.json
python scripts/data_cli.py --mandat ID_DU_MANDAT edit --operations operations.json --apply --expected-revision REVISION_DE_LA_PREVISUALISATION
```

La première commande prévisualise sans écrire. La seconde applique si la révision est encore actuelle. Utiliser `action: "add"` avec `row` pour ajouter, ou `action: "delete"` avec `id` pour supprimer. Une suppression de mesure peut supprimer ses relations avec `cascade: true`, uniquement si cette suppression des éléments dépendants est voulue. Les sources partagées sont conservées.

| Changement | Traitement |
| --- | --- |
| Nouvelle ligne | Ajout |
| Même identifiant, contenu différent | Modification |
| Ligne retirée | Suppression avec contrôle des dépendances |
| Seul l’identifiant change, correspondance exacte et unique | Renommage reconnu, références réparées et alias conservé |
| Plusieurs correspondances possibles | Erreur explicite, aucune fusion arbitraire |
| Texte inchangé | Fiche inchangée et vecteur réutilisé si disponible en cache |

Conserver les identifiants reste préférable. Modifier l’identifiant et le titre en même temps ne prouve pas qu’il s’agit de la même ligne. Ne pas recycler les anciens identifiants. Les alias restent limités au mandat concerné.

Après une édition directe des CSV, `python scripts/data_cli.py sync` vérifie tous les mandats et reconnaît les renommages exacts. Pour n’en traiter qu’un, ajouter `--mandat ID_DU_MANDAT` avant `sync`. Les écritures utilisent un verrou et un contrôle de révision. Les exports CSV de l’éditeur portent le nom du mandat et contiennent les données enregistrées, sans les brouillons.

## Ajouter un mandat

Préparer un fichier `nouveau-mandat.json` avec les métadonnées réelles :

```json
{
  "id": "exemple-mairie-2026",
  "country": "france",
  "type": "municipal",
  "title": "Mandat municipal 2026–2032",
  "person": "Nom de la personne",
  "office": "Maire",
  "territory": "Nom de la commune",
  "startYear": 2026,
  "endYear": 2032,
  "assessmentDate": "",
  "description": ""
}
```

```sh
python scripts/data_cli.py create --metadata nouveau-mandat.json
```

Cette commande crée le mandat vide dans le pays et le groupe indiqués, ses sept CSV et son entrée de catalogue. L’exemple ci-dessus sera rangé dans `mandats/france/municipaux/exemple-mairie-2026/` ; c’est un exemple de commande, pas un corpus déjà ajouté au dépôt. Choisir un `country` enregistré dans `countries` — actuellement `france` — et un `type` parmi `presidentiel`, `municipal` ou `autre`. L’identifiant utilise des minuscules, chiffres et tirets ; il doit être unique dans le catalogue. `endYear` peut être `null` si la fin est inconnue ; `assessmentDate` est vide ou au format `YYYY-MM-DD`. Les mandats déjà présents conservent leurs données. Ajouter ensuite les lignes dans le nouveau mandat, puis préparer les fiches avant la PR.

