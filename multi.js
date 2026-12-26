/* Wiki Timeline — multijoueur caché (PC) : ↑ ↑ ↓ ↓ ← → ← → B A
   L’hôte décide de tout ; les invités envoient leurs actions (PeerJS).
   Les événements viennent de la partie solo, lue dans la page. */
(() => {
  'use strict';
  const PREFIX = 'wikitimeline95-', KEY = 'wikitimeline';
  const CODE = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a'];
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  let root, peer, hostConn, host = false, myId = 0, nextId = 1, code = '';
  let S = null, held = null, saved, loading = false, pos = 0;
  const conns = new Map(); // id du joueur -> connexion (côté hôte)
  const $ = (s) => root.querySelector(s);
  const msg = (t) => { $('#wm-msg').textContent = t; };
  const pseudo = () => $('#wm-name').value.trim().slice(0, 14) || 'Anonyme';

  addEventListener('keydown', (e) => {
    if (root || !matchMedia('(pointer: fine)').matches) return;
    const k = e.key.toLowerCase();
    pos = k === CODE[pos] ? pos + 1 : k === CODE[0] ? (pos === 2 ? 2 : 1) : 0;
    if (pos === CODE.length) { pos = 0; open(); }
  }, true);

  /* ---------- Interface ---------- */
  function open() {
    saved = localStorage.getItem(KEY); // pour ne pas abîmer les stats solo
    root = document.createElement('div');
    root.id = 'wm';
    root.innerHTML = `<style>
#wm{position:fixed;inset:0;z-index:1000;overflow:auto;background:var(--bg);color:var(--ink);font-family:var(--sans)}
#wm .box{max-width:46rem;margin:auto;padding:1rem;display:flex;flex-direction:column;gap:.8rem}
#wm [hidden]{display:none}
#wm .row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
#wm h2{flex:1;font-family:var(--serif)}
#wm input,#wm button,#wm select{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--accent);border-radius:2rem;padding:.5rem 1rem}
#wm button{cursor:pointer}#wm button:disabled{opacity:.4}
#wm button[aria-pressed=true]{background:var(--accent);color:var(--accent-ink)}
#wm ol{list-style:none;display:flex;flex-direction:column;gap:.6rem;padding:0}
#wm li{display:flex;gap:.8rem;align-items:center;padding:.8rem 1rem;background:var(--tile);border:2px solid transparent;border-radius:.8rem;cursor:grab;user-select:none;touch-action:none}
#wm li > :first-child{flex:1}#wm li small{font-weight:700}
#wm li.lock{border-color:var(--accent)}
#wm li.ok{border-color:#1f8a4c}#wm li.ko{border-color:#c23b3b}
#wm li a{color:inherit}
</style>
<div class="box">
  <div class="row"><h2>Wiki Timeline à plusieurs</h2><button id="wm-quit">Quitter</button></div>
  <div class="row" id="wm-menu"><input id="wm-name" placeholder="Pseudo" maxlength="14"><button id="wm-create">Créer un salon</button>
    <input id="wm-code" placeholder="Code" maxlength="5" size="6"><button id="wm-join">Rejoindre</button></div>
  <p id="wm-msg" aria-live="polite"></p>
  <div id="wm-game" hidden>
    <p id="wm-players"></p>
    <ol id="wm-list"></ol>
    <div class="row"><button id="wm-vote" aria-pressed="false">Voter pour valider</button><select id="wm-mode" aria-label="Thème" hidden></select><button id="wm-next" hidden>Nouvelle partie</button></div>
  </div>
</div>`;
    document.body.append(root);
    $('#wm-mode').innerHTML = document.getElementById('modeSelect').innerHTML;
    $('#wm-mode').value = document.getElementById('modeSelect').value;
    $('#wm-quit').onclick = quit;
    $('#wm-create').onclick = () => withPeer(create);
    $('#wm-join').onclick = () => withPeer(join);
    $('#wm-vote').onclick = () => act({ t: 'vote' });
    $('#wm-next').onclick = newRound;
    const list = $('#wm-list');
    list.addEventListener('pointerdown', (e) => {
      const li = e.target.closest('li');
      if (!li || !S || S.done || e.target.closest('a')) return;
      held = li.dataset.id;
      list.setPointerCapture(e.pointerId);
      act({ t: 'grab', id: held });
    });
    list.addEventListener('pointermove', (e) => {
      if (!held || !S || S.locks[held] !== myId) return; // pas encore à moi, ou pris par un autre
      const to = S.order.filter((id) => id !== held).filter((id) => {
        const r = list.querySelector(`[data-id="${id}"]`).getBoundingClientRect();
        return e.clientY > r.top + r.height / 2;
      }).length;
      if (to !== S.order.indexOf(held)) act({ t: 'move', id: held, to });
    });
    const drop = () => { if (held) { held = null; act({ t: 'drop' }); } };
    list.addEventListener('pointerup', drop);
    list.addEventListener('pointercancel', drop);
    $('#wm-name').focus();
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
      hostConn.on('close', () => { msg('L’hôte est parti.'); $('#wm-game').hidden = true; });
    });
    peer.on('error', (e) => { msg(e.type === 'peer-unavailable' ? 'Aucun salon avec ce code.' : 'Erreur réseau : ' + e.type); busy(false); });
  }

  function enter() {
    $('#wm-menu').hidden = true;
    $('#wm-game').hidden = false;
    $('#wm-mode').hidden = $('#wm-next').hidden = !host;
    msg(`Salon ${code} : donne ce code aux autres.`);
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
    S.score = n === S.cards.length ? 'Parfait, bravo à tous !' : `${n} carte(s) sur ${S.cards.length} à la bonne place.`;
  }
  // Les années ne partent chez les invités qu’après validation
  function sync() {
    const view = { ...S, cards: S.cards.map((c) => (S.done ? c : { id: c.id, text: c.text })) };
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
    loading = true;
    $('#wm-next').disabled = true;
    msg('Chargement des événements…');
    const btn = document.getElementById('newGameBtn'), mode = document.getElementById('modeSelect');
    await until(() => !btn.disabled);
    mode.value = $('#wm-mode').value;
    btn.click();
    await until(() => !btn.disabled);
    const cards = [...document.querySelectorAll('#board .card')].map((el) => {
      const a = el.querySelector('.title a'), label = el.querySelector('.year').textContent;
      return { id: el.dataset.id, text: el.querySelector('.title').textContent, url: a && a.href, label, when: when(label) };
    });
    loading = false;
    $('#wm-next').disabled = false;
    if (!cards.length) return msg('Chargement impossible, réessaie.');
    Object.assign(S, { cards, order: cards.map((c) => c.id), locks: {}, votes: [], done: false, score: '' });
    msg(`Salon ${code} : donne ce code aux autres.`);
    sync();
  }

  /* ---------- Affichage ---------- */
  function draw() {
    const list = $('#wm-list'), name = (id) => (S.players.find((p) => p.id === id) || {}).name;
    $('#wm-players').textContent = S.players.map((p) => p.name + (p.id === myId ? ' (toi)' : '') + (S.votes.includes(p.id) ? ' ✓' : '')).join(' · ');
    const ids = S.cards.map((c) => c.id).join();
    if (list.dataset.ids !== ids) { list.dataset.ids = ids; list.replaceChildren(); }
    S.cards.forEach((c) => {
      let li = list.querySelector(`[data-id="${c.id}"]`);
      if (!li) { li = document.createElement('li'); li.dataset.id = c.id; list.append(li); }
      const text = document.createElement(S.done && c.url ? 'a' : 'span');
      text.textContent = c.text;
      if (text.tagName === 'A') Object.assign(text, { href: c.url, target: '_blank', rel: 'noopener' });
      const tag = document.createElement('small');
      const owner = S.locks[c.id];
      tag.textContent = S.done ? c.label : owner !== undefined ? '✋ ' + name(owner) : '';
      li.replaceChildren(text, tag);
      li.style.order = S.order.indexOf(c.id);
      li.className = S.done ? (c.ok ? 'ok' : 'ko') : owner !== undefined ? 'lock' : '';
    });
    const vote = $('#wm-vote');
    vote.disabled = S.done || !S.cards.length;
    vote.setAttribute('aria-pressed', S.votes.includes(myId));
    vote.textContent = S.done ? S.score : `Voter pour valider (${S.votes.length}/${S.players.length})`;
  }
})();
