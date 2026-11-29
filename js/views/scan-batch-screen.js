/* Scanner (classeur/rafale) — écran plein écran (analyse, vérification, récapitulatif) — morceau de la fonction de scan-batch.js (découpage automatique v3.06 ; état partagé : X.S). */
App.scanBatchParts = App.scanBatchParts || {};
App.scanBatchParts.screen = (X, { R, ad, burst, dims, el, esc, isPk, resultsEl, sv }) => {
  const { S } = X;
    // ---------- Écran plein écran de la page (v2.32, idée d'Arnaud : « plus visuel, moins bordélique ») ----------
    // 1) analyse : la carte en cours en grand avec l'animation, ce qui a été lu, la mini-page ;
    // 2) seulement les cartes « à vérifier », une par une, avec de gros boutons ; 3) récapitulatif + « Enregistrer ».
    // La liste détaillée reste disponible (« Voir la liste »), et l'analyse continue pendant ce temps.
    const svBox = () => el.querySelector('#b-sv');
    const lockScroll = (on) => document.documentElement.classList.toggle('sv-lock', on);
    // v4.17 (pages en rafale, Arnaud : « 5 h pour un classeur ») : page dont toutes les cartes sont sûres → enregistrée et page
    // suivante toute seule après AUTO_MS ; toucher l'écran arrête le compte à rebours (on vérifie à la main, comme avant)
    const AUTO_MS = 4000;
    function autoStop() { if (S.autoNextT) { clearTimeout(S.autoNextT); S.autoNextT = null; S.autoNextAt = 0; return true; } return false; }
    function autoNext() {
      autoStop(); S.autoNextAt = performance.now();
      S.autoNextT = setTimeout(() => { S.autoNextT = null; S.autoNextAt = 0; if (sv.open && sv.mode === 'recap' && !S.running) saveAndNext(); }, AUTO_MS);
    }
    {
      const b = svBox();
      if (b) b.addEventListener('pointerdown', (e) => { if (S.autoNextT && !e.target.closest('[data-sv="save"]') && autoStop()) drawSV(); });
    }
    function svOpen(mode, extra = {}) { if (mode !== 'recap') autoStop(); Object.assign(sv, { open: true, mode, single: false }, mode === 'recap' ? { filter: '' } : {}, extra); lockScroll(true); drawSV(); }
    function svClose() { autoStop(); sv.open = false; lockScroll(false); drawSV(); X.drawResults(); }
    /** Cartes qui méritent un coup d'œil : pas sûres, ou pas reconnues */
    const toCheck = () => S.cells.filter((c) => !c.saved && ['verifier', 'inconnue'].includes(c.state)).map((c) => c.i);
    const cardOf = (c) => c.cands.find((x) => x.id === c.choice) || null;
    const visOf = (x) => esc(ad.img.card(x, 'low'));
    const durTxt = (ms) => { const s = Math.round(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`; };
    /**
     * La page en vignettes : chaque pochette montre ta photo (grisée en attente), puis le visuel officiel une fois la carte
     * trouvée ; bordure selon l'état ; la carte en cours clignote. Classeur ouvert : les 2 pages côte à côte.
     */
    function miniPage(cur, tap = false) { // tap (récapitulatif) : toucher une vignette ouvre la carte
      const per = S.cells.length > 9 && dims()[0] === 6 ? 9 : S.cells.length, cols = per === 9 ? 3 : dims()[0], parts = [];
      for (let s = 0; s < S.cells.length; s += per) parts.push(S.cells.slice(s, s + per));
      const rows = Math.ceil(per / cols);
      const th = (c) => {
        const x = cardOf(c), st = c.saved ? 'saved' : c.state, done = ['sure', 'verifier'].includes(st) || c.saved;
        const src = done && x ? visOf(x) : (c.state === 'lecture' && c.view) || c.url, empty = ['vide', 'dos', 'autre', 'don'].includes(st);
        const off = tap && !c.saved && (!c.choice || !c.checked) ? ' off' : '', btn = tap && !empty && !c.saved;
        const inner = `${empty ? '' : `<img src="${src}" alt="">`}${off ? '' : st === 'sure' || c.saved ? '<b>✓</b>' : st === 'verifier' ? '<b>?</b>' : ''}`;
        return btn ? `<button class="sv-th st-${st}${off}" data-sv="open" data-i="${c.i}" title="Carte ${c.i + 1}">${inner}</button>`
          : `<span class="sv-th st-${st}${off}${c === cur ? ' cur' : ''}${c.found && Date.now() - c.found < 1500 ? ' pop' : ''}" title="Carte ${c.i + 1}">${inner}</span>`;
      };
      return `<div class="sv-board" style="--cols:${cols * parts.length};--rows:${rows}">${parts.map((p) => `<div style="grid-template-columns:repeat(${cols},1fr)">${p.map(th).join('')}</div>`).join('')}</div>`;
    }
    /** Résultat de la certification de la page, rappelé dans l'écran d'analyse (sur téléphone il recouvre tout : avant, le message disparaissait) */
    function svCert() {
      // v4.00 (Arnaud : « indique le nombre de pages restantes ») : pages feuilletées lues l'une après l'autre
      const fc = !burst && S.flipCur, flip = fc ? `<div class="small sv-flip" style="margin:6px 0"><b>${fc.plain ? '' : 'Certification : '}Page ${fc.i} sur ${fc.of}</b>${fc.of > fc.i ? ` <span class="muted">· encore ${fc.of - fc.i} page${fc.of - fc.i > 1 ? 's' : ''} après celle-ci</span>` : ' <span class="muted">· dernière page</span>'}</div>` : '';
      const pc = !burst && S.pageCert; if (!pc) return flip;
      return flip + (pc.passed ? `<div class="small cert-ok" style="margin:6px 0">${App.icons.icon('shield', 14)} Page certifiée en direct : les cartes bien reconnues seront certifiées</div>`
        : `<div class="small" style="margin:6px 0">${App.icons.icon('shield', 14)} <b>Page non certifiable</b> : ${esc(pc.reasons.join(', '))}</div>`);
    }
    function svTop(label, right, bar) {
      return `<div class="sv-top"><div class="bprog-lbl"><span>${label}</span><b>${right || ''}</b></div>${bar || ''}</div>`;
    }
    /** Écran d'analyse : la carte en cours en grand (rayon de scan), la vignette du visuel trouvé dans son coin, la page en dessous */
    function svScan() {
      const cur = S.cells.find((c) => c.vscan) || S.cells.find((c) => c.state === 'lecture');
      const p = S.prog, off = cur && cardOf(cur);
      const step = !p ? 0 : /^(Lecture des|Découpe)/.test(p.step) ? 1 : /^Série/.test(p.step) ? 2 : 3;
      const steps = (burst ? ['Lecture'] : !isPk() ? ['Lecture + image', 'Série'] : ['Lecture', 'Série', 'Image']).map((s, k) => `<span class="${k + 1 === step ? 'on' : k + 1 < step ? 'past' : ''}">${k + 1 < step ? '✓' : k + 1} ${s}</span>`).join('');
      return `
        <div class="sv-head">
          <div class="sv-steps">${steps}</div>
          <div class="sv-count">${p ? `<b>${Math.min(p.done + 1, p.total)}</b><span>/ ${p.total}</span>` : ''}</div>
        </div>
        ${p ? `<div class="bprog-bar ${p.kind === 'img' ? 'img' : ''}"><i style="width:${Math.round((100 * p.done) / Math.max(1, p.total))}%"></i></div>` : ''}
        ${svCert()}
        <div class="sv-stage">
          ${cur ? `<span class="sv-shot"><span class="bphoto sv-card ${cur.vscan ? 'scan-img' : 'scan-txt'}"><img src="${(cur.state === 'lecture' && cur.view) || cur.url}" alt="Ta carte ${cur.i + 1}"><i class="bscan"></i>${cur.vscan ? '<i class="bdot"></i>'.repeat(7) : ''}</span>
            ${off ? `<span class="sv-pip ${cur.state === 'sure' ? 'hit' : ''}"><img src="${visOf(off)}" alt="Carte envisagée">${cur.state === 'sure' ? '<b>✓</b>' : ''}</span>` : ''}</span>`
            : '<div class="spinner"></div>'}
        </div>
        <div class="sv-caption">
          <div class="sv-title">${off ? esc(off.name) : cur ? 'Recherche…' : 'Préparation de la page…'}</div>
          <div class="sv-sub">${p ? esc(p.step) : ''}${cur ? ` · carte ${cur.i + 1}` : ''}${cur && cur.info ? ` · lu : ${esc(R.readSummary(cur.info))}` : ''}</div>
        </div>
        ${miniPage(cur)}
        <button class="linkbtn sv-list" data-sv="close">Voir la liste pendant ce temps →</button>`;
    }
    function svReview() {
      const c = S.cells[sv.list[sv.idx]];
      if (!c) return svRecap();
      const cur = cardOf(c);
      const sureN = S.cells.filter((x) => !x.saved && x.state === 'sure').length;
      const others = c.cands.filter((x) => x !== cur).slice(0, 4);
      const twin = cur && others.find((x) => App.util.norm(x.name) === App.util.norm(cur.name));
      const g = c.game || S.game, code = (x) => esc(App.views.scan.codeOf(g, x)); // (v3.51 : code complet, ex. « RGBT-FR007 »)
      const why = !cur ? 'Carte pas reconnue avec certitude : choisis parmi les propositions, ou cherche-la.'
        : twin ? `Même dessin que ${esc(App.views.scan.setLabel(twin))} · ${code(twin)} : laquelle est-ce ?`
        : 'Pas tout à fait sûr : c’est bien elle ?';
      return `${svTop(sv.single ? `Carte ${c.i + 1}` : `${sureN ? `${sureN} reconnue${sureN > 1 ? 's' : ''} · ` : ''}<span class="warn">${sv.list.length} à vérifier</span>`, sv.single ? '' : `${sv.idx + 1} / ${sv.list.length}`)}
        <div class="sv-pair"><span class="bphoto"><img src="${c.url}" alt="Ta carte ${c.i + 1}"></span>
          ${cur ? `<span class="sv-offwrap vfx vfx-${vfxOf(c, cur)}"><img class="sv-off" src="${visOf(cur)}" alt="Visuel officiel"></span>` : '<span class="sv-off sv-wait"><b>?</b></span>'}</div>
        <div class="sv-name">${cur ? `${esc(cur.name)} <span class="muted">· ${esc(App.views.scan.setLabel(cur))} · ${isPk() ? esc(cur.localId) : `<span class="sc-code">${code(cur)}</span>`}</span>` : 'Carte non reconnue'}</div>
        <div class="sv-why">${why}</div>
        ${isPk() ? '' : App.views.scan.codeZoomBox(g, c.zoom && c.zoom.blob === c.blob && c.zoom.url)}
        ${svVersions(c, cur)}
        ${others.length ? `<div class="sv-alts"><span class="small muted">${cur ? 'Ou bien l’une de celles-ci :' : 'Propositions :'}</span>
          <div>${others.map((x) => `<button class="sv-alt" data-sv="pick" data-id="${esc(x.id)}"><img src="${visOf(x)}" alt=""><span><b>${esc(x.name)}</b></span><span class="muted">${isPk() ? esc(x.localId) : `<span class="sc-code">${code(x)}</span>`} · ${esc((x.set && x.set.name) || '')}</span></button>`).join('')}</div></div>` : ''}
        <div class="sv-acts">
          ${cur ? `<button class="btn primary" data-sv="yes">✓ C’est elle</button>` : ''}
          <button class="btn" data-sv="search">🔎 Chercher</button>
          <button class="btn" data-sv="no">Ne pas l’ajouter</button>
        </div>
        <div class="sv-nav">${!sv.single && sv.idx > 0 ? '<button class="linkbtn" data-sv="prev">← Carte précédente</button>' : '<span></span>'}<button class="linkbtn" data-sv="close">Voir la liste détaillée</button></div>`;
    }
    /** Version de la carte (normale / holo / reverse, 1re édition) : mesurée sur la photo, corrigeable ici avant l'enregistrement */
    function svVersions(c, cur) {
      if (!cur || !cur.variants) return '';
      const opts = X.baseOpts(cur), fe = !!cur.variants.firstEdition;
      if (opts.length <= 1 && !fe) return '';
      const v = (c.det && c.det.id === cur.id && X.versOf(c)) || [];
      const how = !c.det || c.det.id !== cur.id || c.det.measuring ? 'mesure…' : c.det.user ? 'choisie' : c.det.sure ? 'mesurée sur la photo' : 'à vérifier';
      const b = v.find((x) => x !== 'firstEdition');
      const hint = { holo: 'Aperçu holo : l’illustration brille.', reverse: 'Aperçu reverse : tout brille sauf l’illustration.', normal: 'Normale : rien ne brille.' }[b] || '';
      return `<div class="sv-vers"><span class="small muted">Version <span class="${how === 'à vérifier' ? 'warn' : ''}">(${how})</span></span>
        <div class="chips">${opts.map((k) => `<button class="chip ${v.includes(k) ? 'on' : ''}" data-sv="vbase" data-v="${k}">${X.VN[k]}</button>`).join('')}
        ${fe ? `<button class="chip ${v.includes('firstEdition') ? 'on' : ''}" data-sv="vfe">1ʳᵉ éd.</button>` : ''}</div>
        ${hint && opts.length > 1 ? `<span class="small muted">${hint} <span class="sv-vnote">(simulé sur le visuel officiel : TCGdex n’a qu’une image par carte)</span></span>` : ''}</div>`;
    }
    /**
     * Effet de la version sur le visuel officiel (demande d'Arnaud : comparer avec sa carte) : TCGdex n'a qu'une image
     * par carte, on simule donc où ça brille — holo = l'illustration, reverse = tout sauf l'illustration.
     */
    function vfxOf(c, cur) {
      if (!cur || !cur.variants || !c.det || c.det.id !== cur.id || c.det.measuring) return '';
      const b = (X.versOf(c) || []).find((x) => x !== 'firstEdition');
      return b === 'holo' || b === 'reverse' ? b : '';
    }
    /**
     * Étiquette de version posée sur la carte dans le récapitulatif (demande d'Arnaud) : ce qui a été trouvé,
     * orange avec « ? » si pas sûr ; un appui passe à la version suivante (normale → holo → reverse).
     */
    function versPill(c, cur) {
      if (!cur.variants) return '';
      const opts = X.baseOpts(cur); if (opts.length <= 1) return ''; // une seule version possible : rien à choisir
      const measured = c.det && c.det.id === cur.id && !c.det.measuring;
      const v = (measured && X.versOf(c)) || [], base = v.find((x) => x !== 'firstEdition');
      const doubt = !measured || (!c.det.user && !c.det.sure);
      const label = measured ? `${X.VN[base] || '—'}${v.includes('firstEdition') ? ' · 1ʳᵉ éd.' : ''}` : 'Version…';
      return `<button class="sv-vpill ${doubt ? 'doubt' : ''}" data-sv="vcycle" data-i="${c.i}" title="Touche pour passer à la version suivante">${label}${doubt && measured ? ' ?' : ''} <span aria-hidden="true">↻</span></button>`;
    }
    /** Ce que deviendra la carte à l'enregistrement : [clé, étiquette] */
    const recapTag = (c) => {
      if (c.saved) return ['ok', 'Enregistrée ✓'];
      if (!c.choice || !c.checked) return ['off', 'Pas ajoutée'];
      const m = X.modeOf(c);
      return m === 'nouvelle' ? ['new', 'Nouvelle'] : m === 'doublon' ? ['dup', 'Doublon'] : m === 'photo' ? ['dup', 'Nouvelle photo'] : ['own', 'Déjà dans ton Dex'];
    };
    const RECAP_F = { new: 'Nouvelles', dup: 'Doublons', own: 'Déjà dans ton Dex', off: 'Pas ajoutées', ok: 'Enregistrées' };
    /**
     * Récapitulatif (v3.37, Arnaud : « bordélique quand il y a beaucoup de cartes, dans le même format que l'analyse ») :
     * en-tête et page en vignettes comme l'écran d'analyse (toucher une vignette = la carte), compteurs qui filtrent,
     * puis une ligne par carte (visuel, nom, série · numéro, ce qu'elle devient, version) au lieu de grandes tuiles.
     */
    function svRecap() {
      const shown = S.cells.filter((c) => c.choice || !['vide', 'dos', 'autre', 'don', 'erreur'].includes(c.state));
      const ign = S.cells.length - shown.length;
      const chosen = S.cells.filter((c) => c.choice && !c.saved && X.modeOf(c) !== 'rien');
      const counts = {}; shown.forEach((c) => { const k = recapTag(c)[0]; counts[k] = (counts[k] || 0) + 1; });
      if (sv.filter && !counts[sv.filter]) sv.filter = '';
      const list = sv.filter ? shown.filter((c) => recapTag(c)[0] === sv.filter) : shown;
      const doubt = (c) => !c.saved && c.choice && c.state === 'verifier';
      const vGuess = S.autoNextT ? chosen.filter((c) => { const cur = cardOf(c); return cur && versPill(c, cur).includes('doubt'); }).length : 0; // (versions devinées, v4.17)
      const row = (c) => {
        const cur = cardOf(c), [k, t] = recapTag(c), vp = !c.saved && cur ? versPill(c, cur) : '';
        return `<div class="sv-row ${k}">
          <button class="sv-row-open" data-sv="open" data-i="${c.i}" ${c.saved ? 'disabled' : ''}>
            <span class="sv-row-img"><img src="${cur ? visOf(cur) : c.url}" alt="" loading="lazy"></span>
            <span class="sv-row-txt"><b>${cur ? esc(cur.name) : 'Non reconnue'}</b>
              <span class="muted">${cur ? `${isPk() ? '' : esc(App.views.scan.codeOf(c.game || S.game, cur)) + ' · '}${esc(App.views.scan.setLabel(cur))}${isPk() ? ' · ' + esc(cur.localId) : ''}` : 'Touche pour la chercher'}</span>
              </span></button>
          <span class="sv-row-side"><span class="sv-tag">${t}</span>${doubt(c) ? '<span class="sv-tag warn">à vérifier ?</span>' : ''}${vp}</span></div>`;
      };
      const chips = Object.keys(RECAP_F).filter((k) => counts[k]);
      return `
        <div class="sv-head">
          <div class="sv-rtitle"><b>Récapitulatif</b><span class="muted small">${S.pageDur ? `analyse : ${durTxt(S.pageDur)}` : burst ? 'rafale' : 'page'}</span></div>
          <div class="sv-count"><b>${shown.length}</b><span>carte${shown.length > 1 ? 's' : ''}</span></div>
        </div>
        <div class="bprog-bar done"><i style="width:100%"></i></div>
        ${svCert()}
        ${S.autoNextT ? `<div class="sv-autonext" role="status"><b>Tout est sûr</b> : j’enregistre et je passe à la suite toute seule. <span class="muted">${vGuess ? `${vGuess} version${vGuess > 1 ? 's' : ''} (normale, holo…) devinée${vGuess > 1 ? 's' : ''} : modifiable ensuite dans ton Dex. ` : ''}Touche l’écran pour vérifier d’abord.</span> <button class="linkbtn" data-sv="noauto">Toujours vérifier moi-même</button><span class="sv-autobar"><i style="animation-duration:${AUTO_MS}ms;animation-delay:-${Math.round(performance.now() - S.autoNextAt)}ms"></i></span></div>` : ''}
        ${miniPage(null, true)}
        ${chips.length > 1 ? `<div class="sv-filters">
          <button class="sv-f ${sv.filter ? '' : 'on'}" data-sv="filter" data-f="">Toutes <b>${shown.length}</b></button>
          ${chips.map((k) => `<button class="sv-f f-${k} ${sv.filter === k ? 'on' : ''}" data-sv="filter" data-f="${k}">${RECAP_F[k]} <b>${counts[k]}</b></button>`).join('')}</div>` : ''}
        <div class="sv-rows">${list.map(row).join('')}</div>
        <div class="small muted sv-hint">${ign ? `${ign} case${ign > 1 ? 's' : ''} ignorée${ign > 1 ? 's' : ''} (vide, dos ou autre licence). ` : ''}Touche une carte pour la changer, ou sa version (<b class="warn">?</b> = pas sûre) pour passer à la suivante.</div>
        <div class="sv-acts sv-final">
          ${chosen.length ? `<button class="btn primary" data-sv="save">✓ Enregistrer ${chosen.length} carte${chosen.length > 1 ? 's' : ''} dans mon Dex${S.flipCur && S.flipCur.of > S.flipCur.i ? ' · page suivante' : ''}</button>`
            // v4.00 (Arnaud : « quand toutes les cartes sont déjà dans mon Dex je suis bloqué ») : rien à enregistrer → on passe à la suite
            : `<button class="btn primary" data-sv="save">${S.flipCur && S.flipCur.of > S.flipCur.i ? `Rien de nouveau · page suivante (${S.flipCur.i + 1} sur ${S.flipCur.of})` : 'Rien de nouveau · continuer'}</button>`}
          <button class="linkbtn" data-sv="close">Voir la liste détaillée</button>
        </div>`;
    }
    function drawSV() {
      const box = svBox(); if (!box) return;
      box.classList.toggle('hidden', !sv.open);
      if (!sv.open) { box.innerHTML = ''; return; }
      const ph = sv.mode !== 'scan' ? 'done' : S.cells.some((c) => c.vscan) ? 'img' : 'txt'; // couleurs de l'étape
      box.innerHTML = `<div class="sv-in sv-m-${sv.mode} ph-${ph}">${sv.mode === 'scan' ? svScan() : sv.mode === 'review' ? svReview() : svRecap()}</div>`;
      // zoom sur le code de la carte à vérifier (calculé une fois par photo de la case)
      const rc = sv.mode === 'review' && !isPk() && S.cells[sv.list[sv.idx]];
      if (rc && rc.blob && !(rc.zoom && rc.zoom.blob === rc.blob)) { const b = rc.blob; App.views.scan.codeZoom(rc.game || S.game, b).then((url) => { rc.zoom = { blob: b, url }; if (url && sv.open && sv.mode === 'review' && S.cells[sv.list[sv.idx]] === rc) App.views.scan.fillCodeZoom(box, rc.game || S.game, null, url); }); }
    }
    /** Fin de l'analyse : cartes à vérifier d'abord, sinon directement le récapitulatif */
    function svAfterScan() {
      if (!sv.open) return;
      // v4.00 : page feuilletée où aucune carte n'est trouvée (photo du sol en baissant le téléphone…) → page suivante
      if (!burst && S.flipCur && !S.cells.some((c) => ['sure', 'verifier'].includes(c.state))) {
        App.util.toast(`Page ${S.flipCur.i} : aucune carte trouvée sur la photo, je passe à la suite`);
        if (!S.flipQueue.length) svClose(); // (v4.02 : sinon l'écran d'analyse reste ouvert pour la page suivante)
        el.querySelector('#b-reset').click(); return;
      }
      const l = toCheck();
      if (l.length) return svOpen('review', { list: l, idx: 0 });
      if (!burst && S.flipCur && S.flipCur.plain && App.settings.pagesAutoSave !== false) autoNext(); // (avant le dessin du récapitulatif)
      svOpen('recap');
    }
    /** Rafale (dès la 1re carte, v3.55) : écran d'analyse ; lectures en cours → défilement, sinon cartes douteuses puis récapitulatif */
    function burstReview() {
      if (S.rPending > 0) return svOpen('scan');
      const l = toCheck();
      if (l.length) svOpen('review', { list: l, idx: 0 }); else svOpen('recap');
    }
    function svAction(b) {
      const a = b.dataset.sv, c = sv.mode === 'review' ? S.cells[sv.list[sv.idx]] : null;
      const next = () => {
        // v3.57 (Arnaud : « quand je valide sur le classeur, renvoie sur le prochain scan ») : dernière carte à vérifier
        // validée → les cartes sont enregistrées et on repart sur un nouveau scan (plus de passage par le récapitulatif)
        if (!sv.single && sv.idx >= sv.list.length - 1 && !(burst && S.rPending > 0)) return saveAndNext();
        if (sv.single || sv.idx >= sv.list.length - 1) Object.assign(sv, { mode: 'recap', single: false }); else sv.idx++;
        X.drawResults(); drawSV();
        const box = svBox(); if (box) box.scrollTop = 0;
      };
      if (a === 'close') return svClose();
      if (a === 'noauto') { App.settings.pagesAutoSave = false; App.col.saveSettings().catch(() => {}); autoStop(); App.util.toast('D’accord : chaque page attendra ton « Enregistrer »'); return drawSV(); }
      if (a === 'prev') { sv.idx = Math.max(0, sv.idx - 1); return drawSV(); }
      if (a === 'filter') { sv.filter = b.dataset.f; return drawSV(); } // (récapitulatif : seulement les nouvelles, les doublons…)
      if (a === 'yes' && c) { c.checked = true; c.mode = null; return next(); }
      if (a === 'no' && c) { c.checked = false; return next(); }
      if (a === 'pick' && c) { // une autre proposition : on la montre en grand, il reste à confirmer
        App.scanMemo.markPick(c); // (v3.36)
        c.choice = b.dataset.id; c.mode = null; c.checked = true; if (c.state === 'inconnue') c.state = 'verifier';
        X.drawResults(); return drawSV();
      }
      if (a === 'search' && c) {
        svClose();
        const box = resultsEl.querySelector(`[data-box="${c.i}"]`), tile = resultsEl.querySelector(`.btile[data-i="${c.i}"]`);
        if (box) box.classList.remove('hidden');
        if (tile) tile.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const inp = resultsEl.querySelector(`[data-name="${c.i}"]`); if (inp) setTimeout(() => inp.focus(), 400);
        return;
      }
      if (a === 'open') return svOpen('review', { list: [+b.dataset.i], idx: 0, single: true });
      if (a === 'vcycle') { // version suivante, directement depuis le récapitulatif
        const cc = S.cells[+b.dataset.i], cur = cc && cardOf(cc); if (!cur) return;
        const opts = X.baseOpts(cur), now = ((cc.det && cc.det.id === cur.id && X.versOf(cc)) || []).find((x) => x !== 'firstEdition');
        if (!cc.det || cc.det.id !== cur.id) cc.det = { id: cur.id, list: [] };
        cc.det.base = opts[(opts.indexOf(now) + 1) % opts.length]; cc.det.user = true; cc.det.measuring = false;
        X.drawResults(); return drawSV();
      }
      if ((a === 'vbase' || a === 'vfe') && c) { // version corrigée à la main
        const cur = cardOf(c); if (!cur) return;
        if (!c.det || c.det.id !== cur.id) c.det = { id: cur.id, list: [] };
        const had = (X.versOf(c) || []).includes('firstEdition');
        if (a === 'vbase') c.det.base = b.dataset.v; else c.det.fe = !had;
        c.det.user = true; c.det.measuring = false;
        X.drawResults(); return drawSV();
      }
      // v3.41 (Arnaud) : cartes validées depuis le récapitulatif → retour direct à un nouveau scan (voir #b-add, scan-batch.js)
      if (a === 'save') saveAndNext();
    }
    /** Enregistrer les cartes retenues puis repartir sur un nouveau scan (v3.41 récapitulatif, v3.57 aussi après la vérification) */
    function saveAndNext() {
      // v4.02 : pages feuilletées en attente → l'écran d'analyse reste ouvert pendant l'enregistrement, puis lit la suivante
      if (!burst && S.flipCur && S.flipQueue.length) { S.prog = null; sv.mode = 'scan'; drawSV(); } else svClose();
      const add = resultsEl.querySelector('#b-add');
      if (add && S.cells.some((c) => X.modeOf(c) !== 'rien')) { S.newAfterSave = true; add.click(); return; }
      // rien à enregistrer : directement le scan suivant
      if (burst) X.resetBurst(); else el.querySelector('#b-reset').click();
      window.scrollTo(0, 0);
    }

  return { burstReview, drawSV, lockScroll, svAction, svAfterScan, svBox, svClose, svOpen, toCheck };
};
