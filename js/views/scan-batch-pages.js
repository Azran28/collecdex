/*
 * Scanner — pages de classeur en rafale, sans certification (v4.17, Arnaud : « un classeur entier m'a pris 5 h » ;
 * « bien laisser le temps de prendre la photo, quitte à demander, sinon le résultat sera terrible »).
 * La caméra reste ouverte : on cadre une page, on ne bouge plus → une jauge se remplit (page immobile ~1 s) → vraie photo
 * pleine résolution (ImageCapture) ; si le téléphone ou la page a bougé PENDANT la photo, elle est refaite (jamais gardée
 * floue, jamais l'image vidéo qui est trop petite pour lire 9 cartes). Puis « tourne la page » : la page suivante n'est prise
 * que si elle est différente de la dernière photo. Mode « Je déclenche » : rien n'est pris sans appui sur « Photo »
 * (qui attend quand même que tout soit immobile). À la fin, les pages sont lues l'une après l'autre (file de scan-batch-flip.js :
 * S.flipQueue / X.flipNext, p.plain = sans badge). « Choisir des photos » (plusieurs) remplit la même file.
 * Morceau de scan-batch.js (état partagé : X.S).
 */
App.scanBatchParts = App.scanBatchParts || {};
App.scanBatchParts.pages = (X, { alive, burst, cam, dims, el, setStatus, view }) => {
  const { S } = X, T = App.pageTurn;
  S.pgTimer = null; S.pgOn = false; S.pgShots = [];
  const $ = (s) => el.querySelector(s);
  const STILL_N = 8;           // images immobiles de suite avant la photo (~1 s à 120 ms)
  const auto = () => App.settings.pagesAuto !== false;
  const hint = (html, cls = '') => { const h = view.querySelector('.r-live'); if (h) { h.className = `r-live ${cls}`; h.innerHTML = html; } };
  const step = (cur, mood = '') => App.views.scan.stepPills(view, ['Cadre', 'Immobile', 'Tourne'], cur, mood);
  const vib = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* */ } };
  const certMode = () => !burst && !!T && App.views.scan.certWanted('classeur');
  /** Boutons du bas : avant (Pages en rafale, Une page, Choisir des photos) / pendant (Photo, Retirer, Terminer) */
  function buttons() {
    const on = S.pgOn, c = certMode();
    const set = (s, hide) => { const b = $(s); if (b) b.classList.toggle('hidden', hide); };
    set('#b-pages', on || c || S.flipping); set('#b-native', on || c || S.flipping);
    const f2 = $('#b-file2'); if (f2) f2.closest('label').classList.toggle('hidden', on || c || S.flipping);
    set('#b-pshot', !on); set('#b-pundo', !on || !S.pgShots.length); set('#b-pstop', !on);
    const st = $('#b-pstop'), k = S.pgShots.length;
    if (st) st.textContent = k ? `Terminer et lire ${k > 1 ? `les ${k} pages` : 'la page'}` : 'Arrêter';
    const fp = el.querySelector('.fmt-pick'); if (fp) fp.classList.toggle('off', on);
  }
  /** Bande en bas de la caméra : nombre de pages et les 4 dernières photos */
  function strip() {
    let s = view.querySelector('.r-strip');
    if (!S.pgShots.length) { if (s) s.remove(); return; }
    if (!s) { s = document.createElement('div'); s.className = 'r-strip pg-strip'; s.setAttribute('aria-live', 'polite'); view.appendChild(s); }
    s.innerHTML = `<span class="r-sum">${S.pgShots.length}<small>page${S.pgShots.length > 1 ? 's' : ''}</small></span>${S.pgShots.slice(-4).map((p) => `<span class="pg-th"><img src="${p.url}" alt=""></span>`).join('')}`;
  }
  function panel() {
    setStatus(`<div class="pg-panel"><b>${App.icons.icon('layers', 14)} Pages en rafale</b>
      <div class="small muted" style="margin-top:4px">Tiens le téléphone au-dessus du classeur, <b>toute la page</b> dans l’image. ${auto() ? 'Ne bouge plus : la photo se prend toute seule quand la jauge est pleine. Tourne ensuite la page.' : 'Appuie sur <b>Photo</b> : elle part dès que tout est immobile.'} Les pages sont lues à la fin.</div>
      <label class="pg-auto small"><input type="checkbox" id="b-pauto"${auto() ? ' checked' : ''}> Photo automatique (sinon je déclenche moi-même)</label>${qualityLine()}</div>`);
    const cb = $('#b-pauto');
    if (cb) cb.addEventListener('change', () => { App.settings.pagesAuto = cb.checked; App.col.saveSettings().catch(() => {}); panel(); S.pgWant = false; });
  }
  /** v4.17 (Arnaud : « toujours la meilleure qualité photo ») : taille réelle de la 1re photo, comparée au maximum du capteur */
  function qualityLine() {
    const q = S.pgRes; if (!q) return '';
    const mp = (q.w * q.h / 1e6).toFixed(1).replace('.', ','), mx = cam.maxPhoto, full = !mx || q.w * q.h >= mx[0] * mx[1] * 0.95;
    return `<div class="small pg-q ${full && q.src === 'photo' ? 'ok' : 'warn'}">${q.src !== 'photo' ? `Qualité : image de la vidéo (${q.w} × ${q.h}) — ce navigateur ne donne pas la vraie photo : pour le maximum, prends tes pages avec l’appareil photo puis « Choisir des photos ».`
      : full ? `Qualité : ${mp} Mpx (${q.w} × ${q.h}), le maximum de ta caméra ✓` : `Qualité : ${mp} Mpx (${q.w} × ${q.h}) — ta caméra annonce ${mx[0]} × ${mx[1]}`}</div>`;
  }
  let prev = null, still = 0, busy = false, lastG = null, warnUntil = 0;
  /** Vraie photo de la page ; refaite si quelque chose a bougé pendant (jamais une photo floue gardée) */
  async function shoot() {
    busy = true; step(2); hint('📸 Photo… <b>ne bouge pas</b>', 'go');
    const mot = S.pgMot;
    try {
      const r0 = cam.region(0), g0 = r0 && T.grab(cam.video, r0), t0 = performance.now();
      // pendant toute la photo (jusqu'à plusieurs secondes sur Android), l'image est surveillée : le moindre bougé est noté
      let worst = 0;
      const watch = setInterval(() => {
        try { const r = cam.on && cam.video && cam.video.videoWidth && cam.region(0); if (r && g0) { const g = T.grab(cam.video, r); worst = Math.max(worst, T.samePage(g0, g) ? T.madShift(g0, g) : 99); } } catch (e) { /* */ }
      }, 100);
      let b = await cam.still({ max: true }).catch(() => null);
      clearInterval(watch);
      const shotMs = performance.now() - t0;
      if (!b && !window.ImageCapture) b = await cam.capture(0); // (iPhone : pas de vraie photo possible, vidéo en pleine définition)
      if (!S.pgOn || !alive()) return;
      const r1 = cam.on && cam.video && cam.video.videoWidth && cam.region(0), g1 = r1 && T.grab(cam.video, r1);
      const m = mot && mot.moved(t0, performance.now(), T.STILL);
      const shook = (m && m.moved) || worst > 9 || !!(g0 && g1 && (!T.samePage(g0, g1) || T.madShift(g0, g1) > 9));
      if (!b || shook) {
        S.pgFails = (S.pgFails || 0) + 1;
        step(2, 'warn'); hint(!b ? 'La photo n’est pas partie : <b>on recommence</b>' : 'Ça a bougé pendant la photo : <b>ne bouge plus</b>, je la reprends', 'warn');
        vib([20, 60, 20]); warnUntil = performance.now() + 1800; S.pgWant = !auto() ? S.pgWant : false;
        if (S.pgFails >= 4 && !b) { setStatus('<b>La caméra ne donne pas de photo.</b><br><span class="small muted">Utilise plutôt l’appareil photo du téléphone, puis « Choisir des photos ».</span>'); stop(false); }
        return;
      }
      S.pgFails = 0; S.pgWant = false;
      if (!S.pgRes) createImageBitmap(b).then((bm) => { S.pgRes = { w: bm.width, h: bm.height, src: window.ImageCapture ? 'photo' : 'video' }; bm.close(); if (S.pgOn) { panel(); const h = view.querySelector('.r-live'); if (h && h.classList.contains('ok')) h.insertAdjacentHTML('beforeend', ` · ${(S.pgRes.w * S.pgRes.h / 1e6).toFixed(1).replace('.', ',')} Mpx`); } }).catch(() => {});
      const url = URL.createObjectURL(b);
      S.pgShots.push({ blob: b, url, ms: Math.round(shotMs) }); lastG = g1 || g0;
      view.classList.add('r-flash'); setTimeout(() => view.classList.remove('r-flash'), 260);
      App.sfx.click(); vib(25);
      step(4); hint(`✓ Page ${S.pgShots.length} prise — <b>tourne la page</b>`, 'ok');
      warnUntil = performance.now() + 1400; strip(); buttons();
    } catch (err) { console.warn('pages en rafale : photo', err); }
    finally { busy = false; prev = null; still = 0; }
  }
  function tick() {
    if (busy || !S.pgOn || !alive() || !cam.on || !cam.video || !cam.video.videoWidth) return;
    const r = cam.region(0); if (!r) return;
    const g = T.grab(cam.video, r), now = performance.now();
    const d = prev ? T.madShift(g, prev) : 99; prev = g;
    still = d < 3.2 ? still + 1 : 0;
    // la même page que la dernière photo ne repart pas (sauf « Photo » appuyé à la main)
    const fresh = !lastG || !T.samePage(g, lastG);
    let sd = 0; { let m = 0; for (const v of g) m += v; m /= g.length; for (const v of g) sd += (v - m) * (v - m); sd = Math.sqrt(sd / g.length); }
    const want = S.pgWant || (auto() && fresh && sd >= 14);
    if (now < warnUntil) return; // (le dernier message reste lisible)
    if (!want) {
      if (!fresh && S.pgShots.length) { step(3); hint(`Page ${S.pgShots.length} ✓ — <b>tourne la page</b>`); }
      else { step(1); hint(auto() ? 'Cadre <b>toute la page</b> et ne bouge plus' : 'Cadre <b>toute la page</b>, puis appuie sur <b>Photo</b>'); }
      return;
    }
    if (still < 1) { step(1); hint(S.pgWant ? 'Ne bouge plus… la photo part dès que c’est immobile' : 'Cadre <b>toute la page</b> et ne bouge plus'); return; }
    const k = Math.min(STILL_N, still), pct = Math.round(k / STILL_N * 100);
    step(2); hint(`Ne bouge plus… <span class="pg-gauge"><i style="width:${pct}%"></i></span>`, 'go');
    if (still >= STILL_N) shoot();
  }
  async function start() {
    if (S.pgOn) return;
    S.pgMot = T.motion(); S.pgMot.start(); // (sur l'appui : l'iPhone demande l'autorisation)
    try { await cam.start({ light: !!window.ImageCapture }); } // (vidéo légère pour le suivi ; la photo vient du capteur entier)
    catch (e) { setStatus(`<b>Caméra indisponible.</b><br><span class="small muted">${App.util.esc(e.message)}. Utilise « Choisir des photos ».</span>`); return; }
    App.sfx.unlock();
    S.pgOn = true; S.pgShots.forEach((p) => URL.revokeObjectURL(p.url)); S.pgShots = []; S.pgWant = false; S.pgFails = 0;
    prev = null; still = 0; lastG = null; warnUntil = 0;
    view.insertAdjacentHTML('beforeend', '<div class="r-live">Cadre <b>toute la page</b> et ne bouge plus</div>');
    step(1); panel(); buttons();
    document.documentElement.classList.add('pg-shooting'); // (téléphone : onglets, format et liste cachés, la caméra tient dans l'écran)
    setTimeout(() => window.scrollTo({ top: Math.max(0, view.getBoundingClientRect().top + window.scrollY - 60), behavior: 'smooth' }), 350);
    S.pgTimer = setInterval(tick, 120);
  }
  /** Fin : la caméra s'éteint et les pages photographiées passent dans la lecture normale du classeur, l'une après l'autre */
  function stop(read = true) {
    if (S.pgTimer) { clearInterval(S.pgTimer); S.pgTimer = null; }
    if (!S.pgOn) return;
    S.pgOn = false; step(0); cam.stop(); if (S.pgMot) S.pgMot.stop();
    document.documentElement.classList.remove('pg-shooting');
    view.innerHTML = App.views.scan.empty('classeur', dims());
    const shots = S.pgShots; S.pgShots = [];
    shots.forEach((p) => URL.revokeObjectURL(p.url));
    if (read) setStatus(''); buttons();
    if (read && shots.length && alive()) queue(shots.map((p) => p.blob));
  }
  /** Pages à lire l'une après l'autre (photos de la rafale ou plusieurs photos choisies) */
  function queue(blobs) {
    S.flipQueue = blobs.map((blob, k) => ({ blob, plain: true, i: k + 1, of: blobs.length }));
    X.flipNext();
  }
  if (!burst) {
    $('#b-pages').addEventListener('click', start);
    $('#b-pstop').addEventListener('click', () => stop(true));
    $('#b-pshot').addEventListener('click', () => { S.pgWant = true; lastG = null; warnUntil = 0; });
    $('#b-pundo').addEventListener('click', () => {
      const p = S.pgShots.pop(); if (p) URL.revokeObjectURL(p.url);
      lastG = null; strip(); buttons(); App.util.toast('Dernière page retirée : reprends-la');
    });
    buttons();
  }
  return { pagesStop: stop, pagesQueue: queue, pagesButtons: buttons };
};
