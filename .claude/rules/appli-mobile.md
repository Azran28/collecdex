---
paths:
  - "css/*.css"
  - "index.html"
  - "js/app.js"
  - "js/onboarding.js"
  - "js/install.js"
  - "js/util.js"
  - "js/views/home.js"
  - "js/views/settings.js"
  - "sw.js"
  - "manifest.webmanifest"
---
# Appli mobile, lancement, Play Store, service worker

## CSS téléphone
- Bloc « APPLI MOBILE » dans `css/07-appli-mobile.css` (tout sous `max-width: 760px`, le PC ne change pas). `.m-hide` / `.d-hide`, `.hscroll` (rangée qui défile jusqu'au bord, accueil : `.cards`, `.grid-auto`, `.licences`). `body[data-view]` = vue en cours. Accueil : `.home-flow` réordonné par `order`. `.app` garde `calc(72px + env(safe-area-inset-bottom))` en bas (barre du bas ≈ 63 px).
- **Styles découpés (v3.42)** : l’ancien `style.css` (3 169 lignes) = 10 fichiers `css/01-base.css` … `css/10-capturer.css`, chargés dans cet ordre par `index.html` (et `labo.html`). **L’ordre compte** (une règle plus bas l’emporte à égalité) : on n’a rien déplacé, les morceaux bout à bout redonnent l’ancien fichier. Nouveau bloc → à la fin du fichier de son sujet s’il doit gagner sur ce qui précède, sinon dans `10-capturer.css` (le dernier) ; nouveau gros sujet → nouveau fichier `11-….css` ajouté après les autres dans `index.html` (avec `?v=`, le service worker le garde tout seul). Garder chaque fichier sous ~500 lignes.
- Flèche retour `#nav-back` montrée hors des onglets `TABS` de `app.js` ; `history.state.d` = profondeur → `history.back()` si > 0, sinon dernier lien de `.breadcrumb` (caché sur téléphone mais gardé dans chaque page).
- **Ressenti d'appli (v3.97, `css/15-appli.css` + `app.js`)** : titre de la page (1er `h1` de `#app`) dans `#nav-title` à côté de la flèche, montré (`.topbar.show-title`) quand le `h1` sort de l'écran ; `body.scrolled` = ombre sous la barre ; glissement `.pg-fwd` / `.pg-back` / `.pg-tab` sur `#app` (pas pour `scan` ni `match`, retiré après 0,4 s) ; position gardée par page de l'historique (`scrollMem`, `scrollRestoration = 'manual'`) et rendue au retour ; toucher l'onglet ouvert = remonter en haut ; pas de sélection de texte hors champs (`.selectable` pour en autoriser une).
- **Pas de `backdrop-filter` sur un parent de la barre du bas** (ça la fait remonter en haut).
- `:hover` reste collé après un appui : pas de couleur qui rend un texte illisible ; effets qui dévoilent quelque chose sous `@media (hover: hover) and (pointer: fine)` ; images des cartes manquantes : `-webkit-touch-callout: none` + `contextmenu` bloqué.
- **Mode sombre du téléphone (v2.50)** : toujours le même aspect. `<meta name="color-scheme" content="dark only">` + `:root { color-scheme: dark only }` (et un bloc `prefers-color-scheme` neutre, signal pour Samsung Internet). **Ne jamais ajouter de règle qui dépend de `prefers-color-scheme`.** Tester : `resize_window` avec `colorScheme` dark puis light → même rendu.

## Lancement (v2.74)
Tous les `<script>` ont `defer` (sinon ~5 s après chaque mise à jour). **Chargement à la demande (v3.07)** : groupes `reco` (recognizer*, visual), `scan`, `match` (battle, battle-cards, duel, match*), `import` (importer, views/import) = `<script type="text/plain" data-lazy="groupe" data-src="…?v=…">` dans `index.html` (stamp et `sw.js` les voient) ; `app.js › LAZY` charge les groupes d'une page avant `render` ; ailleurs `await App.need('reco')` avant d'appeler `App.recognizer` (vitrine › `computeTrust`). Ce qui sert hors de ces pages va dans un fichier chargé au démarrage (`App.ui.fillSetSelect`, `App.ui.IMPORT_SOURCES`). Écran `#splash` (HTML + `<style>` en tête de `index.html`, téléphone seulement), retiré par `app.js` après le 1er `route()` (≤ 2,5 s). Session lue tout de suite par `cloud.js` (voir `supabase.md`). Version : `<meta name="app-version">` (pas de script en ligne, CSP).

## Présentation de l'appli (v2.44, `js/onboarding.js`)
`App.onboarding` : `maybeShow()` au début du démarrage, seulement si `max-width: 760px` et `localStorage.onboarded1` absent ; `show()` depuis Paramètres `#p-onboard`. Écrans = défilement horizontal natif (`.ob-track`, scroll-snap), écran visible = `.ob-slide.on`. Dessins en CSS (`.ob-card`, `--h` = teinte) ; bloc « PRÉSENTATION DE L'APPLI » à la fin de `style.css`, `z-index` 7000. Scènes alternées par `visibility` en images clés ; **pas d'animation d'opacité** (l'aperçu les gèle). Revoir : `localStorage.removeItem('onboarded1')`.
Mode d'emploi de Capturer (v2.46) : `open(slides, key, label, last)`, `scanSlides`, clé `onboardedScan1`, `maybeShowScan()` au rendu de `#/scan` (pas si `#ob` ouvert), bouton `#sc-help` (`.d-hide`) → `showScan()`. Scènes en 3 temps (`obT1…3`, `obMT1…3`), carte qui se retourne (`.ob-flip-in`, dos `.ob-back`).

