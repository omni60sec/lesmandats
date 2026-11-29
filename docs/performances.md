# Chargement et caches

[Documentation](README.md) · [Compatibilité](compatibilite.md) · [Architecture](architecture.md)

Clair reporte le chargement de la recherche jusqu’à son utilisation et réutilise les fichiers inchangés. La navigation charge encore les **données complètes du mandat sélectionné** ; le découpage en groupes concerne les passages et vecteurs du RAG.

## Ce qui se charge

| Action | Chargements nécessaires |
| --- | --- |
| Ouvrir le site ou choisir un mandat | Interface, catalogue et données de consultation du mandat |
| Ouvrir le chatbot pour la première fois | Module RAG et manifeste de recherche ; les bibliothèques du chatbot ne sont pas chargées à l’ouverture de la page |
| Poser une question en mode mots-clés | Passages des groupes thématiques utiles au périmètre choisi |
| Utiliser le mode sémantique ou hybride | Ces passages, leurs vecteurs et le modèle E5 ; le modèle est téléchargé au premier usage si nécessaire |

Le build regroupe les passages par **thème principal**. Une mesure ouverte ou des filtres restreignent les groupes utiles, puis la recherche applique le périmètre exact aux résultats. Cela ne garantit pas un téléchargement limité à une seule mesure : un groupe contient plusieurs mesures et des filtres secondaires peuvent en sélectionner plusieurs. Une recherche large peut charger l’ensemble des groupes du mandat.

Les documents communs à plusieurs thèmes sont dédupliqués par identifiant de passage lors de l’assemblage de l’index. Une sélection vide ne charge aucun groupe ; les questions de décompte prises en charge utilisent les données de la sélection sans ouvrir de groupe RAG. Changer de mandat ou de contexte annule la recherche en cours et ignore ses résultats tardifs. Le téléchargement partagé d’E5 peut toutefois continuer. La génération avec l’IA de Chrome reste facultative et possède son propre modèle, distinct d’E5.

Si l’index sémantique, le chargement ou le calcul d’E5, ou les vecteurs échouent, Clair relance automatiquement la même recherche par mots-clés. Les passages déjà chargés peuvent être réutilisés ; le mandat et les filtres restent inchangés. Le mode réellement utilisé est affiché avec la réponse et conservé dans l’historique de l’onglet. Une annulation ou un changement de contexte ne déclenche pas ce repli.

## Réutiliser sans mélanger les versions

Les fichiers publics portent une empreinte SHA-256 de leur contenu non compressé. Le lecteur vérifie cette empreinte et la taille attendue avant utilisation. Une nouvelle version référence de nouvelles empreintes ; les fichiers inchangés restent réutilisables. Un échec de validation ne remplace pas silencieusement les nouvelles données par un ancien corpus.

Le repli par mots-clés exige lui aussi des passages valides. Si le manifeste, les passages requis ou leur version restent invalides ou indisponibles, l’interface affiche une erreur explicite, sans inventer de résultat ni annoncer à tort qu’aucun passage ne correspond.

Le cache **IndexedDB** conserve les données publiques, manifestes, passages et vecteurs, avec une limite de **128 Mio ou 256 fichiers**. Les fichiers les moins récemment utilisés sont évincés en premier. Si ce stockage est bloqué ou saturé, le lecteur passe par le réseau. Ces limites concernent le stockage persistant, pas toute la mémoire utilisée pendant une recherche.

Les conversations ne sont pas dans ce cache : leur historique reste dans `sessionStorage`, séparé par mandat. Les fichiers du modèle suivent leur propre cache de navigateur. Au build, le cache de vecteurs dépend du texte et du modèle ; il évite de recalculer les passages inchangés quand il est disponible.

## Compression et repli

Le build fournit une variante **Brotli `.br`** des fichiers de données. Le navigateur l’utilise s’il reconnaît la décompression native `brotli`. Si cette fonction est absente ou si le chargement ou la décompression échoue, il reprend le fichier non compressé : JSON pour les données, binaire pour les vecteurs.

Ce mécanisme ne suppose pas que GitHub Pages ou un autre hébergeur ajoute automatiquement un en-tête HTTP de compression. Les deux variantes sont des fichiers statiques, accessibles par des chemins relatifs. Il n’ajoute aucun serveur.

## Mesure sur le corpus actuel

Le build hybride vérifié le **29 novembre 2026** contient **39 groupes** et **5 342 passages uniques**. Avec le cache disponible, les 5 342 vecteurs ont été réutilisés, sans nouveau calcul.

| Fichiers | Taille brute | Variante Brotli | Réduction |
| --- | ---: | ---: | ---: |
| Données de consultation du mandat | 5,75 Mo | 0,61 Mo | 89,4 % |
| Passages RAG, tous groupes cumulés | 4,43 Mo | 0,60 Mo | 86,5 % |
| Vecteurs, tous groupes cumulés | 8,21 Mo | 7,45 Mo | 9,2 % |

Ici, 1 Mo vaut un million d’octets. Ces volumes décrivent ce build, pas le téléchargement obligatoire de chaque visite : le cache et le périmètre choisi changent les fichiers nécessaires. Le téléchargement initial des modèles reste distinct. Le temps réel dépend du réseau, du navigateur et de l’appareil ; le cache peut être évincé et ne garantit pas un fonctionnement entièrement hors ligne.
