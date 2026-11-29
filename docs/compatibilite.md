# Utiliser Clair dans un navigateur

État vérifié le 29 novembre 2026. Les conditions de Chrome peuvent évoluer : la disponibilité réelle est toujours vérifiée sur l’appareil.

## Deux modèles, deux rôles

`multilingual-e5-small` transforme les textes en vecteurs pour trouver des passages proches par le sens. La variante `Xenova` fournit les poids ONNX utilisables avec Transformers.js. Le choix privilégie le français, un modèle multilingue compact et l’exécution locale sans serveur. Ce n’est pas une affirmation qu’il est le meilleur modèle possible pour tous les corpus.

Gemini Nano, intégré à Chrome via la Prompt API, rédige ensuite la réponse à partir des passages retrouvés. La liste actuelle des API intégrées de Chrome ne propose pas d’API d’embeddings pour remplacer E5 dans cette architecture. Le modèle de recherche doit être identique lors de l’indexation et lors des questions.

GitHub Actions calcule les vecteurs des documents en avance. Le navigateur charge les groupes de passages utiles au contexte, ainsi que leurs vecteurs en mode sémantique ou hybride, puis calcule le vecteur de chaque question. Orama combine le classement sémantique avec les mots-clés. Les mots de la question et les passages sont traités sur l’appareil ; Hugging Face sert les fichiers du modèle au téléchargement, pas les réponses.

La version utilisée d’E5 représente environ 130 Mio de fichiers modèle et tokenizer dans notre cache, dont 113 Mio de poids quantifiés. Le premier usage télécharge ces fichiers, ainsi que le moteur d’exécution et les données du site. Le navigateur les conserve ensuite dans son cache, tant qu’il ne les évince pas. Le code utilise WebAssembly sur CPU et ne nécessite pas WebGPU.

Les données publiques disposent aussi d’un cache IndexedDB vérifié par empreinte et de variantes Brotli lorsque la décompression native est disponible. Un stockage bloqué ou une compression non prise en charge entraîne un repli réseau ou non compressé. Voir [le détail des chargements et caches](performances.md) ; le téléchargement des modèles reste distinct.

## Niveaux de fonctionnement

| Fonction | Conditions | Si indisponible |
| --- | --- | --- |
| Navigation, filtres et mots-clés | Navigateur récent avec JavaScript ; ordinateur ou mobile | Les fonctionnalités nécessitant JavaScript ne sont pas disponibles sans lui |
| Recherche sémantique et hybride | WebAssembly compatible avec le moteur, mémoire disponible et téléchargement initial du modèle | Reprise automatique par mots-clés, annoncée dans la réponse, avec le même mandat et les mêmes filtres |
| Réponse rédigée avec les passages | Chrome 148+ sur ordinateur compatible et `LanguageModel.availability()` disponible pour le français | Les passages, références et liens restent consultables sans génération |

Pour Gemini Nano, Google indique : Windows 10/11, macOS 13+, Linux ou Chromebook Plus ; **22 Go libres** sur le volume du profil Chrome ; **CPU avec au moins 16 Go de RAM et 4 cœurs, ou GPU avec strictement plus de 4 Go de VRAM** ; connexion non limitée pour le téléchargement initial. Les API utilisant ces modèles ne prennent pas actuellement en charge Android, iOS et les Chromebook hors gamme Plus. Les 22 Go sont une condition d’éligibilité, pas la taille du modèle.

La recherche E5 n’a pas les mêmes prérequis que Nano. Nous n’avons pas encore établi un minimum universel de RAM ni qualifié tous les modèles de téléphone : vitesse et mémoire disponible varient. Les contrôles réels et le repli par mots-clés priment sur une détection par nom de navigateur.

L’absence d’index sémantique, un échec de chargement ou de calcul d’E5, ou des vecteurs indisponibles déclenchent cette reprise automatique. Le mode effectivement utilisé est indiqué avec la réponse et conservé dans l’historique de l’onglet. Le périmètre ne s’élargit pas : mandat, mesure et filtres restent les mêmes. Une annulation ou un changement de contexte arrête la recherche sans déclencher de reprise.

Le repli suppose des passages valides de la bonne version, chargés du cache ou du réseau. Si les données requises, le manifeste ou leur version ne peuvent pas être validés, Clair affiche une erreur explicite ; il ne présente pas cet échec comme une absence de résultat.

Les synthèses sont des réponses d’IA à vérifier dans les références. Sans Nano, Clair fournit les passages et leurs références. Un échec de génération conserve aussi les passages trouvés. Aucun repli vers une API payante n’est activé.

## Coûts

Le dépôt est public. Les protections de branche sont disponibles avec GitHub Free, les runners GitHub Actions standards sont gratuits pour les dépôts publics et GitHub Pages convient au site statique. Aucun abonnement d’IA ni clé API n’est nécessaire pour la recherche et la génération locales.

Les limites de stockage, cache, artefacts et hébergement restent applicables ; les runners de grande taille sont payants. Le workflow utilise un runner Ubuntu standard. Chaque mandat possède ses données et son index ; les modèles et les vecteurs inchangés peuvent être réutilisés en cache. Aucune option payante supplémentaire n’est activée par le projet.

## Sources techniques

- [Prompt API et matériel requis](https://developer.chrome.com/docs/ai/prompt-api)
- [Liste des API intégrées de Chrome](https://developer.chrome.com/docs/ai/built-in-apis)
- [Poids ONNX Xenova](https://huggingface.co/Xenova/multilingual-e5-small)
- [Modèle original multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small)
- [Transformers.js et exécution WebAssembly](https://huggingface.co/docs/transformers.js/index)
- [Protection des branches GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- [Facturation GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
