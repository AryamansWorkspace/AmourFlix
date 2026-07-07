/* ================================================================
   AMOURFLIX VAULT REGISTRY
   ================================================================
   Single source of truth for the Vault's category cards.
   vault.html reads this file to build the card carousel — no
   hardcoded HTML per category.

   TO ADD A NEW VAULT CATEGORY:
     1. Add one entry to AF_VAULT below.
     2. Create vault/<id>.html          (copy an existing vault page).
     3. Create assets/vault/<id>/       (drop gallery media here).
     4. Create assets/audio/vault/<id>/ (drop song1.mp3, song2.mp3... here).
     5. git add . && git commit && git push
        Pre-commit hook generates gallery + audio manifests automatically.

   FIELDS:
     id          — pageId suffix passed to AmourFlixAudio.init() as
                   'vault-<id>' and used as the audio folder name
                   under assets/audio/vault/.
     title       — Display label shown on the card and page header.
     poster      — Filename only (no path) inside assets/vault/covers/.
                   Falls back to assets/carousel/extra.jpg if missing.
     page        — Path from root to the vault category HTML page.
     audioFolder — Folder name under assets/audio/vault/ (matches id).
   ================================================================ */

window.AF_VAULT = [
  {
    id:          'cosas-locas',
    title:       'Cosas Locas',
    poster:      'cosas-locas.jpg',
    page:        'vault/cosas-locas.html',
    audioFolder: 'cosas-locas'
  },
  {
    id:          'mi-chica',
    title:       'Mi Chica',
    poster:      'mi-chica.jpg',
    page:        'vault/mi-chica.html',
    audioFolder: 'mi-chica'
  }
];
