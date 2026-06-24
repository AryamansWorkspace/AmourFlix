/* ================================================================
   AMOURFLIX SEASON REGISTRY
   ================================================================
   Single source of truth for the home carousel.
   home.html reads this file to build carousel cards, navigation
   URLs, season overlay details, and carousel geometry — all
   derived automatically from this array.

   TO ADD A NEW SEASON:
     1. Add one entry to AF_SEASONS below.
     2. Create seasons/seasonN.html  (copy seasons/TEMPLATE.html).
     3. Create assets/seasons/sN/    (drop media files here).
     4. Add assets/carousel/sN.jpg   (poster image).
     5. git add . && git commit && git push
        Pre-commit hook generates gallery manifests + media counts.

   FIELDS:
     id       — pageId passed to AmourFlixAudio.init().
     title    — Display label shown on the carousel card and overlay.
     poster   — Filename only (no path) inside assets/carousel/.
                Falls back to extra.jpg if the file is missing.
     url      — Path from root to the season HTML page.
     moments  — Featured moment labels shown in the season overlay.
   ================================================================ */

window.AF_SEASONS = [
  {
    id:      'pre',
    title:   'PRE-SEASON',
    poster:  'pre.jpg',
    url:     'seasons/pre.html',
    moments: ["FABA's", "Tuxedo Night", "Symbiosis", "Three Beans", "Farewell", "Filtr16"]
  },
  {
    id:      'season1',
    title:   'SEASON 1',
    poster:  's1.jpg',
    url:     'seasons/season1.html',
    moments: ["Tales and Spirits"]
  },
  {
    id:      'season2',
    title:   'SEASON 2',
    poster:  's2.jpg',
    url:     'seasons/season2.html',
    moments: ["ORO's", "Rooftop Date", "Stand-Up Night", "Cafe Ose"]
  },
  {
    id:      'season3',
    title:   'SEASON 3',
    poster:  's3.jpg',
    url:     'seasons/season3.html',
    moments: ["Farzi", "Bonte", "High Steaks", "Aakruti Traditional Day", "Pours and Plates"]
  },
  {
    id:      'season4',
    title:   'SEASON 4',
    poster:  's4.jpg',
    url:     'seasons/season4.html',
    moments: ["Turkish House", "Filtr16", "Pratishruti v2"]
  },
  {
    id:      'season5',
    title:   'SEASON 5',
    poster:  's5.jpg',
    url:     'seasons/season5.html',
    moments: ["Romeo Lane"]
  },
  {
    id:      'season6',
    title:   'SEASON 6',
    poster:  's6.jpg',
    url:     'seasons/season6.html',
    moments: ["Little Owl"]
  },
  {
    id:      'season7',
    title:   'SEASON 7',
    poster:  's7.jpg',
    url:     'seasons/season7.html',
    moments: ["Match Day Date", "Arcade", "Gelato", "Raasta Rooftop"]
  }
];
