/* Wiki Timeline — multijoueur caché (PC) : ↑ ↑ ↓ ↓ ← → ← →
   L’hôte décide de tout ; les invités envoient leurs actions (PeerJS).
   Les événements viennent de la partie solo, lue dans la page. */
(() => {
  'use strict';
  const PREFIX = 'wikitimeline95-', KEY = 'wikitimeline';
  const CODE = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright'];
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  let root, peer, hostConn, host = false, myId = 0, nextId = 1, code = '';
  let S = null, held = null, saved, loading = false, pos = 0;
  const conns = new Map(); // id du joueur -> connexion (côté hôte)
  const $ = (s) => root.querySelector(s);
  const el = (id) => document.getElementById(id);
  let inGame = false, stats = [];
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
    saved = localStorage.getItem(KEY); // pour ne pas abîmer les stats solo
    stats = ['s-streak', 's-best', 's-perfect'].map((id) => el(id).textContent);
    root = document.createElement('dialog');
    root.style.cssText = 'margin:auto;padding:1.5rem;border:1px solid var(--accent);border-radius:1rem;background:var(--bg);color:var(--ink)';
    root.innerHTML = `<div style="display:grid;gap:.8rem;justify-items:center">
  <strong>Jouer à plusieurs</strong>
  <input id="wm-name" class="select" style="background-image:none" placeholder="Pseudo" maxlength="14">
  <button id="wm-create" class="btn" type="button">Créer un salon</button>
  <input id="wm-code" class="select" style="background-image:none" placeholder="Code" maxlength="5">
  <button id="wm-join" class="btn btn--ghost" type="button">Rejoindre</button>
  <p id="wm-msg" aria-live="polite"></p>
  <button id="wm-close" class="btn btn--ghost" type="button">Fermer</button></div>`;
    document.body.append(root);
    $('#wm-create').onclick = () => withPeer(create);
    $('#wm-join').onclick = () => withPeer(join);
    $('#wm-close').onclick = quit;
    root.oncancel = quit;
    root.showModal();
  }
  function quit() {
    if (peer) peer.destroy();
    restore();
    location.reload();
  }
  function restore() {
    if (!host) return;
    if (saved === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, saved);
  }
  addEventListener('pagehide', () => { if (root) { restore(); if (peer) peer.destroy(); } });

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
    if (e.button || S.done || e.target.closest('a')) return;
    held = card.dataset.wm;
    card.setPointerCapture(e.pointerId);
    act({ t: 'grab', id: held });
  });
  capture('pointermove', (e) => {
    if (!held || S.locks[held] !== myId) return;
    const to = S.order.filter((id) => id !== held).filter((id) => {
      const r = node(id).getBoundingClientRect();
      return wide() ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    }).length;
    if (to !== S.order.indexOf(held)) act({ t: 'move', id: held, to });
  });
  const drop = () => { if (held) { held = null; act({ t: 'drop' }); } };
  capture('pointerup', drop);
  capture('pointercancel', drop);
  capture('keydown', (e) => {
    const card = e.target.closest('#board .card');
    const dir = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!card || !dir) return;
    e.preventDefault();
    e.stopPropagation();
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
  const busy = (b) => { $('#wm-create').disabled = $('#wm-join').disabled = b; };

  function create() {
    busy(true);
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
      hostConn.on('open', () => hostConn.send({ t: 'hello', name: pseudo() }));
      hostConn.on('data', (d) => {
        if (d.t === 'welcome') { myId = d.id; enter(); }
        if (d.t === 'no') { msg(d.why); busy(false); }
        if (d.t === 'state') { S = d.S; draw(); }
      });
      hostConn.on('close', () => { msg('L’hôte est parti : clique sur Quitter.'); S.done = true; inGame = false; });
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
    setInterval(draw, 300); // le jeu solo repositionne parfois le plateau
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
    const sorted = S.cards.map((c) => c.when).sort((a, b) => a - b);
    const byId = Object.fromEntries(S.cards.map((c) => [c.id, c]));
    let n = 0;
    S.order.forEach((id, i) => { byId[id].ok = byId[id].when === sorted[i]; n += byId[id].ok; });
    setTimeout(() => {
      if (!S.done) return;
      S.order = [...S.cards].sort((a, b) => a.when - b.when).map((c) => c.id);
      sync();
    }, 1100);
    S.score = n === S.cards.length ? 'Parfait, bravo à tous !' : `${n} carte(s) sur ${S.cards.length} à la bonne place.`;
  }
  // Les années ne partent chez les invités qu’après validation
  function sync() {
    const view = { ...S, cards: S.cards.map((c) => (S.done ? c : { id: c.id, text: c.text, img: c.img })) };
    conns.forEach((c) => c.open && c.send({ t: 'state', S: view }));
    draw();
  }

  // « 44 av. J.-C. », « 1789 » ou « 6 juin 1944 » -> nombre triable
  function when(label) {
    const year = Number(label.match(/(\d+)(?: av\. J\.-C\.)?$/)[1]) * (label.includes('av.') ? -1 : 1);
    const m = label.match(/^(\d+)(?:er)? (\S+) /);
    return m ? year + MOIS.indexOf(m[2]) / 12 + (m[1] - 1) / 372 : year;
  }
  const until = (test) => new Promise((ok) => {
    const t = setInterval(() => { if (test()) { clearInterval(t); ok(); } }, 200);
  });

  // L’hôte lance une partie solo en coulisses et récupère ses cartes
  async function newRound() {
    if (loading) return;
    const btn = el('newGameBtn');
    loading = true;
    await until(() => !btn.disabled);
    btn.click();
    await until(() => !btn.disabled);
    const cards = [...document.querySelectorAll('#board .card')].map((c) => {
      const a = c.querySelector('.title a'), label = c.querySelector('.year').textContent;
      return { id: c.dataset.id, text: c.querySelector('.title').textContent, url: a && a.href,
        img: c.querySelector('.im').style.getPropertyValue('--img'), label, when: when(label) };
    });
    loading = false;
    if (!cards.length) return status('Chargement impossible, réessaie.', 'error');
    el('board').replaceChildren();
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
    const centers = [];
    let y = 0;
    S.order.forEach((id, i) => {
      const card = node(id), c = S.cards.find((x) => x.id === id), owner = S.locks[id];
      card.className = 'card' + (S.done ? (c.ok ? ' correct' : ' wrong') : owner !== undefined ? ' dragging' : '');
      card.style.width = horizontal ? width + 'px' : '';
      card.style.transform = horizontal ? `translateX(${i * (width + 12)}px)` : `translateY(${y}px)`;
      centers.push(y + card.offsetHeight / 2);
      y += card.offsetHeight + 12;
      card.querySelector('.year').textContent = S.done ? c.label : owner !== undefined && owner !== myId ? '✋ ' + name(owner) : '';
      card.querySelector('.year').style.cssText = owner !== undefined ? 'opacity:1;transform:none' : '';
      const title = card.querySelector('.title');
      if (S.done && c.url && !title.querySelector('a')) {
        const a = Object.assign(document.createElement('a'), { href: c.url, target: '_blank', rel: 'noopener', textContent: c.text });
        title.replaceChildren(a);
      }
    });
    board.style.height = (horizontal ? node(S.order[0]).offsetHeight : y - 12) + 'px';
    el('rail').querySelectorAll('.tick').forEach((t, i) => { t.style.top = centers[i] + 'px'; t.classList.toggle('revealed', S.done); });
    const line = el('rail').querySelector('.rail-line');
    if (line) Object.assign(line.style, { top: centers[0] + 'px', height: centers[n - 1] - centers[0] + 'px' });
    ['s-streak', 's-best', 's-perfect'].forEach((id, i) => { el(id).textContent = stats[i]; });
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
