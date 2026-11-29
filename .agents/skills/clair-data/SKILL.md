---
name: clair-data
description: Lire, ajouter, corriger et supprimer les mesures, bilans, preuves, citations et sources de Clair, ou créer un mandat. Utiliser pour les CSV canoniques du dépôt lesmandats, le choix du mandat, les relations et les renommages d’identifiants.
---

# Modifier les données de Clair

1. Lire `AGENTS.md` et `mandats/index.json` ou appeler `clair_mandats`. Déterminer le pays et le mandat à partir de la demande. Le registre des pays du catalogue fait référence ; seule la France est actuellement renseignée. Si plusieurs mandats restent possibles, clarifier ce point avant l’écriture. Ne jamais assimiler deux identifiants identiques de mandats différents.
2. Lire le schéma et les lignes concernées avec `python scripts/data_cli.py --mandat ID schema` et `show`, ou `clair_schema` et `clair_rows` avec `mandat_id`. Examiner les dépendances. Répéter le mandat à chaque appel ; il n’existe aucune sélection de session implicite.
3. Préparer un lot JSON avec les slugs et colonnes exacts du schéma :

```json
[
  {"action":"update","table":"mesures","id":"M-001","changes":{"Mesure":"Intitulé demandé"}}
]
```

Pour ajouter, utiliser `action: "add"` et `row`. Pour supprimer, utiliser `action: "delete"` et `id`. La cascade est une option explicite sur une mesure ; elle ne supprime pas les sources partagées. Lire les clés propres aux tables `citations`, `thematiques` et `methode` dans le schéma.

4. Prévisualiser avec `clair_preview_changes(operations, mandat_id)` ou `data_cli.py --mandat ID edit --operations fichier.json`. Examiner les changements, alias et relations. Une prévisualisation ne doit rien écrire.
5. Appliquer le lot autorisé au même mandat avec la révision exacte de la prévisualisation. En MCP, utiliser `clair_apply_changes` ; en CLI, ajouter `--apply --expected-revision REVISION`. Les révisions MCP sont liées au mandat et ne se substituent pas aux révisions CLI. Si la révision est périmée, relire et prévisualiser ; ne pas réessayer aveuglément avec une valeur fraîche.
6. Exécuter `python scripts/data_cli.py sync`, `npm run prepare:data` et les tests. Examiner le diff, puis committer dans une branche le catalogue et les CSV, état, alias, JSON et fiches modifiés. Suivre `clair-publish` pour la PR et ses deux revues. Ne jamais pousser directement sur `main`.

## Identifiants et corpus

- Éditer uniquement les CSV du corpus résolu par le catalogue : `mandats/<pays>/<type-de-mandat>/<id>/data/csv/*.csv`, avec les dossiers `presidentiels`, `municipaux` ou `autres`. Utiliser les résolveurs de `scripts/mandates.py` plutôt que construire un chemin à partir d’un titre. Les anciens chemins restent lisibles. L’état, les alias, `data/normalized/` et `content/` sont gérés par les scripts. Les sept CSV représentent l’état complet du mandat.
- Conserver les identifiants autant que possible. Reconnaître un renommage uniquement si tous les autres champs correspondent exactement à une unique ancienne ligne. Préserver ses alias et références dans ce mandat.
- Ne pas fusionner sur une ressemblance, recycler un ancien identifiant ou déduire une identité d’un changement simultané de titre et d’identifiant.
- Conserver sources et documents dans leur mandat. Ne pas dédupliquer globalement des `SRC-001` ou relier une preuve à une source d’un autre corpus.
- Préserver citations exactes, limites, provenance et état des preuves. Ne pas transformer une absence de preuve en verdict « Non tenu ».
- Créer un mandat avec l’éditeur ou `python scripts/data_cli.py create --metadata fichier.json`. Renseigner `id`, `country`, `type`, `title`, `person`, `office`, `territory`, `startYear`, `endYear`, `assessmentDate`, `description` avec les informations fournies. Choisir `country` dans le catalogue ; distinguer ce pays du territoire précis. Le type vaut `presidentiel`, `municipal` ou `autre` ; la fonction reste libre. La création produit sept tables vides ; elle ne copie pas les engagements du mandat précédent. Consulter `docs/donnees.md` pour le format des métadonnées.

Lire `docs/ai.md` pour le MCP local. Le connecteur GitHub peut lire ce guide et préparer une branche ; aucun serveur MCP hébergé n’est nécessaire.
