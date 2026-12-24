# TOME9, nouveautés du jour

Chaque jour, ce programme demande à la BnF les notices qu'elle vient de créer, les compare au catalogue
de l'app, et écrit `public/nouveautes.json`. L'app télécharge ce fichier toute seule : ni build, ni Apple.

```
npm test                          # contrôles
npm run jour                      # un passage, 12 jours en arrière
node jour.mjs --jours=40          # rattraper une longue interruption
node jour.mjs --sans-reseau       # refaire le fichier sans rien demander à la BnF
```

Node 22 ou plus et `curl`. Aucune dépendance à installer.

## Ce que le fichier contient

- Les tomes de plus d'une série connue, reconnue à son titre et à un auteur commun.
- Les œuvres nouvelles, dont on est sûr que ce sont des BD, mangas ou comics.
- Les jaquettes trouvées, et les ISBN pour l'import.

Il ne fait qu'**ajouter**. Il ne change aucun identifiant et ne baisse aucun nombre de tomes, donc aucune
note ne peut se déplacer. Dans le doute, une notice est laissée de côté, et le passage affiche combien.

Un écart anormal d'un jour à l'autre arrête le passage : le fichier de la veille reste en place.
`--forcer` passe outre, après vérification.

- Les sorties datées (`sorties`) et les tomes arrivés depuis 45 jours (`arrivees`), lus depuis l'app 1.16. Les
  versions d'avant les ignorent.

## Annoncer une sortie

La BnF date rarement un livre à l'avance. Les autres dates sont dans `donnees/annonces.json`, relues une par
une : œuvre, tome, date (`2027-01-06`, `2027-01` ou `2027`) et l'adresse des pages qui l'annoncent. Deux
sources concordantes, ou l'éditeur lui-même. Dans le doute, ou si deux pages se contredisent, on n'annonce pas.

Ne pas recopier le calendrier d'un site : les conditions de Glénat et de Manga-News l'interdisent, et le
fichier ne doit contenir que des dates isolées. Une annonce passée depuis 45 jours disparaît seule de l'app, et
peut alors être retirée d'ici. Une ligne mal écrite arrête le passage et garde le fichier de la veille.

## Corriger à la main

Dans `donnees/corrections.json` :

- `retirer` : identifiants de notices (`cb…`) à ne plus proposer. Une œuvre déjà publiée est cachée, sauf
  chez ceux qui l'ont notée.
- `limiter` : `{ "bnf-cb…": 12 }`, nombre de tomes à ne pas dépasser.
- `titres` : `{ "bnf-cb…": "Titre corrigé" }`, pour une œuvre nouvelle.

## Mise en ligne

`.github/workflows/jour.yml` lance le passage chaque matin sur GitHub et enregistre le résultat. L'app doit
être construite avec l'adresse du fichier :

```
EXPO_PUBLIC_NOUVEAUTES_URL=https://…/nouveautes.json
```

## Quand le catalogue embarqué change

1. Copier `catalogue.json`, `catalogue-bnf.json`, `isbn.json` et `correspondances.json` de
   `src/data/` de l'app dans `donnees/app/`.
2. Les œuvres déjà publiées ici (`bnf-cb…`) doivent **garder leur identifiant** dans le nouveau catalogue, ou
   figurer dans `correspondances.json`. Sinon, les notes posées dessus n'auraient plus d'œuvre.
3. Si la version des identifiants change, les anciennes apps ignorent le nouveau fichier et gardent leur
   dernier. Pour les servir encore, publier l'ancien et le nouveau à deux adresses.

Source des notices : Bibliothèque nationale de France, licence ouverte Etalab.
