# Sources, fiches GitHub et documents

[Documentation](README.md) · [Données et mandats](donnees.md)

Une **fiche de source** est une notice qui décrit un document et sa provenance. Dans Clair, elle est générée depuis `sources.csv` et conservée dans `content/sources/SRC-xxx.md`. Ce fichier est lisible sur GitHub ; il ne constitue pas une copie intégrale du document référencé.

## Quel lien ouvrir ?

| Lien ou fichier | Ce qu’il permet de consulter |
| --- | --- |
| Source originale | Le document ou la page chez son éditeur, via l’URL renseignée dans les données |
| Capture archivée | Un exemplaire externe à la date de capture indiquée, si un lien d’archive est fourni |
| Fiche source sur GitHub | La notice du dépôt : références, provenance et mesures liées |
| Fiche mesure sur GitHub | L’engagement, son bilan et ses références regroupés dans la fiche générée de la mesure |
| Copie dans `documents/` | Un fichier effectivement ajouté au dépôt, lorsqu’il est disponible |

Pour lire le texte complet, ouvrir d’abord la source originale ou sa capture. Pour comprendre comment la source est référencée dans Clair, ouvrir **Fiche source sur GitHub**. Le chatbot peut proposer **Fiche mesure sur GitHub** pour un passage de mesure ou de bilan sans source directement associée. Les liens externes sont repris des données ; leur présence ne garantit pas leur disponibilité.

Dans un build de publication GitHub Actions, les liens vers les fiches ciblent le commit construit : ils restent liés à cette version des données. Un build local utilise la branche `main` comme référence.

## État actuel du corpus

Le corpus Macron 2017–2022 contient **1 121 sources référencées** dans les CSV et leurs [fiches générées](../mandats/france/presidentiels/emmanuel-macron-2017-2022/content/sources/). Son [manifeste de préparation](../mandats/france/presidentiels/emmanuel-macron-2017-2022/data/normalized/manifest.json) indique `documents: []` : aucun document original n’a été fourni dans le dossier documentaire du dépôt.

La recherche utilise donc actuellement les textes des CSV : mesures, bilans, preuves et citations. Les fiches GitHub ne sont pas des « clones » archivés des 1 121 documents. Une URL ou un nom de fichier mentionné dans une cellule ne télécharge pas ce document.

Par exemple, la [fiche SRC-044 — Territoires](../mandats/france/presidentiels/emmanuel-macron-2017-2022/content/sources/SRC-044.md) reprend la référence d’origine et une capture externe. Les chemins `Fiches/territoires.html` et `Textes/Fiches/territoires.txt` mentionnés dans les données décrivent des fichiers référencés ; ces fichiers ne sont pas présents dans le dossier documentaire actuel du dépôt.

## Ajouter une copie documentaire

Placer le fichier correspondant à une source existante dans :

```text
mandats/<pays>/<groupe>/<id>/documents/SRC-xxx/nom-du-document.ext
```

Conserver l’identifiant de source du mandat concerné et renseigner sa provenance dans `sources.csv` : URL d’origine, capture éventuelle, date, repère et nom du fichier. Ajouter uniquement un document dont la présence dans le dépôt public est autorisée ; ne pas inventer de copie ou de source manquante.

La préparation lit les formats `.txt`, `.md`, `.pdf`, `.html` et `.htm`. Un texte ou une transcription fourni dans le dossier est préféré aux autres formats pour éviter de compter deux fois le même contenu. Pour un PDF sans texte extractible, fournir une transcription ou un OCR ; la préparation ne réalise pas elle-même cet OCR.

Lancer `npm run prepare:data`, examiner le manifeste et les passages produits, puis suivre la [procédure de contribution](../CONTRIBUTING.md). Le document et ses sorties préparées passent par la même PR que les données. Aucune URL n’est aspirée automatiquement ; l’ajout d’une fiche de référence ne déclenche pas d’archivage externe.