## Version Play Store (v2.78)
`App.play` (`util.js`) vrai si l'adresse contient `?app=play` (`https://azran28.github.io/collecdex/?app=play` dans l'appli Android / TWA), ou referrer `android-app://`, mémorisé dans `sessionStorage` (`cdx-play`) ; `?app=web` l'annule ; classe `flavor-play` sur `<html>`. Dans cette version : pas de capsules (route → accueil, pastille et bloc cachés, pas d'appel `capsule_status`, avatar Pokémon ignoré, choix d'avatar retiré, notification « capsules » retirée), pas de bouton « Installer ». **Nouvelle fonction liée aux capsules ou aux images officielles des Pokémon → penser à `App.play`.**

## Installation et service worker
`js/install.js` (`App.install`) + `sw.js` + `manifest.webmanifest` + `icons/`. Le service worker ne touche jamais `version.json`, l'API TCGdex, ni Supabase ; pages en réseau d'abord ; fichiers `?v=` gardés (seule la dernière version de chaque fichier) ; visuels `assets.tcgdex.net` gardés (1500 max, réessais puis requête d'origine sans CORS) ; polices, bibliothèques CDN, modèle `/tfjs-models/`, images.weserv.nl, index `data/…?v=` gardés. v3.36 : bibliothèques à version figée (`@5.1.1`, `…/4.0.0_best_int/`), modèle et langue = copie gardée seule, sans nouveau téléchargement en arrière-plan (polices : toujours rafraîchies). Seule l'appli est gardée hors ligne sous « ./ » (les autres pages HTML sous leur adresse). `push` + `notificationclick` (voir `supabase.md`).

## Icônes des licences (v3.69)
- Une seule apparence partout = celle du Combat : `css/12-icones-licences.css` (dernier fichier CSS) met `--li-bg / --li-fg / --li-sh` sur `.g-<licence>` et les applique à `.game-tile .gicon` et `.lic-ic` (+ reflet `::after` aussi sur `.bt-lic-ic` / `.bt-hero-ic`). **Nouvelle licence** : ajouter sa ligne ici (mêmes couleurs que son `.bt-lic-ic`), sinon elle garde sa couleur `--g`.
- **v3.70 : une seule façon de montrer une licence** : `App.ui.licIc(jeu, taille, classe)` (icône, `lic-ic-xs` = dans un texte) et `App.ui.licCount(n)` (« N dans ton Dex ») — à utiliser pour tout nouvel endroit. Choix d'une licence sur téléphone = `details.game-sw` (« Changer » → `.lic-grid`) : Explorer, Objectifs, Mon Dex (avec « Toutes les licences »). Mot « licence », jamais « jeu », dans les textes.
- **Barre du bas à 360 px (v4.15)** : `.mainnav a { min-width: 0 }` + pastille `width: min(52px, 100%)` (avant : 5 × 76 px = 380 > 360, « Combat » coupé). Tester aussi en 360 × 740, pas seulement 375.
- **Captures du Play Store (v4.15)** : Edge sans fenêtre piloté par CDP (script du scratchpad `shots/cdp.mjs`, lancé avec le node de VS Code) en 360 × 640 × 3 = 1080 × 1920, `?app=play`, profil à part rempli de cartes d'exemple ; cadre + titre en HTML. Images dans `docs/play-store/` (ignoré par git).
- **Appli Android (Play Store, v4.16)** : coquille TWA faite par PWABuilder, paquet `app.collecdex.twa`, adresse de départ `/?app=play` sur `collecdex.app` (Cloudflare Pages). `.well-known/assetlinks.json` = empreinte SHA-256 de la **clé de signature Google Play** (Play Console › Protégé avec Play › Signature) : sans lui, l'appli s'ouvre avec une barre d'adresse. Le serveur local ne sert pas les dossiers cachés (normal). Marche à suivre : `docs/PLAY-STORE.md`.

## Toujours en hauteur (v4.18, Arnaud : « le téléphone met la prise de photo en horizontal, je dois quitter l'appli »)
- Téléphone tenu à plat au-dessus du classeur → Android bascule en largeur (et dans le navigateur, `.rotate-msg` « Tourne ton téléphone » recouvre tout). `install.js` : appli installée (`standalone()` ou `App.play`) → `screen.orientation.lock('portrait')` au démarrage **et à chaque retour** (`visibilitychange`, ex. après l'appareil photo du téléphone) et à chaque `change`. `App.install.keepPortrait(on)` appelé par la caméra du site (`cam.start` / `cam.stop`, drapeau `held`, tous les modes) : verrou ; s'il est refusé (navigateur : Chrome exige le plein écran) → `requestFullscreen({ navigationUI: 'hide' })` puis verrou ; sortie du plein écran 4 s après l'arrêt (caméra souvent rallumée juste après). iPhone : pas de verrou possible (Safari), l'écran « Tourne ton téléphone » reste. Aperçu du PC : `lock` → NotSupportedError, rien ne casse ; pas vérifiable sur un vrai téléphone d'ici. Manifeste : `orientation: portrait` (déjà ; la coquille Play Store le reprend au moment où PWABuilder la fabrique).
