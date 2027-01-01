/* Wiki Timeline — multijoueur caché (PC) : ↑ ↑ ↓ ↓ ← → ← →
   L’hôte décide de tout ; les invités envoient leurs actions (PeerJS).
   Les événements viennent de script.js (window.wikiTimeline). */
(() => {
  'use strict';
  const PREFIX = 'wikitimeline95-';
  const CODE = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright'];
  let root, peer, hostConn, host = false, myId = 0, nextId = 1, code = '';
  let S = null, held = null, loading = false, pos = 0, inGame = false, round = 0;
  let pass = '', lastMove = 0;
  const COOLDOWN = 150; // ms entre deux déplacements
  const conns = new Map(); // id du joueur -> connexion (côté hôte)
  const $ = (s) => root.querySelector(s);
  const el = (id) => document.getElementById(id);
  const status = (t, state = 'ready') => { const e = el('status'); e.textContent = e.title = t; e.dataset.state = state; };
  const msg = (t) => (inGame ? status(t) : ($('#wm-msg').textContent = t));
  const pseudo = () => $('#wm-name').value.trim().slice(0, 14) || 'Anonyme';

  addEventListener('keydown', (e) => {
    if (root || !matchMedia('(pointer: fine)').matches) return;
    const k = e.key.toLowerCase();
    pos = k === CODE[pos] ? pos + 1 : k === CODE[0] ? (pos === 2 ? 2 : 1) : 0;
    if (pos === CODE.length) { pos = 0; open(); }
  }, true);

  /* ---------- Fenêtre du salon (seul écran en plus) ---------- */
  function open() {
    root = document.createElement('dialog');
    root.style.cssText = 'margin:auto;padding:1.5rem;border:1px solid var(--accent);border-radius:1rem;background:var(--bg);color:var(--ink)';
    root.innerHTML = `<style>#wm-box, #wm-box div { display:grid; gap:.8rem; justify-items:center }
  #wm-box [hidden] { display:none } #wm-box input { background-image:none }</style>
<div id="wm-box">
  <strong id="wm-title">Jouer à plusieurs</strong>
  <div id="wm-home">
    <button id="wm-create" class="btn" type="button">Créer un salon</button>
    <button id="wm-join" class="btn btn--ghost" type="button">Rejoindre un salon</button>
  </div>
  <div id="wm-form" hidden>
    <input id="wm-name" class="select" placeholder="Pseudo" maxlength="14" autocomplete="off">
    <div id="wm-codebox"><input id="wm-code" class="select" placeholder="Code du salon" maxlength="5" autocomplete="off"></div>
    <input id="wm-pass" class="select" type="password" maxlength="20" autocomplete="off">
    <button id="wm-go" class="btn" type="button"></button>
    <button id="wm-back" class="btn btn--ghost" type="button">Retour</button>
  </div>
  <p id="wm-msg" aria-live="polite"></p>
  <button id="wm-close" class="btn btn--ghost" type="button">Fermer</button>
</div>`;
    document.body.append(root);
    let joining = false;
    const show = (form) => {
      $('#wm-home').hidden = form;
      $('#wm-form').hidden = !form;
      $('#wm-codebox').hidden = !joining;
      $('#wm-title').textContent = !form ? 'Jouer à plusieurs' : joining ? 'Rejoindre un salon' : 'Créer un salon';
      $('#wm-pass').placeholder = joining ? 'Mot de passe (si demandé)' : 'Mot de passe (facultatif)';
      $('#wm-go').textContent = joining ? 'Rejoindre' : 'Créer';
      $('#wm-msg').textContent = '';
      if (form) $('#wm-name').focus();
    };
    $('#wm-create').onclick = () => { joining = false; show(true); };
    $('#wm-join').onclick = () => { joining = true; show(true); };
    $('#wm-back').onclick = () => show(false);
    $('#wm-go').onclick = () => withPeer(joining ? join : create);
    $('#wm-form').onkeydown = (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !$('#wm-go').disabled) $('#wm-go').click();
    };
    $('#wm-close').onclick = quit;
    root.oncancel = quit;
    root.showModal();
  }
  function quit() {
    if (peer) peer.destroy();
    location.reload();
  }
  addEventListener('pagehide', () => { if (peer) peer.destroy(); });

  /* ---------- Commandes : celles de la page, détournées ---------- */
  const capture = (type, fn) => document.addEventListener(type, (e) => { if (inGame && S) fn(e); }, true);
  capture('click', (e) => {
    const b = e.target.closest('#validateBtn, #newGameBtn');
    if (!b || !e.isTrusted) return;
    e.stopPropagation();
    if (b.id === 'validateBtn') act({ t: 'vote' });
    else if (host) newRound();
  });
  capture('change', (e) => {
    if (e.target.id !== 'modeSelect' || !e.isTrusted) return;
    e.stopPropagation();
    newRound();
  });
  // Place visée par le pointeur, en colonne ou en ligne selon le style
  const wide = () => document.documentElement.dataset.style === 'alt' && matchMedia('(min-width: 761px)').matches;
  const node = (id) => el('board').querySelector(`[data-wm="${id}"]`);
  capture('pointerdown', (e) => {
    const card = e.target.closest('#board .card');
    if (!card) return;
    e.stopPropagation();
    if (e.button || S.done || e.target.closest('a') || !card.dataset.wm) return;
    held = card.dataset.wm;
    card.setPointerCapture(e.pointerId);
    act({ t: 'grab', id: held });
  });
  // Déplace la carte tenue vers la place visée par le pointeur
  function moveHeld(e) {
    if (!held || S.locks[held] !== myId) return;
    const to = S.order.filter((id) => id !== held).filter((id) => {
      const r = node(id).getBoundingClientRect();
      return wide() ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    }).length;
    if (to === S.order.indexOf(held)) return;
    lastMove = Date.now();
    act({ t: 'move', id: held, to });
  }
  capture('pointermove', (e) => { if (Date.now() - lastMove >= COOLDOWN) moveHeld(e); });
  const drop = () => { if (held) { held = null; act({ t: 'drop' }); } };
  // Au lâcher, on applique la dernière position, même pendant le délai
  capture('pointerup', (e) => { moveHeld(e); drop(); });
  capture('pointercancel', drop);
  capture('keydown', (e) => {
    const card = e.target.closest('#board .card');
    const dir = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!card || !dir) return;
    e.preventDefault();
    e.stopPropagation();
    if (Date.now() - lastMove < COOLDOWN) return;
    lastMove = Date.now();
    const id = card.dataset.wm, to = S.order.indexOf(id) + dir;
    if (to < 0 || to >= S.order.length) return;
    act({ t: 'grab', id });
    act({ t: 'move', id, to });
    act({ t: 'drop' });
  });

  /* ---------- Réseau ---------- */
  function withPeer(fn) {
    if (window.Peer) return fn();
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js';
    s.onload = fn;
    s.onerror = () => msg('Impossible de charger PeerJS.');
    document.head.append(s);
  }
  const busy = (b) => { $('#wm-go').disabled = $('#wm-back').disabled = b; };

  function create() {
    busy(true);
    pass = $('#wm-pass').value;
    code = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join('');
    msg('Création du salon…');
    peer = new Peer(PREFIX + code);
    peer.on('open', () => {
      host = true;
      S = { players: [{ id: 0, name: pseudo() }], cards: [], order: [], locks: {}, votes: [], done: false, score: '' };
      enter();
      newRound();
    });
    peer.on('connection', (c) => {
      let id;
      c.on('data', (d) => {
        if (id === undefined && d.t === 'hello') {
          const name = String(d.name).slice(0, 14);
          if (pass && d.pass !== pass) return c.send({ t: 'no', why: 'Mot de passe incorrect.' });
          if (S.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return c.send({ t: 'no', why: 'Pseudo déjà pris.' });
          if (S.players.length >= 8) return c.send({ t: 'no', why: 'Salon plein.' });
          id = nextId++;
          conns.set(id, c);
          S.players.push({ id, name });
          S.votes = [];
          c.send({ t: 'welcome', id });
          sync();
        } else if (id !== undefined) apply(id, d);
      });
      c.on('close', () => {
        if (id === undefined) return;
        conns.delete(id);
        S.players = S.players.filter((p) => p.id !== id);
        release(id);
        S.votes = S.votes.filter((v) => v !== id);
        check();
        sync();
      });
    });
    peer.on('error', (e) => { msg('Erreur réseau : ' + e.type); busy(false); });
  }

  function join() {
    code = $('#wm-code').value.trim().toUpperCase();
    if (code.length !== 5) return msg('Le code fait 5 lettres.');
    busy(true);
    msg('Connexion…');
    if (peer) peer.destroy();
    peer = new Peer();
    peer.on('open', () => {
      hostConn = peer.connect(PREFIX + code);
      hostConn.on('open', () => hostConn.send({ t: 'hello', name: pseudo(), pass: $('#wm-pass').value }));
      hostConn.on('data', (d) => {
        if (d.t === 'welcome') { myId = d.id; enter(); }
        if (d.t === 'no') { msg(d.why); busy(false); }
        if (d.t === 'state') { S = d.S; draw(); }
      });
      hostConn.on('close', () => {
        if (!inGame) return;
        msg('L’hôte est parti : clique sur Quitter.');
        if (S) S.done = true;
        inGame = false;
      });
    });
    peer.on('error', (e) => { msg(e.type === 'peer-unavailable' ? 'Aucun salon avec ce code.' : 'Erreur réseau : ' + e.type); busy(false); });
  }

  function enter() {
    inGame = true;
    root.close();
    const b = document.createElement('button');
    b.className = 'btn btn--ghost';
    b.textContent = 'Quitter';
    b.onclick = quit;
    document.querySelector('.actions__btns').append(b);
    // Le jeu solo lâche le plateau : plus besoin de redessiner en boucle
    window.wikiTimeline.detach().then(draw);
    addEventListener('resize', draw);
    document.fonts.ready.then(draw);
    // Après les recalculs de script.js (300 et 1000 ms)
    el('styleToggle').addEventListener('click', () => { setTimeout(draw, 350); setTimeout(draw, 1050); });
  }

  /* ---------- Règles (côté hôte) ---------- */
  function act(a) {
    if (host) apply(0, a);
    else if (hostConn && hostConn.open) hostConn.send(a);
  }
  function release(pid) {
    for (const k in S.locks) if (S.locks[k] === pid) delete S.locks[k];
  }
  function apply(pid, a) {
    if (S.done || loading) return;
    if (a.t === 'grab' && S.order.includes(a.id) && !(a.id in S.locks)) {
      release(pid); // une seule carte par personne
      S.locks[a.id] = pid;
    }
    if (a.t === 'move' && S.locks[a.id] === pid && Number.isInteger(a.to)) {
      S.order.splice(S.order.indexOf(a.id), 1);
      S.order.splice(a.to, 0, a.id);
      S.votes = []; // l’ordre a changé : on revote
    }
    if (a.t === 'drop') release(pid);
    if (a.t === 'vote') S.votes = S.votes.includes(pid) ? S.votes.filter((v) => v !== pid) : [...S.votes, pid];
    check();
    sync();
  }
  // Tout le monde a voté et personne ne tient de carte : on valide
  function check() {
    if (S.done || !S.cards.length || Object.keys(S.locks).length || S.votes.length < S.players.length) return;
    S.done = true;
    const byId = Object.fromEntries(S.cards.map((c) => [c.id, c]));
    // Même règle qu'en solo : les cartes bien ordonnées entre elles sont justes
    const good = window.wikiTimeline.longestOrderedSet(S.order.map((id) => byId[id]));
    S.cards.forEach((c) => { c.ok = good.has(c.id); });
    const n = good.size;
    const played = round;
    setTimeout(() => {
      if (!S.done || played !== round) return;
      S.order = [...S.cards].sort((a, b) => a.when - b.when).map((c) => c.id);
      sync();
    }, 1100);
    S.score = n === S.cards.length ? 'Parfait, bravo à tous !' : `${n} carte(s) sur ${S.cards.length} dans le bon ordre entre elles.`;
  }
  // Les années ne partent chez les invités qu’après validation
  function sync() {
    const view = { ...S, cards: S.cards.map((c) => (S.done ? c : { id: c.id, text: c.text, img: c.img })) };
    conns.forEach((c) => c.open && c.send({ t: 'state', S: view }));
    draw();
  }

  // L’hôte demande des cartes à script.js, sans rien afficher en solo
  async function newRound() {
    if (loading) return;
    loading = true;
    el('newGameBtn').disabled = el('modeSelect').disabled = true;
    status('Chargement…', 'loading');
    let items = null;
    try { items = await window.wikiTimeline.nextRound(); }
    catch (e) { console.error(e); }
    loading = false;
    if (!items) {
      el('newGameBtn').disabled = el('modeSelect').disabled = false;
      return status('Chargement impossible, réessaie.', 'error');
    }
    round++;
    const cards = items.map((c) => ({
      id: `r${round}-${c.id}`, // id unique : les invités redessinent bien
      text: c.text,
      url: c.url,
      label: c.label,
      when: c.when ?? c.year,
      img: c.img ? `url("${c.img.replace(/"/g, '%22')}")` : ''
    }));
    Object.assign(S, { cards, order: cards.map((c) => c.id), locks: {}, votes: [], done: false, score: '' });
    sync();
  }

  /* ---------- Affichage : le plateau normal ---------- */
  function draw() {
    if (!inGame || loading || !S || !S.cards.length) return;
    const board = el('board'), name = (id) => (S.players.find((p) => p.id === id) || {}).name;
    if (S.cards.some((c) => !node(c.id)) || board.children.length !== S.cards.length) board.replaceChildren(...S.cards.map(makeCard));
    board.classList.toggle('solved', S.done);
    const horizontal = wide(), n = S.order.length, width = (board.clientWidth - 12 * (n - 1)) / n;
    // 1) D’abord le contenu de toutes les cartes : il change leur hauteur
    S.order.forEach((id) => {
      const card = node(id), c = S.cards.find((x) => x.id === id), owner = S.locks[id];
      card.className = 'card' + (S.done ? (c.ok ? ' correct' : ' wrong') : owner !== undefined ? ' dragging' : '');
      card.style.width = horizontal ? width + 'px' : '';
      card.querySelector('.year').textContent = S.done ? c.label : owner !== undefined && owner !== myId ? '✋ ' + name(owner) : '';
      card.querySelector('.year').style.cssText = owner !== undefined ? 'opacity:1;transform:none' : '';
      const title = card.querySelector('.title');
      if (S.done && String(c.url).startsWith('https://fr.wikipedia.org/') && !title.querySelector('a')) {
        const a = Object.assign(document.createElement('a'), { href: c.url, target: '_blank', rel: 'noopener', textContent: c.text });
        title.replaceChildren(a);
      }
    });
    // 2) Ensuite on mesure et on place
    const centers = [];
    let y = 0;
    S.order.forEach((id, i) => {
      const card = node(id);
      card.style.transform = horizontal ? `translateX(${i * (width + 12)}px)` : `translateY(${y}px)`;
      centers.push(y + card.offsetHeight / 2);
      y += card.offsetHeight + 12;
    });
    board.style.height = (horizontal ? node(S.order[0]).offsetHeight : y - 12) + 'px';
    el('rail').querySelectorAll('.tick').forEach((t, i) => { t.style.top = centers[i] + 'px'; t.classList.toggle('revealed', S.done); });
    const line = el('rail').querySelector('.rail-line');
    if (line) Object.assign(line.style, { top: centers[0] + 'px', height: centers[n - 1] - centers[0] + 'px' });
    const vote = el('validateBtn');
    vote.disabled = S.done;
    vote.textContent = `Voter (${S.votes.length}/${S.players.length})`;
    el('newGameBtn').disabled = el('modeSelect').disabled = !host;
    const who = S.players.map((p) => p.name + (S.votes.includes(p.id) ? ' ✓' : '')).join(' · ');
    status(S.done ? S.score : `Salon ${code} : ${who}`, S.done ? (S.cards.every((c) => c.ok) ? 'win' : 'lose') : 'ready');
  }
  // Même structure que les cartes de script.js
  function makeCard(c) {
    const card = document.createElement('div');
    card.dataset.wm = c.id;
    card.className = 'card';
    card.tabIndex = 0;
    card.innerHTML = '<div class="im" hidden></div><div class="grip" aria-hidden="true"></div><div class="content"><div class="title"></div></div><div class="year"></div>';
    card.querySelector('.title').textContent = c.text;
    if (c.img) card.querySelector('.im').style.setProperty('--img', c.img);
    else card.querySelector('.im').classList.add('noimg');
    return card;
  }
})();
