/* Scanner — modes « page de classeur » et « rafale ». Partie de App.views.scan (voir scan.js). */
Object.assign(App.views.scan, {
  async batch(el, params, alive, burst = false) {
    const S = {}, X = { S }; // état partagé et fonctions des morceaux (découpage v3.06)
    const { esc } = App.util;
    const R = App.recognizer, RATIO = R.RATIO;
    // licence (v2.88 : classeur et rafale aussi pour One Piece) : la même que dans « Une carte » (puces en haut, ?jeu=…)
    // v3.11 : « Toutes » (S.auto) = la licence est reconnue sur la 1re carte lue avec certitude, puis gardée pour la page / la rafale
    ({ auto: S.auto, game: S.game } = App.views.scan.startGame(params));
    // licence en cours : `ad` suit S.game (elle peut changer en « Toutes » ; les morceaux du classeur gardent cet objet)
    const ad = new Proxy({}, { get: (t, k) => App.games.get(S.game)[k] });
    const isPk = () => S.game === 'pokemon';
    const modeQ = burst ? 'rafale' : 'classeur';
    const gamePick = App.views.scan.gameChips(S.game, S.auto, modeQ);
    /** « Toutes » : licence reconnue → gardée pour la suite (puces, séries de la page) */
    function setGame(g) {
      S.gameSet = true;
      if (g !== S.game) {
        S.game = g;
        ad.listSets().then((sets) => { S.allSets = sets; const sel = el.querySelector('#b-set'); if (sel) { sel.innerHTML = '<option value="">Série : je ne sais pas</option>'; App.views.scan.fillSetSelect(sel, sets, ''); } }).catch(() => {});
      }
      App.views.scan.showAutoGame(el, g);
      // cartes déjà lues avec une autre licence (pas reconnues) : relues dans celle-ci (rafale : tout de suite ; classeur : après la page)
      const stale = (S.cells || []).filter((c) => c.game && c.game !== g && !c.saved && c.state !== 'vide');
      if (burst) stale.forEach((c) => X.recogOne(c, '', () => {}).then(() => { if (alive()) X.drawResults(); }, () => {}));
      else S.reread = stale;
    }
    /**
     * v3.71 (Arnaud : « je scanne des pages de classeur sans avoir choisi la bonne licence, et ça ne marche pas du tout ») :
     * licence choisie à la main, mais les premières cartes n'y sont pas reconnues → leur licence est cherchée (texte lu par PaddleOCR) ;
     * 2 cartes d'une même autre licence → on prévient et on propose de changer (les cartes déjà lues sont relues).
     * Une fois par page / rafale ; plus rien dès que 2 cartes sont trouvées dans la licence choisie.
     */
    async function checkLicence(cell) {
      if (S.auto || S.lic.asked || S.stopped || !alive()) return;
      if (['sure', 'verifier'].includes(cell.state)) { S.lic.good++; return; }
      if (S.lic.good >= 2 || S.lic.tried >= 4 || !['inconnue', 'autre', 'erreur'].includes(cell.state)) return;
      S.lic.tried++;
      const sc = await App.views.scan.licenceScores(cell.blob).catch(() => ({}));
      const [top, next] = Object.entries(sc).filter(([k]) => App.games.get(k)).sort((x, y) => y[1] - x[1]);
      const g = top && top[1] >= 2 && top[1] >= (next ? next[1] : 0) + 1 ? top[0] : '';
      if (!g || g === S.game || S.lic.asked) return;
      S.lic.votes[g] = (S.lic.votes[g] || 0) + 1;
      if (S.lic.votes[g] >= 2) await propose(g);
    }
    /**
     * Classeur : dès le début de la page, en parallèle de la lecture (une carte d'une autre licence lue dans la mauvaise peut prendre
     * plus d'une minute) : texte des 3 premières cartes lu par PaddleOCR (~1 s chacune), points de chaque licence cumulés.
     */
    async function preLicence() {
      const sum = {};
      let seen = 0;
      for (const cell of S.cells) {
        if (seen >= 3 || S.auto || S.lic.asked || S.lic.good >= 2 || S.stopped || !alive()) return;
        if (await R.looksEmpty(cell.blob).catch(() => false)) continue;
        seen++;
        const sc = await App.views.scan.licenceScores(cell.blob).catch(() => ({}));
        for (const [k, v] of Object.entries(sc)) sum[k] = (sum[k] || 0) + v;
        const [best, second] = Object.entries(sum).filter(([k]) => App.games.get(k)).sort((x, y) => y[1] - x[1]);
        // une autre licence nettement devant (≥ 3 points cumulés, 2 de plus que la suivante et que la licence choisie)
        if (best && best[0] !== S.game && best[1] >= 3 && best[1] >= (second ? second[1] : 0) + 2 && best[1] >= (sum[S.game] || 0) + 2) return propose(best[0]);
        if ((sum[S.game] || 0) >= 3) return; // (la licence choisie est la bonne)
      }
    }
    /** Prévient : « Des cartes Yu-Gi-Oh! ? » → Passer en Yu-Gi-Oh! (relues) / Rester */
    async function propose(g) {
      if (S.lic.asked || S.auto || g === S.game || !App.games.get(g)) return;
      S.lic.asked = true;
      const want = App.games.info(g).name, cur = App.games.info(S.game).name;
      const yes = await App.util.ask({ icon: 'swap', title: `Des cartes ${want} ?`,
        text: `Tu scannes en ${cur}, mais ces cartes ressemblent à des cartes ${want} : elles ne seront pas reconnues en ${cur}.
Les relire en ${want} ?`,
        ok: `Passer en ${want}`, cancel: `Rester en ${cur}` });
      if (!yes || !alive()) return;
      App.views.scan.remember(g);
      try { history.replaceState(history.state, '', location.hash.replace(/([?&])jeu=[^&]*/, '$1jeu=' + g)); } catch (e) { /* */ }
      App.views.scan.curName = want; App.views.scan.curGame = g;
      setGame(g);
      App.util.toast(`${want} : les cartes sont relues`);
    }
    S.lic = { good: 0, tried: 0, votes: {}, asked: false };
    X.checkLicence = checkLicence;
    /** Lit une carte, en « Toutes » tant que la licence n'est pas connue : licence devinée sur le texte, sinon chaque licence essayée */
    const readCard = async (blob, hint, st, orig = null, ctx = null, onCrop = null) => {
      if (!S.auto || S.gameSet) return readOne(blob, hint, st, orig, ctx, onCrop);
      // carte trouvée dans cette licence : sûre, code imprimé lu et existant, ou illustration nettement retrouvée
      const found = (r) => { const t = r && r.cands && r.cands[0]; return !!(t && (t.confident || t.numOk || (t.orb || 0) >= 25)); };
      const g = await App.views.scan.detectGame(blob, st);
      if (g) { S.game = g; const r = await readOne(blob, '', st, orig, ctx, onCrop); if (found(r)) setGame(g); return r; }
      // chaque licence essayée : une seule fois par page / rafale (ensuite, la licence en cours)
      if (S.triedAll) return readOne(blob, '', st, orig, ctx, onCrop);
      S.triedAll = true;
      let first = null;
      for (const x of [S.game, ...App.views.scan.games().map((y) => y.id).filter((y) => y !== S.game)]) {
        S.game = x;
        const r = await readOne(blob, '', st, orig, ctx, onCrop).catch(() => null);
        if (found(r)) { setGame(x); return r; }
        if (!first && r) first = { x, r };
      }
      if (first) S.game = first.x;
      return first ? first.r : { info: {}, cands: [] };
    };
    /** Lit une carte selon la licence : Pokémon (texte + série) ou One Piece / Riftbound (code imprimé + illustration) */
    const readOne = async (blob, hint, st, orig = null, ctx = null, onCrop = null) => {
      // (original : la case elle-même, relue au ras de ses bords et en bandes glissantes si le code n'est pas où on l'attend — marge de la pochette)
      // (ctx : la case et ses alentours, pour la vérification par l'image en classeur)
      if (!isPk()) return ad.recognize(blob, st, { setId: hint, original: orig || blob, context: ctx, onCrop });
      const r = hint ? await (async () => { const info = await R.read(blob, st, { atkBand: burst }); return { info, cands: await R.inSet(blob, info, hint, st) }; })()
        : await R.recognize(blob, st, { atkBand: burst });
      // rafale (cartes seules) : même vérification par l'image qu'en carte seule, seulement si le texte n'est pas sûr (v2.96)
      // (en classeur, c'est visualPass, sur toute la page, qui s'en charge)
      const V = App.visual;
      if (burst && r.cands && !(r.cands[0] && r.cands[0].confident) && !r.info.otherGame && V && V.supported() && App.settings.visualCheck !== false) {
        const tie = (a, b) => (((b.set && b.set.id) === hint) - ((a.set && a.set.id) === hint));
        const o = await V.check(blob, r.cands, { tie }).catch(() => null);
        if (o) { r.cands = o.cands; if (o.crop) r.info.crop = o.crop; }
      }
      return r;
    };
    const FORMATS = { '3x3': [3, 3, '9 cartes (3 × 3)'], '2x2': [2, 2, '4 cartes (2 × 2)'], double: [6, 3, '18 cartes (classeur ouvert, 2 pages)'] };
    const PAGE_FORMATS = Object.fromEntries(Object.entries(FORMATS).filter(([k]) => k !== 'double'));
    // format de la page = celui affiché dans la liste, toujours respecté (v2.98 : la détection automatique passait parfois en
    // « classeur ouvert, 18 cartes » alors qu'Arnaud avait laissé 9 cartes) ; gardé d'une fois sur l'autre
    S.fmt = (() => { try { const v = localStorage.getItem('pageFmt'); return FORMATS[v] ? v : '3x3'; } catch (e) { return '3x3'; } })(); S.fmtChosen = true;
    S.photo = null;          // { img, url }
    S.grid = null;           // { x, y, w, h } en fraction de l'image affichée
    S.cells = [];            // résultats par pochette
    S.running = false; S.stopped = false; S.detected = null; S.timing = null; S.prog = null; // prog : barre de progression de la page ; timing : temps de chaque étape (vérification par l’image, en essai)
    // écran plein écran de la page (v2.32) : 'scan' pendant l'analyse, 'review' = cartes à vérifier une par une, 'recap' = récapitulatif
    const sv = { open: false, mode: 'scan', list: [], idx: 0, single: false };
    S.pageDur = 0; // durée de l'analyse de la page (affichée dans le récapitulatif)
    S.autoGrid = false; S.autoTimer = null;   // grille trouvée toute seule / lancement automatique
    S.autoCells = null; S.autoRot = 0; S.dimsOv = null; // cases trouvées (photo en biais) ; cartes couchées ; 2 pages en hauteur
    S.pageCert = null;       // vérification en direct de la photo de page (null = photo importée)
    S.pageId = null;         // page gardée sur cet appareil pour pouvoir recadrer plus tard
    S.allSets = null;
    const urls = [];

    const certOn = App.certify.available();
    // v2.57 : certification d'une page retirée pour le moment (la lampe ne marchait pas assez bien sur la page — Arnaud) ;
    // le code reste (livePage), il suffit de repasser PAGE_CERT à vrai
    const PAGE_CERT = false;
    // v3.58 (Arnaud) : rafale certifiée de nouveau, sans lampe : paquet face cachée, chaque carte retournée devant la
    // caméra (le dos du paquet, puis la face) ; choix « Certifier / Juste la photo » comme en carte seule (certRafale)
    const RAFALE_CERT = true;
    const setBox = (title) => `<div class="set-first" hidden>
            <div class="sf-head">${App.icons.icon('layers', 18)}<div><b>${title}</b> <span class="small muted">(facultatif, plus fiable)</span></div></div>
            <select id="b-set"><option value="">Série : je ne sais pas</option></select>
          </div>`;
    // commandes du mode page (gardées cachées en rafale : le code commun s'en sert)
    // v3.15 (Arnaud : « sélecteur du classeur plus sympa ») : trois tuiles dessinées au lieu d'un menu déroulant ;
    // le menu reste, caché, et porte toujours le format (le reste du code s'en sert)
    const FMT_TILE = { '3x3': ['9 cartes', '3 × 3'], '2x2': ['4 cartes', '2 × 2'], double: ['18 cartes', '2 pages'] };
    const fmtIco = (k) => { const pg = `<span class="fp-page">${'<i></i>'.repeat(k === '2x2' ? 4 : 9)}</span>`; return `<span class="fp-ico fp-${k}">${k === 'double' ? pg + pg : pg}</span>`; };
    const pageCtl = `<div class="fmt-pick" role="radiogroup" aria-label="Format de la page">
            ${Object.keys(FORMATS).map((k) => `<button type="button" class="fp-opt${k === S.fmt ? ' on' : ''}" data-fmt="${k}" role="radio" aria-checked="${k === S.fmt}">${fmtIco(k)}<span class="fp-t"><b>${FMT_TILE[k][0]}</b><small>${FMT_TILE[k][1]}</small></span></button>`).join('')}
            <select id="b-fmt" hidden>${Object.entries(FORMATS).map(([k, v]) => `<option value="${k}"${k === S.fmt ? ' selected' : ''}>${v[2]}</option>`).join('')}</select>
          </div>`;
    // page de classeur (pas de certification) : l'appareil photo du téléphone d'abord — plein écran, pleine qualité
    const pageBtns = `<div class="row action-dock scan-dock" style="margin-top:14px" id="b-actions">
            ${burst ? '' : `<button class="btn primary pg-go" id="b-pages">${App.icons.icon('layers', 16)} Pages en rafale</button>`}
            <label class="btn${burst ? ' primary' : ''}" id="b-native">${App.icons.icon('camera', 16)} ${burst ? 'Caméra' : 'Une page'}<input type="file" accept="image/*" capture="environment" id="b-file" hidden></label>
            <button class="btn primary hidden" id="b-shot">${App.icons.icon('capture', 16)} Prendre la photo</button>
            <label class="btn">Choisir des photos<input type="file" accept="image/*" multiple id="b-file2" hidden></label>
            ${burst ? '' : `<button class="btn primary hidden" id="b-pshot">${App.icons.icon('camera', 16)} Photo</button>
            <button class="btn hidden" id="b-pundo">Retirer la dernière</button>
            <button class="btn hidden" id="b-pstop">Arrêter</button>`}
            ${certOn && !burst && PAGE_CERT ? '' : `<button class="btn hidden" id="b-cam">${App.icons.icon('shield', 16)} Certifier la page</button>`}
            <button class="btn primary cert-go hidden" id="b-flip">${App.icons.icon('shield', 16)} Certifier en rafale</button>
            <button class="btn hidden" id="b-flip-stop">Arrêter</button>
          </div>
          ${certOn && !burst && PAGE_CERT ? App.views.scan.certBlock('classeur', `<button class="btn primary" id="b-cam">${App.icons.icon('shield', 16)} Certifier la page</button>`) : ''}
          <div id="b-gridbar" class="hidden" style="margin-top:14px">
            <div id="b-auto" class="b-auto hidden"></div>
            <!-- la reconnaissance part toute seule ; le bouton n'apparaît que si la grille est à placer à la main -->
            <div class="row action-dock"><button class="btn primary hidden" id="b-go">▶ Lancer la reconnaissance</button><button class="btn ghost" id="b-reset">Reprendre une photo</button></div>
          </div>`;
    el.innerHTML = burst ? `
      ${gamePick}${RAFALE_CERT ? App.views.scan.certPick('rafale') : ''}<div class="batch-wrap">
        <div>
          ${setBox('Série des cartes')}
          <div class="scan-view" id="b-view">${App.views.scan.empty('rafale')}</div>
          <div id="r-hint" class="r-hint hidden"></div>
          <div class="row action-dock scan-dock" style="margin-top:14px" id="r-actions">
            <button class="btn primary" id="r-start">${App.icons.icon('camera', 16)} Démarrer la rafale</button>
            <button class="btn r-stop hidden" id="r-pause">${App.icons.icon('stop', 16)} Terminer</button>
            <label class="btn" id="r-files-btn">Choisir des photos<input type="file" accept="image/*" multiple id="r-files" hidden></label>
          </div>
          <div hidden>${pageCtl}${pageBtns}</div>
        </div>
        <div>
          <div id="b-status"></div>
          <div id="b-results">${App.views.scan.guide('rafale')}</div>
          <div id="b-sv" class="sv hidden" role="dialog" aria-modal="true" aria-label="Analyse des cartes"></div>
        </div>
      </div>` : `
      ${gamePick}${App.views.scan.certPick('classeur')}<div class="batch-wrap">
        <div>
          <div class="sc-opts">${setBox('Série de la page')}${pageCtl}</div>
          <div class="scan-view batch-view" id="b-view">${App.views.scan.empty('classeur', FORMATS[S.fmt])}</div>
          ${pageBtns}
        </div>
        <div>
          <div id="b-certline"></div><!-- résultat de la certification de la page : reste affiché (avant, il était remplacé par la suite) -->
          <div id="b-status"></div>
          <div id="b-results">${App.views.scan.guide('classeur')}</div>
          <div id="b-sv" class="sv hidden" role="dialog" aria-modal="true" aria-label="Analyse de la page"></div>
        </div>
      </div>`;

    const view = el.querySelector('#b-view');
    const statusEl = el.querySelector('#b-status');
    const resultsEl = el.querySelector('#b-results');
    const setStatus = (html) => { statusEl.innerHTML = html ? `<div class="panel" style="margin-bottom:14px">${html}</div>` : ''; };
    const cam = App.views.scan.camera(view, { guide: burst });
    const dims = () => (burst ? [3, 1] : S.dimsOv || FORMATS[S.fmt]);
    /** Grille réglable de départ : la forme du format choisi (cartes 63 × 88, couchées pour un classeur ouvert en hauteur), centrée */
    function defaultGrid() {
      const [cols, rows] = dims();
      const img = S.photo && S.photo.img, P = img && img.naturalWidth ? img.naturalWidth / img.naturalHeight : 0.75;
      const A = S.dimsOv ? (cols * 88) / (rows * 63) : (cols * 63) / (rows * 88); // largeur / hauteur de la zone des cartes
      let h = 0.92, w = (A * h) / P;
      if (w > 0.92) { w = 0.92; h = (w * P) / A; }
      return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
    }
    /** Applique une détection (grille régulière ou cases une par une) */
    function useDetection(g, k) {
      S.grid = { x: g.x, y: g.y, w: g.w, h: g.h }; S.autoGrid = true;
      S.autoCells = g.cells || null; S.autoRot = g.rot || 0;
      // chaque case ajustée sur les VRAIS bords de sa carte (la grille, régulière, tombe parfois à côté)
      if (S.autoCells && !S.autoRot && S.photo && !window.__noSnap) {
        let snapped = [];
        // (classeur ouvert : les cases viennent page par page, 3 × 3 chacune)
        const [cc, rr] = k === 'double' ? [3, 3] : (FORMATS[k] || [3, 3]);
        try { snapped = R.snapCells(S.photo.img, S.autoCells, cc, rr); } catch (e) { console.warn(e); }
        S.autoCells = S.autoCells.map((c, i) => (snapped[i] ? { ...c, quad: snapped[i], snapped: true, gridQuad: c.quad } : c));
      }
      S.dimsOv = k === 'double' && g.rot ? [3, 6] : null;
    }
    /**
     * v3.19 : chaque carte sur son vrai bord, avec son propre contour (recognizer-page.js ; la grille n'est qu'une première
     * idée : elle se calait sur le bas du bandeau du nom ou sur les pochettes). Pas en classeur ouvert. Vrai si les cartes
     * remplacent la grille (au moins 70 % trouvées). Abandonné si la photo change ou si la grille est touchée entre-temps.
     */
    async function refineCards(img) {
      const [cols, rows] = FORMATS[S.fmt] || [], dbl = S.fmt === 'double';
      if (!cols || window.__noCards) return false;
      const token = S.gridToken = (S.gridToken || 0) + 1;
      // v3.20 : classeur ouvert = 2 pages de 9 cherchées séparément, cartes droites ou couchées (detectSpread)
      let r = null;
      try {
        // v3.59 (Arnaud) : en 4 cartes, elles peuvent être posées espacées (feuille, table) → chaque carte cherchée pour elle-même
        // (detectLoose) ; mesuré aussi meilleur sur 4 cartes serrées d'une page. Moins de 3 trouvées : l'ancienne recherche.
        if (S.fmt === '2x2') { r = await R.detectLoose(img, cols, rows); if (!r || r.found < 3) { const r2 = await R.detectCards(img, cols, rows); if (r2 && (!r || r2.found > r.found)) r = r2; } }
        else r = dbl ? await R.detectSpread(img) : await R.detectCards(img, cols, rows);
      } catch (e) { console.warn('cartes', e); }
      if (!S.photo || S.photo.img !== img || S.running || token !== S.gridToken || !r || r.found < Math.ceil(cols * rows * 0.7)) return false;
      // découpe habituelle (lecture prudente) sur la carte agrandie de 4 % ; la carte exacte en plus (snapped)
      const grow = (q, k) => { const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4; return q.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]); };
      // (cartes couchées : coins dans le sens de la carte ; rot0 = sens de départ, retourné si la 1re carte se lit mieux à l'envers)
      S.autoGrid = true; S.autoRot = dbl ? r.rot : 0; S.dimsOv = dbl && r.rot ? [3, 6] : null;
      S.autoCells = r.cells.map((c) => ({ ...c, snapped: true, gridQuad: grow(c.quad, 1.04), cards: true, rot0: S.autoRot }));
      const xs = r.cells.flatMap((c) => c.quad.map((p) => p[0])), ys = r.cells.flatMap((c) => c.quad.map((p) => p[1]));
      const cl = (v) => Math.max(0, Math.min(1, v)), x0 = cl(Math.min(...xs)), y0 = cl(Math.min(...ys));
      S.grid = { x: x0, y: y0, w: cl(Math.max(...xs)) - x0, h: cl(Math.max(...ys)) - y0 };
      drawGrid();
      return true;
    }

    // liste des séries pour « Série de la page »
    ad.listSets().then((sets) => {
      S.allSets = sets;
      const saved = ''; // (v3.12 : plus de choix de la série avant la photo ; « Série de la page » après la lecture reste)
      const sel = el.querySelector('#b-set'); if (sel) { App.views.scan.fillSetSelect(sel, sets, saved); sel.closest('.set-first').classList.toggle('chosen', !!sel.value); }
    }).catch(() => {});
    const markFmt = () => el.querySelectorAll('.fp-opt[data-fmt]').forEach((b) => { const on = b.dataset.fmt === S.fmt; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    el.querySelectorAll('.fp-opt[data-fmt]').forEach((b) => b.addEventListener('click', () => {
      const sel = el.querySelector('#b-fmt');
      if (sel.disabled || S.running || sel.value === b.dataset.fmt) return;
      sel.value = b.dataset.fmt; sel.dispatchEvent(new Event('change'));
    }));
    el.querySelector('#b-fmt').addEventListener('change', (e) => {
      S.fmt = e.target.value; markFmt(); S.fmtChosen = true; try { localStorage.setItem('pageFmt', S.fmt); } catch (err) { /* */ } cancelAuto(); S.autoCells = null; S.autoRot = 0; S.dimsOv = null; S.autoGrid = false; S.grid = defaultGrid();
      if (S.photo && !S.running) {
        let gd = null;
        try { gd = S.fmt === 'double' ? R.detectDouble(S.photo.img) : R.detectGrid(S.photo.img, ...FORMATS[S.fmt].slice(0, 2)); } catch (err) { console.warn(err); }
        if (gd && gd.fit >= 0.45) useDetection(gd, S.fmt);
        else { if (S.fmt === 'double') { const t = S.photo.img.naturalHeight > S.photo.img.naturalWidth; S.dimsOv = t ? [3, 6] : null; } S.grid = defaultGrid(); }
        drawGrid();
        S.gridToken = (S.gridToken || 0) + 1; refineCards(S.photo.img); // (repérage d'un autre format abandonné)
      } else if (view.querySelector('.scan-empty')) view.innerHTML = App.views.scan.empty('classeur', dims()); // pas encore de photo : le dessin prend le format choisi
    });
    el.querySelector('#b-set').addEventListener('change', (e) => {
      try { sessionStorage.setItem('pageSet', e.target.value); } catch (err) { /* */ }
      e.target.closest('.set-first').classList.toggle('chosen', !!e.target.value);
    });
    const certHelp = (show) => { const h = el.querySelector('#b-cert-help'); if (h) h.classList.toggle('hidden', !show); };
    el.querySelector('#b-cam').addEventListener('click', async () => {
      try {
        await cam.start(); el.querySelector('#b-shot').classList.remove('hidden'); setStatus('');
        el.querySelector('#b-native').classList.add('hidden'); el.querySelector('#b-cam').classList.add('hidden'); el.querySelector('#b-file2').closest('label').classList.add('hidden');
        certHelp(false);
        // consigne sur la vidéo : cadrer toute la page
        view.insertAdjacentHTML('beforeend', `<div class="flip-hint pc-aim">${App.icons.icon('shield', 14)} Cadre <b>toute la page</b>, puis appuie sur <b>Prendre la photo</b></div>`);
        // la vidéo entière à l'écran, sans avoir à faire défiler
        setTimeout(() => window.scrollTo({ top: Math.max(0, view.getBoundingClientRect().top + window.scrollY - 60), behavior: 'smooth' }), 350);
      }
      catch (e) { setStatus(`<b>Caméra indisponible.</b><br><span class="small muted">${esc(e.message)}</span>`); }
    });
    el.querySelector('#b-shot').addEventListener('click', async () => {
      el.querySelector('#b-shot').classList.add('hidden');
      const aim = view.querySelector('.pc-aim'); if (aim) aim.remove();
      // certification de la page (v2.54) : la LAMPE d'abord (~3 s, on ne bouge pas), PUIS la photo nette.
      // (v2.53 faisait l'inverse : sur Android la caméra se relance après une photo pleine résolution, et la lampe
      // n'avait plus d'images à mesurer — « la caméra n'a pas donné assez d'images »)
      let res = null;
      if (App.certify.available() && PAGE_CERT) {
        setStatus('');
        try {
          // la lampe se mesure sur 9 zones de l'image (inutile de chercher les pochettes : plus rapide, on attend moins)
          const q = (x, y) => [[x / 3, y / 3], [(x + 1) / 3, y / 3], [(x + 1) / 3, (y + 1) / 3], [x / 3, (y + 1) / 3]];
          const uses = FORMATS[S.fmt] ? FORMATS[S.fmt][0] * FORMATS[S.fmt][1] : 9; // nombre de cartes que le défi du serveur pourra certifier
          res = await App.certify.livePage(cam.video, view, [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => q(x, y))), uses);
        } catch (e) { console.warn(e); res = { passed: false, reasons: ['vérification impossible'] }; }
      }
      setStatus('<div class="spinner"></div><div style="text-align:center">Photo en haute définition…</div>');
      const b = await cam.photo();
      if (!b) { setStatus(''); el.querySelector('#b-shot').classList.remove('hidden'); return; }
      cam.stop();
      startGrid(b, res);
    });
    const fromFile = (e) => {
      // v4.17 : plusieurs photos de pages choisies d'un coup → lues l'une après l'autre (ordre de prise de vue)
      const fs = [...(e.target.files || [])].sort((a, b) => (a.lastModified || 0) - (b.lastModified || 0));
      e.target.value = '';
      if (!fs.length) return;
      cam.stop();
      if (fs.length > 1 && !burst && X.pagesQueue) X.pagesQueue(fs); else startGrid(fs[0], null);
    };
    el.querySelector('#b-file').addEventListener('change', fromFile); // appareil photo du téléphone
    el.querySelector('#b-file2').addEventListener('change', fromFile); // galerie
    el.querySelector('#b-reset').addEventListener('click', () => {
      if (S.running) return;
      labLeftover(); // (v3.61 : page quittée → cases non enregistrées au labo)
      el.querySelector('#b-native').classList.remove('hidden'); if (PAGE_CERT) el.querySelector('#b-cam').classList.remove('hidden'); el.querySelector('#b-file2').closest('label').classList.remove('hidden'); el.querySelector('#b-shot').classList.add('hidden'); certHelp(true);
      cancelAuto(); el.querySelector('#b-auto').classList.add('hidden');
      S.photo = null; S.grid = null; S.cells = []; S.pageCert = null; S.pageId = null; resultsEl.innerHTML = ''; setStatus(''); { const cb = el.querySelector('#b-certline'); if (cb) cb.innerHTML = ''; }
      el.querySelector('#b-gridbar').classList.add('hidden');
      el.querySelector('#b-actions').classList.remove('hidden');
      view.innerHTML = App.views.scan.empty('classeur', dims());
      resultsEl.innerHTML = App.views.scan.guide('classeur');
      if (X.flipButtons) X.flipButtons(false); // (v4.14 : Certifier choisi → seulement « Certifier en rafale »)
      if (X.flipNext) X.flipNext(); // (v3.99 : pages feuilletées en attente → la suivante est lue)
    });

    // photo transmise par le mode « Une carte » (page de classeur détectée)
    if (App._pendingPage) { const b = App._pendingPage; App._pendingPage = null; setTimeout(() => startGrid(b, null), 0); }

    // ---------- Attente du cadrage (v3.25, Arnaud : « une animation qui fait patienter pendant que tu recalcules le cadrage ») ----------
    // voile + rayon de scan qui balaie la photo + étiquette ; le rayon et le cercle tournent même pendant les calculs qui occupent la page
    // (animations de transformation, menées par le navigateur à part), le texte change toutes les 1,8 s quand la page respire
    const FINDING = ['Je repère chaque carte…', 'Je cherche le bord de chaque carte…', 'J’ajuste le cadrage…', 'Presque prêt…'];
    function finding(txt, rotate = false) {
      const area = view.querySelector('.crop-area'); if (!area) return;
      let o = area.querySelector('.b-finding');
      if (!o) { o = document.createElement('div'); o.className = 'b-finding'; o.setAttribute('role', 'status'); o.innerHTML = '<i class="bf-line"></i><span class="bf-pill"><span class="bf-spin"></span><b class="bf-txt"></b></span>'; area.appendChild(o); }
      o.querySelector('.bf-txt').textContent = txt;
      clearInterval(S.findTimer); S.findTimer = null;
      if (rotate) { let i = 0; S.findTimer = setInterval(() => { const t = o.isConnected && o.querySelector('.bf-txt'); if (!t) { clearInterval(S.findTimer); return; } i = Math.min(i + 1, FINDING.length - 1); t.textContent = FINDING[i]; }, 1800); }
    }
    function findingDone() { clearInterval(S.findTimer); S.findTimer = null; const o = view.querySelector('.b-finding'); if (o) o.remove(); }

    // ---------- Grille ajustable ----------
    // ---------- Labo (comptes testeurs) : photo de la page et cases non enregistrées — voir scanBatchParts.labo (v3.61) ----------
    const { labPage, labLeftover, proposedOf, readOf } = App.scanBatchParts.labo(X, { R, burst, modeQ });

    function startGrid(blob, cert = null) {
      labLeftover(); // (v3.61 : nouvelle photo → la page d'avant part au labo avec ses cases non enregistrées)
      el.querySelector('#b-go').classList.add('hidden'); // la reconnaissance partira toute seule si la grille est sûre
      S.cells = []; resultsEl.innerHTML = App.views.scan.guide('classeur'); setStatus('');
      S.pageCert = cert; S.pageId = null;
      const certBox = el.querySelector('#b-certline'); // encadré qui reste affiché pendant toute la reconnaissance
      if (certBox) certBox.innerHTML = !cert ? '' : `<div class="panel" style="margin-bottom:14px">${(cert.passed
        ? `<span class="cert-ok">${App.icons.icon('shield', 16)} Capture en direct vérifiée</span> <span class="small muted">— les cartes bien reconnues seront certifiées.</span>`
        : `<span class="small">${App.icons.icon('shield', 14)} <b>Page non certifiable</b> : ${esc(cert.reasons.join(', '))}. <span class="muted">Tu peux quand même ajouter les cartes, ou reprendre la photo.</span></span>`
      ) + (cert.flashTrace ? App.certify.lampChart(cert.flashTrace, cert.lampFit) : '')}</div>`;
      // v4.02 (Arnaud : « que tous les scans de page s'enchaînent sans retourner sur la page de base ») : page feuilletée →
      // l'écran d'analyse reste ouvert (« Préparation de la page… ») et la lecture part toute seule, sans compte à rebours
      const chain = !burst && S.flipCur;
      if (chain) { S.prog = null; X.svOpen('scan'); }
      const url = URL.createObjectURL(blob); urls.push(url);
      view.innerHTML = `<div class="crop-area"><img src="${url}" alt="Page de classeur"><div class="grid-box"></div></div>`;
      const img = view.querySelector('img');
      img.onload = () => {
        S.photo = { img, url, blob };
        S.autoGrid = false; S.autoCells = null; S.autoRot = 0; S.dimsOv = null; S.grid = defaultGrid();
        drawGrid();
        el.querySelector('#b-actions').classList.add('hidden');
        el.querySelector('#b-gridbar').classList.remove('hidden');
        finding('Je repère la page…'); // (affiché avant les calculs : le setTimeout laisse le temps de le dessiner)
        // on cherche la grille tout seul (format compris) ; si c'est sûr, la reconnaissance démarre d'elle-même
        setTimeout(async () => {
          let r = null;
          try {
            // format choisi à la main : on cherche CETTE grille-là, sans passer à un autre format
            if (S.fmtChosen) { const g = S.fmt === 'double' ? R.detectDouble(img) : R.detectGrid(img, ...FORMATS[S.fmt].slice(0, 2)); r = g ? { fmt: S.fmt, grid: g } : null; }
            else r = R.detectPage(img, PAGE_FORMATS, S.fmt === 'double' ? '3x3' : S.fmt);
          } catch (e) { console.warn('grille', e); }
          if (!S.photo || S.photo.img !== img) { findingDone(); return; }
          let found = r && r.grid && r.grid.fit >= 0.38 && r.grid.w > 0.2 && r.grid.h > 0.2;
          let ok = found && r.grid.fit >= 0.45; // assez sûr pour lancer la reconnaissance tout seul
          const auto = el.querySelector('#b-auto');
          if (found) {
            if (r.fmt !== S.fmt) { S.fmt = r.fmt; el.querySelector('#b-fmt').value = S.fmt; markFmt(); }
            useDetection(r.grid, r.fmt); drawGrid();
          }
          // puis chaque carte sur son vrai bord (quelques secondes ; la grille reste affichée pendant ce temps)
          {
            const token = (S.gridToken || 0) + 1;
            auto.classList.add('hidden'); // (l'étiquette sur la photo le dit déjà)
            finding(FINDING[0], true);
            const done = await refineCards(img);
            findingDone();
            if (!S.photo || S.photo.img !== img || S.running || S.gridToken !== token) return; // autre photo, ou grille touchée
            if (done) found = ok = true;
          }
          S.byCards = !!(S.autoCells && S.autoCells[0] && S.autoCells[0].cards);
          if (chain) { el.querySelector('#b-go').click(); return; } // (grille pas sûre : lue quand même ; une page sans carte est sautée)
          if (!ok) { el.querySelector('#b-go').classList.remove('hidden'); auto.classList.remove('hidden'); auto.innerHTML = `${App.icons.icon('layers', 14)} ${found ? 'Vérifie les cases (glisse la grille si besoin)' : 'Je n’ai pas trouvé la grille tout seul : place-la sur les pochettes'}, puis lance la reconnaissance.`; return; }
          let n = 3;
          auto.classList.remove('hidden');
          window.scrollTo({ top: Math.max(0, view.getBoundingClientRect().top + window.scrollY - 70), behavior: 'smooth' });
          const tick = () => {
            auto.innerHTML = `${App.icons.icon('check', 14)} <b>${S.byCards ? 'Cartes repérées toutes seules' : 'Grille placée toute seule'}</b> — ${FORMATS[S.fmt][2]} : reconnaissance dans ${n} s… <button class="linkbtn" id="b-adjust">Ajuster d’abord</button>`;
            if (n-- <= 0) { S.autoTimer = null; auto.classList.add('hidden'); el.querySelector('#b-go').click(); return; }
            S.autoTimer = setTimeout(tick, 1000);
          };
          tick();
        }, 60);
      };
    }
    function cancelAuto() {
      // grille ajustée à la main (ou pas trouvée) : le bouton pour lancer la reconnaissance apparaît
      if (S.photo && !S.running) el.querySelector('#b-go').classList.remove('hidden');
      if (!S.autoTimer) return;
      clearTimeout(S.autoTimer); S.autoTimer = null;
      const a = el.querySelector('#b-auto'); if (a) a.innerHTML = `${App.icons.icon('layers', 14)} Ajuste la grille si besoin, puis lance la reconnaissance.`;
    }
    el.querySelector('#b-gridbar').addEventListener('click', (e) => { if (e.target.closest('#b-adjust')) cancelAuto(); });
    function drawGrid() {
      const [cols, rows] = dims();
      const box = view.querySelector('.grid-box'); if (!box) return;
      const W = S.photo.img.clientWidth, H = S.photo.img.clientHeight;
      // cases trouvées une par une (photo en biais) : on dessine chaque pochette
      let ov = view.querySelector('.cells-ov');
      if (S.autoGrid && S.autoCells) {
        box.style.display = 'none';
        if (!ov) { ov = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); ov.setAttribute('class', 'cells-ov'); view.querySelector('.crop-area').appendChild(ov); }
        ov.setAttribute('viewBox', `0 0 ${W} ${H}`); ov.setAttribute('width', W); ov.setAttribute('height', H);
        const outer = `M0 0H${W}V${H}H0Z`;
        const polys = S.autoCells.map((c) => c.quad.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' '));
        ov.innerHTML = `<path d="${outer} ${S.autoCells.map((c) => 'M' + c.quad.map(([x, y]) => `${(x * W).toFixed(1)} ${(y * H).toFixed(1)}`).join('L') + 'Z').join(' ')}" fill="rgba(0,0,0,.45)" fill-rule="evenodd"/>` +
          polys.map((p, i) => { const q = S.autoCells[i].quad; return `<polygon points="${p}"/><text x="${(q[0][0] * W + 5).toFixed(1)}" y="${(q[0][1] * H + 15).toFixed(1)}">${i + 1}</text>`; }).join('');
        return;
      }
      if (ov) ov.remove();
      box.style.display = '';
      Object.assign(box.style, { left: S.grid.x * W + 'px', top: S.grid.y * H + 'px', width: S.grid.w * W + 'px', height: S.grid.h * H + 'px', gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` });
      box.innerHTML = Array.from({ length: cols * rows }, (_, i) => `<div class="gcell"><span>${i + 1}</span></div>`).join('') +
        ['tl', 'tr', 'bl', 'br'].map((h) => `<span class="gh ${h}" data-h="${h}"></span>`).join('');
    }
    view.addEventListener('pointerdown', (e) => {
      if (!S.photo || S.running || !e.target.closest('.crop-area')) return;
      e.preventDefault(); cancelAuto(); findingDone();
      S.gridToken = (S.gridToken || 0) + 1; // repérage des cartes en cours : abandonné (la grille est à la main maintenant)
      if (S.autoGrid && S.autoCells) { S.autoCells = null; S.autoGrid = false; drawGrid(); } // on repasse en grille réglable à la main
      S.autoGrid = false;
      const area = view.querySelector('.crop-area').getBoundingClientRect();
      const W = S.photo.img.clientWidth, H = S.photo.img.clientHeight;
      const h = e.target.dataset.h;
      const start = { ...S.grid }, px = (e.clientX - area.left) / W, py = (e.clientY - area.top) / H;
      const clamp = (v) => Math.min(1, Math.max(0, v));
      const move = (ev) => {
        const x = clamp((ev.clientX - area.left) / W), y = clamp((ev.clientY - area.top) / H);
        if (!h) { // déplacer
          S.grid.x = Math.min(1 - S.grid.w, Math.max(0, start.x + x - px));
          S.grid.y = Math.min(1 - S.grid.h, Math.max(0, start.y + y - py));
        } else {
          let x0 = start.x, y0 = start.y, x1 = start.x + start.w, y1 = start.y + start.h;
          if (h.includes('l')) x0 = Math.min(x, x1 - 0.1); else x1 = Math.max(x, x0 + 0.1);
          if (h.includes('t')) y0 = Math.min(y, y1 - 0.1); else y1 = Math.max(y, y0 + 0.1);
          Object.assign(S.grid, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
        }
        drawGrid();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });

    /**
     * Découpe la pochette n° i : on cherche les bords de la carte dans la case
     * (marges entre pochettes, carte décalée…) ; si on ne les trouve pas, on prend le centre de la case.
     */
    /**
     * La case et ses alentours (20 % de chaque côté), sans redressement : la vérification par l'image y retrouve la carte
     * même quand la grille tombe un peu à côté (v3.02 : rangée décalée sur une page d'Arnaud → carte coupée, non reconnue),
     * et ses coins donnent la carte pile sur ses bords
     */
    /** Case n° i telle que la grille la place (coins, fractions de la photo) */
    function gridQuadOf(i) {
      const [cols, rows] = dims();
      const ac = S.autoGrid && S.autoCells && S.autoCells[i];
      if (ac) return ac.gridQuad || ac.quad;
      const cw = S.grid.w / cols, ch = S.grid.h / rows, x0 = S.grid.x + (i % cols) * cw, y0 = S.grid.y + Math.floor(i / cols) * ch;
      return [[x0, y0], [x0 + cw, y0], [x0 + cw, y0 + ch], [x0, y0 + ch]];
    }
    /** Zone des alentours de la case n° i (fractions de la photo) : la case + 20 % de chaque côté */
    function ctxRect(i) {
      const q = gridQuadOf(i), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
      let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const mx = (x1 - x0) * 0.2, my = (y1 - y0) * 0.2;
      x0 = Math.max(0, x0 - mx); x1 = Math.min(1, x1 + mx); y0 = Math.max(0, y0 - my); y1 = Math.min(1, y1 + my);
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    async function ctxBlob(i) {
      const img = S.photo.img, NW = img.naturalWidth, NH = img.naturalHeight;
      const r = ctxRect(i), x0 = r.x * NW, x1 = (r.x + r.w) * NW, y0 = r.y * NH, y1 = (r.y + r.h) * NH;
      const k = Math.min(1, 1100 / Math.max(x1 - x0, y1 - y0));
      const c = document.createElement('canvas'); c.width = Math.round((x1 - x0) * k); c.height = Math.round((y1 - y0) * k);
      c.getContext('2d').drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
      return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    }
    async function cellBlob(i, rot = S.autoRot) {
      const [cols, rows] = dims();
      const img = S.photo.img, NW = img.naturalWidth, NH = img.naturalHeight;
      if (S.autoGrid && S.autoCells && S.autoCells[i] && S.autoCells[i].snapped) {
        // bords de la carte trouvés : on la découpe pile dessus, remise à plat
        try {
          const ac = S.autoCells[i], flip = ac.cards && rot !== ac.rot0, turn = (qq) => (flip ? [qq[2], qq[3], qq[0], qq[1]] : qq); // carte à l'envers : demi-tour
          const q = turn(ac.quad).map(([x, y]) => [x * NW, y * NH]);
          const qw = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2;
          const c = R.warpQuad(img, q, Math.min(900, Math.round(qw)));
          const xs = q.map((p) => p[0] / NW), ys = q.map((p) => p[1] / NH);
          const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
          // lecture : d'abord la découpe habituelle (éprouvée) ; la carte ajustée n'est retenue que si ELLE est
          // reconnue avec certitude et pas l'autre (mesuré : parfois bien meilleure, parfois trompée par les reflets)
          const snap = await new Promise((res) => c.toBlob((b) => res({ blob: b, auto: true, box }), 'image/jpeg', 0.9));
          try {
            const o = R.cellCard(img, { ...ac, quad: turn(ac.gridQuad) }, ac.cards ? 0 : rot);
            const habit = await new Promise((res) => o.canvas.toBlob((b) => res({ blob: b, auto: o.auto, box: o.box }), 'image/jpeg', 0.9));
            // v3.19 : cartes repérées une à une (recognizer-page.js) : la carte exacte d'abord, la découpe habituelle en secours
            if (S.autoCells[i].cards && !window.__habitFirst) return { ...snap, alt: habit };
            return { ...habit, alt: snap };
          } catch (e) { return snap; }
        } catch (e) { console.warn(e); }
      }
      if (S.autoGrid && S.autoCells && S.autoCells[i]) {
        let r = null; try { r = R.cellCard(img, S.autoCells[i], rot); } catch (e) { console.warn(e); }
        // (le détourage « cutCard » a été essayé ici le 27 sept. : meilleur sur 2 pages, bien pire sur une page
        //  avec reflets de pochettes — série plus devinée. On garde la découpe éprouvée pour le classeur.)
        if (r) return new Promise((res) => r.canvas.toBlob((b) => res({ blob: b, auto: r.auto, box: r.box }), 'image/jpeg', 0.9));
      }
      const gx = S.grid.x * NW, gy = S.grid.y * NH, cw = S.grid.w * NW / cols, ch = S.grid.h * NH / rows;
      const col = i % cols, row = Math.floor(i / cols);
      const rect = { x: gx + col * cw, y: gy + row * ch, w: cw, h: ch };
      let box = null;
      try { box = R.refineCell(img, rect) || R.locateCard(img, rect, S.autoGrid ? 0.8 : 0.6); } catch (e) { console.warn(e); }
      if (!box) {
        let w, h;
        if (cw / ch > RATIO) { h = ch * 0.94; w = h * RATIO; } else { w = cw * 0.94; h = w / RATIO; }
        box = { x: rect.x + (cw - w) / 2, y: rect.y + (ch - h) / 2, w, h, auto: false };
      } else box.auto = true;
      const outW = Math.min(900, Math.round(box.w)), outH = Math.round(outW / RATIO);
      const c = document.createElement('canvas'); c.width = outW; c.height = outH;
      c.getContext('2d').drawImage(img, box.x, box.y, box.w, box.h, 0, 0, outW, outH);
      return new Promise((res) => c.toBlob((b) => res({ blob: b, auto: box.auto, box: { x: box.x / NW, y: box.y / NH, w: box.w / NW, h: box.h / NH } }), 'image/jpeg', 0.9));
    }

    // ---------- Reconnaissance de toutes les pochettes ----------
    el.querySelector('#b-go').addEventListener('click', async () => {
      if (!S.photo || S.running) return;
      if (S.autoTimer) { clearTimeout(S.autoTimer); S.autoTimer = null; }
      el.querySelector('#b-auto').classList.add('hidden');
      S.running = true; S.timing = null; S.pageDur = 0;
      if (!burst) X.svOpen('scan'); // analyse en plein écran, carte par carte
      const tStart = performance.now();
      el.querySelector('#b-go').disabled = true; el.querySelector('#b-reset').disabled = true; el.querySelector('#b-fmt').disabled = true; el.querySelector('.fmt-pick').classList.add('off');
      const warmP = isPk() && App.visual && App.settings.visualCheck !== false ? App.visual.warm() : null; // bibliothèques de la vérification par l'image chargées pendant la lecture du texte
      const [cols, rows] = dims(), n = cols * rows;
      const hint = el.querySelector('#b-set').value;
      S.detected = null;
      if (S.auto && !burst) { S.gameSet = false; S.triedAll = false; S.reread = null; } // (« Toutes » : chaque page a sa licence)
      if (!burst) S.lic = { good: 0, tried: 0, votes: {}, asked: false }; // (v3.71 : licence vérifiée à chaque page)
      S.cells = [];
      try {
        for (let i = 0; i < n; i++) {
          if (S.stopped || !alive()) return;
          S.prog = { step: 'Découpe des cartes', done: i, total: n }; X.drawSV(); // (v3.39 : on voit que ça avance)
          const { blob, auto, box, alt } = await cellBlob(i);
          if (!blob) throw new Error(`carte ${i + 1} : image vide`);
          const url = URL.createObjectURL(blob); urls.push(url);
          // (la case et ses alentours, pour la vérification par l'image : vrais bords d'une carte coupée ; pas en classeur ouvert couché)
          const ctx = !S.autoRot ? await ctxBlob(i).catch(() => null) : null;
          S.cells.push({ i, blob, url, auto, box, alt, ctx, ctxRect: ctx ? ctxRect(i) : null, state: 'attente', cands: [], choice: '', info: null, mode: null });
        }
      } catch (e) { // (v3.39 : avant, l'écran restait sur « Préparation de la page… » pour toujours)
        console.error(e);
        S.running = false; S.prog = null; S.cells = [];
        ['#b-reset', '#b-fmt', '#b-go', '#b-set'].forEach((s) => { const b = el.querySelector(s); if (b) b.disabled = false; });
        el.querySelector('.fmt-pick').classList.remove('off');
        X.svClose();
        setStatus(`<div class="small warn" style="text-align:center">Les cartes de la photo n’ont pas pu être découpées (${esc(e.message || 'erreur')}). Réessaie, ou reprends la photo.</div>`);
        return;
      }
      X.drawResults();
      if (!S.auto) preLicence(); // (v3.71 : bonne licence ? vérifié en parallèle de la lecture, sans l'attendre)
      // « Toutes » (v3.11) : licence de la page votée sur ses premières cartes (texte lu, ~3 s par carte) avant la lecture —
      // sinon une carte difficile était lue dans chaque licence, puis encore une fois recadrée (plus d'une minute par carte)
      if (S.auto && !S.gameSet) {
        const votes = {}; let seen = 0;
        for (const cell of S.cells) {
          if (seen >= 4 || S.stopped || !alive()) break;
          if (await R.looksEmpty(cell.blob).catch(() => false)) continue;
          seen++;
          setStatus(`<div class="spinner"></div><div style="text-align:center">Quelle licence ? (carte ${cell.i + 1})</div>`);
          // texte d'abord (rapide), sinon l'image (le texte d'une case est souvent trop petit)
          const g = await App.views.scan.detectGame(cell.blob).catch(() => '') || await App.views.scan.visualGame(cell.ctx || cell.blob, Object.keys(votes)[0] || S.game).catch(() => '');
          if (g && (votes[g] = (votes[g] || 0) + 1) >= 2) break;
        }
        const best = Object.entries(votes).sort((a, b) => b[1] - a[1]);
        if (best[0] && (best[0][1] >= 2 || best.length === 1)) setGame(best[0][0]);
      }
      let rotChecked = !S.autoRot; // cartes couchées : on vérifie le sens (haut de la carte à droite ou à gauche) sur la 1re carte lue
      for (const cell of S.cells) {
        if (S.stopped || !alive()) return;
        cell.state = 'lecture'; S.prog = { step: 'Lecture des cartes', done: cell.i, total: n }; X.drawResults();
        setStatus(`<div class="spinner"></div><div style="text-align:center">Carte ${cell.i + 1} / ${n}…</div>`);
        const st = (m) => { if (alive()) setStatus(`<div class="spinner"></div><div style="text-align:center">Carte ${cell.i + 1} / ${n} — ${esc(m)}</div>`); };
        try {
          await X.recogOne(cell, hint, st);
          // pas sûre avec la découpe habituelle : on essaie la carte ajustée sur ses vrais bords, gardée seulement si sûre
          // (pas si l'image a déjà nettement reconnu la carte : le doute vient alors d'une jumelle au même dessin, la relire n'y change rien)
          const imgSure = cell.cands[0] && (cell.cands[0].orb || 0) >= 25;
          if (cell.alt && cell.state !== 'sure' && !imgSure && !['vide', 'dos', 'autre', 'don'].includes(cell.state) && !S.stopped && alive()) {
            const test = { ...cell, blob: cell.alt.blob };
            await X.recogOne(test, hint, st);
            if (test.state === 'sure') {
              Object.assign(cell, { blob: test.blob, box: cell.alt.box, auto: cell.alt.auto, info: test.info, cands: test.cands, choice: test.choice, state: test.state, checked: test.checked, learnFrom: test.learnFrom });
              cell.url = URL.createObjectURL(cell.blob); urls.push(cell.url);
            }
            cell.alt = null;
          }
          if (!rotChecked && !['vide', 'dos', 'autre', 'don'].includes(cell.state)) {
            rotChecked = true;
            if (cell.state !== 'sure') {
              // l'autre sens donne-t-il une carte sûre ? si oui, toutes les cartes sont retournées
              const alt = await cellBlob(cell.i, -S.autoRot);
              const test = { ...cell, blob: alt.blob };
              await X.recogOne(test, hint, st);
              if (test.state === 'sure') {
                S.autoRot = -S.autoRot;
                for (const c of S.cells) {
                  if (c.i < cell.i) continue;
                  const nb = c === cell ? alt : await cellBlob(c.i);
                  c.blob = nb.blob; c.box = nb.box; c.auto = nb.auto; c.url = URL.createObjectURL(nb.blob); urls.push(c.url);
                }
                Object.assign(cell, { info: test.info, cands: test.cands, choice: test.choice, state: test.state, checked: test.checked, learnFrom: test.learnFrom });
              }
            }
          }
        } catch (e) { console.error(e); cell.state = 'erreur'; cell.error = e.message; }
        if (['sure', 'verifier'].includes(cell.state)) cell.found = Date.now(); // petit éclat sur la carte trouvée
        X.drawResults();
        await checkLicence(cell); // (v3.71 : mauvaise licence choisie ?)
      }
      // « Toutes » : les cartes lues avant que la licence soit reconnue sont relues dans la bonne licence
      for (const cell of S.reread || []) {
        if (S.stopped || !alive()) return;
        cell.state = 'lecture'; X.drawResults();
        try { await X.recogOne(cell, hint, () => {}); } catch (e) { console.error(e); cell.state = 'erreur'; }
        X.drawResults();
      }
      S.reread = null;
      // v3.17 : grille recalée sur les cartes reconnues à l'image (leurs vrais coins), puis cartes douteuses relues (voir scan-batch-realign.js)
      if (!burst && alive() && !S.stopped) await X.realign(hint, { cellBlob, ctxBlob, ctxRect, gridQuadOf, drawGrid });
      // Deuxième passe : la page semble rangée par série → on recompare les cartes incertaines à cette série
      S.prog = { step: 'Série de la page…', done: n, total: n };
      if (!hint && alive() && !S.stopped) await X.guessSeries(); // (toutes les licences, v2.94 : One Piece aussi)
      // Troisième passe : vérification par l'image (réseau de neurones + points clés)
      if (isPk() && alive() && !S.stopped && App.settings.visualCheck !== false) { S.timing = { text: performance.now() - tStart, warm: await warmP }; await X.visualPass(hint); }
      S.running = false; S.prog = null; S.pageDur = performance.now() - tStart;
      el.querySelector('#b-reset').disabled = false; el.querySelector('#b-fmt').disabled = false; el.querySelector('.fmt-pick').classList.remove('off'); el.querySelector('#b-go').disabled = false;
      el.querySelector('#b-set').disabled = false;
      setStatus('');
      X.drawResults();
      if (!burst) X.svAfterScan(); // écran plein écran : cartes à vérifier une par une, puis récapitulatif
    });

    // Scanner (classeur) — série de la page devinée et vérification par l’image : voir scanBatchParts.series
    Object.assign(X, App.scanBatchParts.series(X, { R, ad, alive, esc, isPk, setStatus, urls }));

    // Scanner (classeur/rafale) — écran plein écran (analyse, vérification, récapitulatif) : voir scanBatchParts.screen
    Object.assign(X, App.scanBatchParts.screen(X, { R, ad, burst, dims, el, esc, isPk, resultsEl, sv }));
    if (X.svBox()) X.svBox().addEventListener('click', (e) => { const b = e.target.closest('[data-sv]'); if (b && !b.disabled) X.svAction(b); });

    // Scanner (classeur/rafale) — liste des cartes reconnues, versions, lecture de chaque case : voir scanBatchParts.list
    Object.assign(X, App.scanBatchParts.list(X, { R, ad, alive, burst, dims, esc, isPk, readCard, resultsEl, setStatus, sv, urls }));
    // Scanner (classeur) — grille recalée sur les cartes reconnues à l’image : voir scanBatchParts.realign
    Object.assign(X, App.scanBatchParts.realign(X, { alive, dims, esc, setStatus, urls }));

    resultsEl.addEventListener('change', async (e) => {
      if (e.target.id === 'b-set-after' && e.target.value && !S.running) {
        const opt = e.target.selectedOptions[0];
        S.running = true;
        await X.applySeries(e.target.value, opt.textContent.replace(/\s*\(\d{4}\)$/, ''), 0, false);
        if (!burst && isPk() && alive()) await X.visualPass(e.target.value);
        S.running = false; setStatus(''); X.drawResults();
        return;
      }
      const ck = e.target.closest('[data-check]');
      if (ck) { S.cells[+ck.dataset.check].checked = ck.checked; X.drawResults(); return; }
      const md = e.target.closest('[data-mode]');
      if (md) { S.cells[+md.dataset.mode].mode = md.value; X.drawResults(); return; }
      // version corrigée à la main (normale / holo / reverse, 1re édition)
      const vb = e.target.closest('[data-vbase]');
      if (vb) { const c = S.cells[+vb.dataset.vbase]; if (c.det) { c.det.base = vb.value; c.det.user = true; } X.drawResults(); return; }
      const vf = e.target.closest('[data-vfe]');
      if (vf) { const c = S.cells[+vf.dataset.vfe]; if (c.det) { c.det.fe = vf.checked; c.det.user = true; } X.drawResults(); return; }
      const s = e.target.closest('[data-choice]'); if (!s) return;
      const cell = S.cells[+s.dataset.choice];
      App.scanMemo.markPick(cell); // (v3.36 : proposition d'origine gardée, pour retenir la correction)
      cell.choice = s.value; cell.mode = null; cell.checked = !!s.value; // choisir une carte à la main = la cocher
      X.drawResults();
    });
    resultsEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.closest('[data-name],[data-num]')) resultsEl.querySelector(`[data-dosearch="${e.target.dataset.name || e.target.dataset.num}"]`).click();
    });
    resultsEl.addEventListener('click', async (e) => {
      if (e.target.closest('#b-sv-open')) { const l = X.toCheck(); if (l.length) X.svOpen('review', { list: l, idx: 0 }); else X.svOpen('recap'); return; }
      if (e.target.closest('#b-next')) { if (burst) X.resetBurst(); else el.querySelector('#b-reset').click(); return; }
      if (e.target.closest('#b-all')) { S.cells.forEach((c) => { if (c.choice && !c.saved) c.checked = true; }); X.drawResults(); return; }
      if (e.target.closest('#b-none')) { S.cells.forEach((c) => { c.checked = false; }); X.drawResults(); return; }
      if (e.target.closest('#b-undo-series')) { X.undoSeries(); return; }
      const nbk = e.target.closest('[data-notback]');
      if (nbk && !S.running) {
        const cell = S.cells[+nbk.dataset.notback];
        S.running = true; X.drawResults();
        await X.recogCell(cell, el.querySelector('#b-set').value || (S.detected && S.detected.id) || '', true);
        if (cell.state === 'vide') cell.state = 'inconnue';
        S.running = false; setStatus(''); X.drawResults();
        return;
      }
      const vb = e.target.closest('[data-versions]');
      if (vb) {
        const cell = S.cells[+vb.dataset.versions];
        const cur = cell.cands.find((x) => x.id === cell.choice);
        if (!cur) return;
        vb.disabled = true; vb.textContent = 'Chargement…';
        const list = await ad.versions(cur.name).catch(() => []);
        const seen = new Set(list.map((x) => x.id));
        cell.cands = [...list, ...cell.cands.filter((x) => !seen.has(x.id))];
        App.util.toast(`${list.length} versions de ${cur.name} dans la liste : choisis la bonne`);
        X.drawResults();
        const s = resultsEl.querySelector(`[data-choice="${cell.i}"]`); if (s) s.focus();
        return;
      }
      const f = e.target.closest('[data-find]');
      if (f) { resultsEl.querySelector(`[data-box="${f.dataset.find}"]`).classList.toggle('hidden'); return; }
      const d = e.target.closest('[data-dosearch]');
      if (d) {
        const cell = S.cells[+d.dataset.dosearch];
        d.disabled = true; d.textContent = '…';
        try {
          const nameQ = resultsEl.querySelector(`[data-name="${cell.i}"]`).value, numQ = resultsEl.querySelector(`[data-num="${cell.i}"]`).value;
          // One Piece : par le code (« OP10-001 ») s'il est donné, sinon par le nom
          const cands = isPk() ? await R.manual(cell.blob, nameQ, numQ) : await ad.manual(cell.blob, nameQ, numQ);
          if (!cands.length) { App.util.toast('Aucune carte trouvée'); }
          else { App.scanMemo.markPick(cell); cell.cands = cands; cell.choice = cands[0].id; cell.state = 'verifier'; cell.checked = true; }
        } catch (err) { App.util.toast(err.message); }
        X.drawResults();
        return;
      }
      const rc = e.target.closest('[data-recrop]');
      if (rc && !S.running) {
        const cell = S.cells[+rc.dataset.recrop];
        const nb = await App.ui.cropImage(S.photo.blob, { title: `Recadrer la carte ${cell.i + 1}`, initial: cell.box, withBox: true });
        if (!nb) return;
        cell.box = nb.box;
        if (cell.saved) {
          await App.col.replacePhoto(cell.key, cell.photoId, nb.blob);
          if (S.pageId) await App.col.setPhotoSource(cell.key, cell.photoId, { page: S.pageId, rect: cell.box });
          cell.blob = nb.blob; cell.url = URL.createObjectURL(cell.blob); urls.push(cell.url);
          App.util.toast('Photo recadrée ✓');
          X.drawResults();
          return;
        }
        cell.blob = nb.blob; cell.url = URL.createObjectURL(cell.blob); urls.push(cell.url); cell.auto = true;
        S.running = true; X.drawResults();
        await X.recogCell(cell, el.querySelector('#b-set').value || (S.detected && S.detected.id) || '');
        S.running = false; setStatus(''); X.drawResults();
        return;
      }
      if (e.target.closest('#b-add')) {
        const todo = S.cells.filter((c) => c.choice && X.modeOf(c) !== 'rien').map((c) => ({ c, mode: X.modeOf(c) }));
        e.target.disabled = true;
        const keys = [];
        // la page est gardée sur cet appareil : on pourra recadrer une carte depuis sa fiche
        if (!S.pageId && S.photo) { try { S.pageId = await App.col.keepPage(S.photo.blob); } catch (err) { console.warn(err); } }
        for (const { c } of todo) c.saved = true; const labP = labPage(); for (const { c } of todo) c.saved = false; // (résumé de la page pour le labo : ces cartes comptées enregistrées)
        for (const { c, mode } of todo) {
          const cand = c.cands.find((x) => x.id === c.choice);
          if (!cand) continue;
          const picked = c.det && c.det.id === cand.id ? X.versOf(c) : null; // version vue (et corrigée) dans la liste
          // (v3.60, labo : ce que le scanner avait proposé — la proposition d'origine si la case a été changée à la main)
          const { top, list: proposed } = proposedOf(c), read = readOf(c);
          const key = await R.addScanned(picked && picked.length ? { ...cand, pickedVariants: picked } : cand, c.blob, mode === 'nouvelle' ? null : mode, S.game, { mode: modeQ, doubt: !!(c.det && !c.det.user && !c.det.sure), user: !!(c.det && c.det.user), cands: proposed, read, corrige: !top || top.id !== cand.id, extra: labP || burst ? { page: labP, cell: c.i } : undefined });
          // v3.36 : carte choisie à la main → correction retenue, scan raté gardé dans le carnet
          if (c.sys) App.scanMemo.batchPicked(S.game, burst ? 'rafale' : 'classeur', c, cand, read).catch(() => {});
          c.vers = mode === 'rien' ? null : (R.lastVariants ? R.lastVariants.list : null);
          keys.push(key);
          const it = App.col.byKey(key);
          c.key = key; c.cand = cand;
          c.photoId = mode === 'rien' ? null : it.photos[it.photos.length - 1];
          if (c.photoId && S.pageId && c.box) await App.col.setPhotoSource(key, c.photoId, { page: S.pageId, rect: c.box });
        }
        App.col.refreshPrices([...new Set(keys)], 'Prix');
        // les cartes enregistrées restent affichées (marquées ✓) : on peut continuer avec les autres
        for (const { c } of todo) {
          c.saved = true; c.checked = false;
          const pc = burst ? c.live : S.pageCert; c.pc = pc;
          c.cert = !App.cloud.enabled || !c.photoId ? '' : !App.cloud.user ? 'connecte-toi pour certifier'
            : !pc ? (burst ? (c.live === null ? 'certification désactivée' : 'photo importée') : 'page non certifiée (bouton « Photo certifiée » pour le badge)')
            : !pc.passed ? pc.reasons[0] : 'encours';
          if (c.cert && c.cert !== 'encours') App.certify.note(c.key, c.photoId, c.cert === 'photo importée' ? 'photo importée depuis la galerie' : c.cert);
        }
        // certification des cartes bien reconnues (l'une après l'autre, en arrière-plan)
        (async () => {
          for (const { c } of todo) {
            if (c.cert !== 'encours') continue;
            const ident = await App.certify.identity(c.blob, c.cand, S.game);
            const r = await App.certify.finish(c.key, c.photoId, c.pc, ident);
            c.cert = r.ok ? 'ok' : r.reason;
            if (alive()) X.drawResults();
          }
        })();
        App.util.toast(`${keys.length} carte${keys.length > 1 ? 's' : ''} enregistrée${keys.length > 1 ? 's' : ''} ✓`);
        // v3.41 (Arnaud) : validées depuis le récapitulatif → pas de retour au récap ni à la liste, on repart sur un nouveau scan
        // (la certification en arrière-plan continue : elle garde ses propres cartes)
        // v3.57 : aussi depuis la liste détaillée (« pareil » : après la validation, le scan suivant)
        S.newAfterSave = false;
        // (v3.86 : la dernière carte prise est gardée en mémoire : encore dans la main, elle n'est pas reprise en double au redémarrage)
        if (burst) { const keep = S.rLast; X.resetBurst(); if (S.rUsedCam) { S.rLast = keep; S.rArmed = false; S.rDiff = 0; el.querySelector('#r-start').click(); } } // (rafale : la caméra repart si on s'en servait)
        else el.querySelector('#b-reset').click();
        window.scrollTo(0, 0);
      }
    });

    // Scanner — rafale (caméra ouverte, cartes prises toutes seules) : voir scanBatchParts.burst
    Object.assign(X, App.scanBatchParts.burst(X, { R, RAFALE_CERT, ad, alive, burst, cam, certOn, el, esc, resultsEl, setStatus, sv, urls, view }));
    // v3.62 : classeur feuilleté (essai, comptes testeurs) : voir scanBatchParts.flip
    const { flipStop, flipNext, flipButtons } = App.scanBatchParts.flip(X, { alive, burst, cam, dims, el, setStatus, startGrid, view });
    X.flipNext = flipNext;
    // v4.17 : pages de classeur en rafale sans certification : voir scanBatchParts.pages
    const { pagesStop, pagesQueue, pagesButtons } = App.scanBatchParts.pages(X, { alive, burst, cam, dims, el, setStatus, view });
    X.pagesQueue = pagesQueue;
    X.flipButtons = (...a) => { flipButtons(...a); pagesButtons(); };
    { const rb = X.resetBurst; X.resetBurst = (...a) => { labLeftover(); return rb(...a); }; } // (v3.61 : rafale remise à zéro → cartes non enregistrées au labo)
    if (burst) {
      el.querySelector('#r-start').addEventListener('click', async () => {
        S.rUsedCam = true;
        if (sv.open) X.svClose(); // on reprend la rafale : l'écran d'analyse se ferme
        try { await cam.start(); }
        catch (e) { setStatus(`<b>Caméra indisponible.</b><br><span class="small muted">${esc(e.message)}. Autorise la caméra, ou utilise « Choisir des photos ».</span>`); return; }
        App.sfx.unlock();
        view.insertAdjacentHTML('beforeend', `<div class="r-live">${X.wantCert() ? 'Monte une carte dans le cadre, <b>dos</b> visible' : 'Présente une carte dans le cadre'}</div>`);
        if (X.wantCert()) App.certify.prepare('rafale');
        S.rPrev = null; S.rStable = 0; S.rSeen = 0; X.rStrip(); // (v3.82 : la bande des cartes déjà prises revient à la reprise)
        S.rTrk = null;
        if (S.rTimer) clearInterval(S.rTimer); // (v3.86 : jamais deux battements en même temps si la rafale est relancée deux fois)
        S.rTimer = setInterval(X.rTick, 100);
        el.classList.add('r-shooting'); // (v3.83, Arnaud : pendant les photos, pas de liste sous la caméra ni de page qui défile ; la lecture continue en fond, visible dans la bande .r-strip)
        el.querySelector('#r-start').classList.add('hidden'); el.querySelector('#r-files-btn').classList.add('hidden');
        el.querySelector('#r-pause').classList.remove('hidden');
        window.scrollTo({ top: Math.max(0, view.getBoundingClientRect().top + window.scrollY - 70), behavior: 'smooth' });
      });
      el.querySelector('#r-pause').addEventListener('click', () => { X.rStop(); if (S.cells.length) X.burstReview(); }); // (v3.55 : l'écran d'analyse dès la 1re carte, plus de liste à chercher en bas)
      // tuiles « Certifier / Juste la photo » (v3.58, comme en carte seule ; retenu dans les réglages) — aussi pendant la rafale
      el.addEventListener('click', (e) => {
        const b = e.target.closest('.cp-opt'); if (!b) return;
        App.settings.certRafale = b.dataset.cert === '1'; App.col.saveSettings().catch(() => {});
        el.querySelectorAll('.cp-opt').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
        if (view.querySelector('.scan-empty')) view.innerHTML = App.views.scan.empty('rafale');
        if (X.wantCert()) App.certify.prepare('rafale');
        S.rTrk = null; S.rStable = 0;
      });
      // photos de la galerie (plusieurs d'un coup) : ajoutées à la liste, sans certification
      el.querySelector('#r-files').addEventListener('change', async (e) => {
        S.rUsedCam = false;
        const files = [...e.target.files]; e.target.value = '';
        let pages = 0;
        for (const f of files) {
          try {
            const img = await createImageBitmap(f);
            let lp = { page: false }; try { lp = R.looksLikePage(img); } catch (err) { /* */ }
            if (lp.page) { pages++; continue; }
            const W = img.width, H = img.height;
            // (comme pour une carte seule : le cadre trouvé n'est gardé que si la carte fait plus de 55 % de la hauteur)
            const f0 = R.locateCard(img, { x: 0, y: 0, w: W, h: H }, 0.45), found = f0 && f0.h > H * 0.55 ? f0 : null;
            const cell = found ? { x: found.x / W, y: found.y / H, w: found.w / W, h: found.h / H } : (() => { const h = Math.min(0.94, 0.94 * W / H / (63 / 88)); const w = h * H / W * (63 / 88); return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }; })();
            // v2.89 : d'abord le détourage sur les 4 bords (forme de carte vérifiée), le cadre ci-dessus en secours
            let cut = null; try { cut = R.cutCard(img, { x: 0.01, y: 0.01, w: 0.98, h: 0.98 }); if (cut && cut.fit < 0.45) cut = null; } catch (err) { /* */ }
            const r = cut || R.cellCard(img, cell);
            const blob = await new Promise((res) => r.canvas.toBlob(res, 'image/jpeg', 0.9));
            X.addBurstCell(blob, !!cut || r.auto || !!found, undefined, f);
          } catch (err) { console.warn(err); }
        }
        if (files.length - pages >= 1) X.burstReview(); // (v3.55 : dès 1 carte) l'écran d'analyse
        if (pages) App.util.toast(`${pages} photo${pages > 1 ? 's' : ''} de page${pages > 1 ? 's' : ''} ignorée${pages > 1 ? 's' : ''} : utilise « Page de classeur » pour celles-là`);
      });
    }

    return () => { S.stopped = true; X.lockScroll(false); if (S.rTimer) clearInterval(S.rTimer); flipStop(); pagesStop(false); cam.stop(); urls.forEach((u) => URL.revokeObjectURL(u)); };
  },
});
