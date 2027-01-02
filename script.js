/* ================================================================
   WIKI TIMELINE : guide de lecture du fichier
   ================================================================

   LE JEU
   ------
   On affiche 5 événements historiques tirés de Wikipédia (rubrique
   « Éphémérides »). Le joueur les glisse dans l'ordre chronologique
   (le plus ancien en haut), puis clique sur « Valider ». Les années
   sont cachées jusqu'à la validation.

   COMMENT LE FICHIER EST ORGANISÉ (dans l'ordre, de haut en bas)
   --------------------------------------------------------------
   1. CONFIGURATION   Tous les réglages modifiables au même endroit
                      (nombre de cartes, difficulté, délais, filtres d'images...).
   2. ÉTAT            Les variables qui décrivent « où en est le jeu »
                      (ordre des cartes, partie finie ?, drag en cours ?).
   3. DOM             Raccourcis vers les éléments de index.html.
   4. STOCKAGE        Sauvegarde locale : clé « wikitimeline » dans localStorage
                      (statistiques, thème, style, mode, partie en cours).
   5. THÈME           Bouton clair / sombre.
   5b. STYLE          Bouton qui bascule entre style.css (principal) et
                      alt-style.css (alternatif).
   6. UTILITAIRES     Petites fonctions réutilisables (mélanger, nettoyer
                      un texte, filtrer les événements, lien vers la date
                      dans la page Wikipédia...).
   7. DONNÉES         Appels à l'API de Wikipédia + choix de l'image + filtre
                      de popularité + construction d'une partie (buildGame)
                      + RÉSERVE de parties préparées à l'avance (refill).
   8. MISE EN PAGE    Positionnement des cartes (layout) et du rail
                      (la ligne verticale avec les points) + affichage (render).
   9. DRAG & DROP     Souris, doigt et clavier pour déplacer les cartes.
   10. VALIDATION     Vérification de l'ordre et affichage du résultat.
   11. NOUVELLE PARTIE  Enchaîne tout : charge, mélange, affiche.
   12. DÉMARRAGE      Branche les boutons et lance la première partie.

   LE FLUX D'UNE PARTIE
   --------------------
   newGame()  →  prend une partie dans la réserve (sinon buildGame())  →
   render()  →  le joueur déplace les cartes (drag & drop)  →  checkOrder()
   →  newGame() ...   En parallèle, refill() remplit la réserve.

   IDÉES CLÉS À CONNAÎTRE
   ----------------------
   • Les cartes sont en position:absolute. C'est le JavaScript qui
     calcule leur position (layout) : c'est ce qui permet de
     les animer et de les échanger pendant un glissement. Comme les
     cartes n'ont pas toutes la même hauteur, on mesure chaque carte
     (offsetHeight) avant de la placer.
   • Style alternatif sur ordinateur : les cartes sont côte à côte, toutes de
     même taille. layout() et le drag & drop travaillent alors sur l'axe
     horizontal (translateX) au lieu de l'axe vertical (translateY).
     Sur téléphone, le style alternatif reste vertical.
   • La variable `order` est la source de vérité : c'est le tableau des
     cartes dans l'ordre affiché. Déplacer une carte = modifier `order`
     puis appeler layout() pour que l'écran suive.
   • VITESSE : plusieurs dates sont essayées en parallèle (CONFIG.PARALLEL), et la
     réserve + les vues de pages sont sauvegardées dans localStorage (rechargement rapide).
   • RÉSERVE : on garde toujours CONFIG.RESERVE parties prêtes à jouer par
     difficulté (objet `reserve`). refill() les prépare une par une en
     arrière-plan, dès le démarrage et après chaque partie lancée. Ainsi
     « Nouvelle partie » est instantané, même si on enchaîne vite.
   • Rien n'est jamais bloquant : en cas d'échec réseau, on réessaie ou
     on assouplit les filtres plutôt que de planter.
   • Abandonner une partie (« Nouvelle partie » sans valider) casse la série.
   • Les liens Wikipédia utilisent un « fragment de texte » (#:~:text=)
     pour ouvrir la page directement à la date de l'événement.
   • Chaque carte contient un bloc image (.im, caché par défaut). Seul
     alt-style.css l'affiche. L'image est choisie par bestImage() : on écarte
     les drapeaux, cartes, logos et blasons, et on préfère la page qui parle
     vraiment de l'événement. Cartes et SVG seulement en dernier recours ; s'il manque une image, fillMissingImages() la cherche ; sinon fond par défaut (.noimg).
   • Réglages : clé « wikitimeline » = { stats, mode, theme, style, current }.
     Caches à part : « wt:views » et « wt:reserve2 ».
     Le script du <head> d'index.html migre les anciennes clés
     (wt:stats, wt:mode, theme, style) au premier chargement.

   POUR MODIFIER LE JEU
   --------------------
   • Nombre de cartes, difficulté, délais, taille de la réserve → CONFIG (juste en dessous)
   • Mots qui excluent un événement         → RECURRING_KEYWORDS
   • Mots qui rendent un événement flou     → VAGUE_NOUNS
   • Images à éviter / pages à déprioriser  → BAD_IMAGE, WEAK_IMAGE, PLACE_DESC, EVENT_DESC
   • Apparence                              → style.css / alt-style.css
   ================================================================ */

(() => {
  'use strict'; // Mode strict : le navigateur signale plus d'erreurs de code

  // Tout le code est dans une fonction qui s'appelle elle-même ( () => {...} )()
  // pour que les variables ci-dessous ne polluent pas la page.

  // ============================================================
  // 1. CONFIGURATION : tous les réglages au même endroit
  // ============================================================
  const CONFIG = {
    GAP: 12,                    // Espace entre les cartes (px)
    CARDS: 5,                   // Cartes par partie
    RESERVE: 3,                 // Parties gardées prêtes à l'avance (par mode)
    PARALLEL: 3,                // Dates essayées en même temps (la première qui réussit gagne)
    RESERVE_TTL: 7 * 24 * 3600 * 1000, // ms : durée de vie de la réserve sauvegardée (7 jours)
    VIEWS_TTL: 24 * 3600 * 1000,       // ms : durée de vie du cache des vues de pages (24 h)
    ATTEMPTS: { random: 6 },     // Dates essayées avant d’assouplir
    SAMPLE: 60,                 // Événements analysés pour la popularité
    BATCH: 50,                  // Max de titres par requête pageviews
    PAGES_PER_EVENT: 2,         // Pages liées prises en compte pour la popularité d'un événement
    FETCH_TIMEOUT: 12000,       // ms : au-delà, on abandonne la requête
    MIN_YEAR_GAP: 2,            // Écart minimum entre deux années (assoupli en dernier recours)
    MIN_WORDS: 6,               // Un événement plus court est jugé trop flou
    THRESHOLDS: { random: 10000 }, // Vues sur 30 jours
    REORDER_DELAY: 1100,        // ms avant de remettre les cartes dans le bon ordre
    EDGE_SCROLL: 70,            // Zone de défilement auto en bord d’écran (px)
    IMAGE_WIDTH: 500            // Largeur demandée pour les images (px) : plus net que 320
  };

  // Transition appliquée aux cartes par le script (position + effets visuels).
  // Elle doit lister TOUTES les propriétés animées, car une transition écrite
  // en inline remplace entièrement celle du CSS.
  const CARD_TRANSITION = 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), '
    + 'box-shadow .2s, border-color .2s, background .2s, opacity .2s, scale .2s';

  // Les modes de jeu (doivent correspondre aux <option> du HTML)
  const MODES = ['random', 'surprise', 'ww2', 'ww1', 'france', 'revolution', 'napoleon', 'coldwar',
                 'hundred', 'crusades', 'thirty', 'usindep', 'uscivil', 'spain', 'vietnam'];

  // Thèmes : morceau de requête Wikidata qui sélectionne les événements (?e).
  // « part » = tout ce qui fait partie (P361) du sujet, directement ou non.
  // Pour ajouter un thème : une ligne ici, son nom dans MODES et une <option> dans index.html.
  const part = (id) => `?e wdt:P361+ wd:${id} .`;
  const THEMES = {
    ww2: part('Q362'),
    ww1: part('Q361'),
    revolution: part('Q6534'),
    napoleon: part('Q78994'),
    coldwar: part('Q8683'),
    hundred: part('Q12551'),
    crusades: part('Q12546'),
    thirty: part('Q2487'),
    usindep: part('Q40949'),
    uscivil: part('Q8676'),
    spain: part('Q10859'),
    vietnam: part('Q8740'),
    // Batailles, sièges, traités, révolutions et révoltes situés en France
    france: 'VALUES ?type { wd:Q178561 wd:Q188055 wd:Q131569 wd:Q10931 wd:Q124734 } ?e wdt:P31 ?type ; wdt:P17 wd:Q142 .'
  };

  // Nombre de jours par mois (février = 29 pour inclure le 29 février)
  const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  // Noms des mois (pour chercher la date « 28 septembre 2023 » dans la page)
  const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
                     'août', 'septembre', 'octobre', 'novembre', 'décembre'];


  // Événements « récurrents » à exclure : trop ambigus
  // (ex. « Élection présidentielle » existe pour plein d'années)
  const RECURRING_KEYWORDS = [
    'élection', 'référendum', 'referendum', 'jeux olympiques', 'jeux paralympiques',
    'championnat', 'coupe du monde', 'grand prix', 'festival de cannes', 'oscars',
    'grammy', 'eurovision', 'sommet'
  ];

  // Noms génériques qui ne veulent rien dire seuls (« la guerre », « le traité »...)
  const VAGUE_NOUNS = 'guerre|bataille|conflit|révolution|traité|crise|rébellion|insurrection|offensive|campagne|invasion|coup d[\'’]état|attaque|accord|pacte';

  // Images à ne JAMAIS utiliser : drapeaux, blasons, logos, icônes.
  // (on teste l'adresse de l'image, ex. « …/Flag_of_France.svg/320px-… »)
  const BAD_IMAGE = /(?:^|[^a-z0-9])(?:flags?|drapeaux?|blasons?|coat[_ -]of[_ -]arms|armoiries|logos?|seals?|sceaux?|emblems?|emblème|symbols?|icons?|pictograms?)(?![a-z])/i;

  // Images « moyennes » (cartes, SVG) : acceptées seulement s'il n'y a rien de mieux.
  const WEAK_IMAGE = /(?:^|[^a-z0-9])(?:cartes?|maps?|locator|location)(?![a-z])|\.svg/i;

  // Pages dont la description commence par un de ces mots = un lieu (pays, ville...) :
  // leur image est rarement parlante, on les classe après les autres.
  const PLACE_DESC = /^(pays|ville|commune|état|région|département|province|capitale|île|continent|fleuve|océan|mer|territoire|royaume|empire)\b/i;

  // Descriptions qui parlent d'un événement : bon signe pour l'image.
  const EVENT_DESC = /bataille|guerre|accident|attentat|catastrophe|traité|naufrage|éruption|séisme|tremblement|explosion|mission|vol |lancement|incendie|manifestation/i;

  // Si l'utilisateur a demandé moins d'animations dans son système,
  // on évite le défilement animé.
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ============================================================
  // 2. ÉTAT : ce qui change pendant que le jeu tourne
  // ============================================================
  let order = [];            // [{ id, text, year, url, img }] dans l’ordre affiché (SOURCE DE VÉRITÉ)
  let solved = false;        // true une fois « Valider » cliqué (la partie est finie)
  let loading = false;       // true pendant le chargement d'une partie
  let cardEls = {};          // id -> élément HTML de la carte
  let railTicks = [];        // les points du rail (un par carte)
  let railLine = null;       // la ligne verticale du rail
  let dragState = null;      // infos sur la carte en cours de glissement (null = aucun drag)
  let rafId = null;          // identifiant de la boucle d'animation du drag
  let reorderTimer = null;   // minuteur du réordonnancement final
  let settleTimers = [];     // minuteurs de l'animation « la carte se pose »
  const reserve = Object.fromEntries(MODES.map((m) => [m, []])); // parties prêtes à jouer, par mode
  let resume = null;         // partie non validée à reprendre au démarrage
  let filling = false;       // true tant que refill() tourne
  let inFlight = null;       // { mode, promise } : partie en cours de préparation
  const played = new Set();  // Événements déjà vus (ou réservés) pendant la session (évite les doublons)

  // ============================================================
  // 3. DOM : raccourcis vers les éléments de la page
  // ============================================================
  const $ = (id) => document.getElementById(id);   // petit raccourci : $('board')
  const root = document.documentElement;           // la balise <html>
  const themeToggle = $('themeToggle');            // bouton thème clair/sombre
  const styleToggle = $('styleToggle');            // bouton style principal/alternatif
  const mainCss = $('mainCss');                    // <link> de style.css
  const altCss = $('altCss');                      // <link> de alt-style.css
  const statusEl = $('status');                    // texte d'état dans la barre du bas
  const boardEl = $('board');                      // la zone qui contient les cartes
  const railEl = $('rail');                        // la ligne verticale à gauche
  const validateBtn = $('validateBtn');            // bouton « Valider »
  const newGameBtn = $('newGameBtn');              // bouton « Nouvelle partie »
  const actionsEl = document.querySelector('.actions'); // barre du bas (statut + boutons)
  const modeSelect = $('modeSelect');              // menu de difficulté

  // ============================================================
  // 4. STOCKAGE : une seule clé « wikitimeline » (tolérant aux navigateurs qui bloquent)
  // ============================================================
  // Réglages dans localStorage['wikitimeline'], sous forme d'objet JSON :
  //   { stats: {...}, mode: 'random', theme: 'dark', style: 'alt', current: [...] }
  // localStorage peut lever une erreur (navigation privée, cookies bloqués...).
  // Les erreurs sont avalées : le jeu marche même sans sauvegarde.
  // (La migration des anciennes clés est faite par le script du <head>.)
  const store = {
    data: null,
    load() {
      if (!this.data) {
        try { this.data = JSON.parse(localStorage.getItem('wikitimeline') || '{}') || {}; }
        catch (e) { this.data = {}; }
      }
      return this.data;
    },
    get(key, fallback) {
      const v = this.load()[key];
      return v === undefined ? fallback : v;
    },
    set(key, value) {
      this.load()[key] = value;
      try { localStorage.setItem('wikitimeline', JSON.stringify(this.data)); } catch (e) { /* ignoré */ }
    }
  };

  // --- Statistiques (série en cours, record, parties parfaites) ---
  let stats = { played: 0, perfect: 0, streak: 0, best: 0 };
  try {
    // On recharge les stats enregistrées lors d'une visite précédente
    const saved = store.get('stats', null);
    if (saved && typeof saved === 'object') stats = Object.assign(stats, saved);
  } catch (e) { /* ignoré */ }

  // Affiche les stats dans l'en-tête
  function renderStats() {
    $('s-streak').textContent = stats.streak;
    $('s-best').textContent = stats.best;
    $('s-perfect').textContent = `${stats.perfect}/${stats.played}`;
    // La série passe en couleur d'accent à partir de 3 victoires d'affilée
    $('stat-streak').classList.toggle('is-hot', stats.streak >= 3);
  }

  // Enregistre le résultat d'une partie (parfaite ou non)
  function recordResult(perfect) {
    stats.played++;
    if (perfect) {
      stats.perfect++;
      stats.streak++;
      stats.best = Math.max(stats.best, stats.streak);
    } else {
      stats.streak = 0; // une erreur casse la série
    }
    store.set('stats', stats);
    renderStats();
  }

  // ============================================================
  // 5. THÈME clair / sombre
  // ============================================================
  // Icônes SVG intégrées (pas de fichier image à charger)
  const THEME_ICONS = {
    sun : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/></svg>',
    moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
  };

  // Met à jour l'icône et le texte accessible du bouton selon le thème actuel
  // (en mode sombre on propose le soleil, en mode clair la lune)
  function renderThemeButton() {
    const dark = root.dataset.theme === 'dark';
    themeToggle.innerHTML = dark ? THEME_ICONS.sun : THEME_ICONS.moon;
    themeToggle.setAttribute('aria-label', dark ? 'Passer en mode clair' : 'Passer en mode sombre');
  }

  // Au clic : on inverse le thème et on le mémorise
  // (le thème initial est appliqué par le petit script dans le <head> du HTML)
  themeToggle.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    root.style.colorScheme = next;
    store.set('theme', next);
    renderThemeButton();
  });
  renderThemeButton();

  // ============================================================
  // 5b. STYLE : principal (style.css) ou alternatif (alt-style.css)
  // ============================================================
  // Un seul des deux <link> est actif à la fois. Le style initial est appliqué
  // par le petit script du <head> (clé « style » : « alt » ou « default »).
  const STYLE_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';

  // Mise en page horizontale = style alternatif + écran assez large
  const wideMq = window.matchMedia('(min-width: 761px)');
  const isHorizontal = () => root.dataset.style === 'alt' && wideMq.matches;

  function renderStyleButton() {
    const alt = root.dataset.style === 'alt';
    const label = alt ? 'Revenir au style principal' : 'Passer au style alternatif';
    styleToggle.innerHTML = STYLE_ICON;
    styleToggle.setAttribute('aria-label', label);
    styleToggle.setAttribute('aria-pressed', String(alt));
    styleToggle.title = label;
  }

  // Quand le style (ou la largeur d'écran) change, l'axe de mise en page change :
  // on efface les positions précédentes puis on recalcule tout.
  function relayoutAll() {
    if (!order.length) return;
    Object.values(cardEls).forEach((el) => {
      el.style.transition = 'none';
      el.style.transform = '';
      el.style.width = '';
      el.style.height = '';
    });
    // Le CSS vient de changer : on attend deux images avant de mesurer
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (dragState) return;
      layout(null);
      Object.values(cardEls).forEach((el) => { el.style.transition = ''; });
    }));
  }

  styleToggle.addEventListener('click', () => {
    const alt = root.dataset.style !== 'alt';
    root.dataset.style = alt ? 'alt' : 'default';
    mainCss.disabled = alt;
    altCss.disabled = !alt;
    store.set('style', alt ? 'alt' : 'default');
    renderStyleButton();
    relayoutAll();
    upgradeImages();
  });
  wideMq.addEventListener('change', relayoutAll);
  // Une feuille désactivée n'est chargée qu'à sa première activation : on recalcule alors
  [mainCss, altCss].forEach((link) => link.addEventListener('load', relayoutAll));
  // En horizontal, la hauteur des cartes dépend aussi de la hauteur de la fenêtre
  window.addEventListener('resize', () => {
    if (isHorizontal() && order.length && !dragState) layout(null);
  });
  renderStyleButton();

  // ============================================================
  // 6. UTILITAIRES : petites fonctions réutilisables
  // ============================================================

  // Change le message de la barre du bas.
  // `state` pilote l'icône et la couleur via CSS : loading | ready | win | lose | error
  function setStatus(text = '', state = 'ready') {
    statusEl.textContent = text;
    statusEl.dataset.state = state;
    statusEl.title = text; // utile quand le texte est tronqué
  }

  // Mélange un tableau (algorithme de Fisher-Yates) sans modifier l'original
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Tire un jour au hasard dans l'année, au format « 03 » / « 07 » attendu par l'API
  function randomMonthDay() {
    const month = Math.floor(Math.random() * 12) + 1;
    const day = Math.floor(Math.random() * DAYS_IN_MONTH[month - 1]) + 1;
    return { mm: String(month).padStart(2, '0'), dd: String(day).padStart(2, '0') };
  }

  // Nettoie le texte d'un événement : retire les [1], les espaces en trop,
  // la ponctuation parasite à la fin (, ; : - ... et symboles),
  // met la première lettre en majuscule.
  function cleanText(text) {
    let t = (text || '').trim();
    t = t.replace(/_/g, ' ')
         .replace(/\[.*?\]/g, '')
         .replace(/\s*\([^()]*(?:photo|image|logo)[^()]*\)/gi, '')
         .replace(/\s+/g, ' ')
         .replace(/\s+([.,;:!?])/g, '$1');
    // Retire tout ce qui traîne à la fin, sauf les fermetures légitimes : ) » " ” ’ '
    t = t.replace(/[^\p{L}\p{N})»"”’']+$/u, '').trim();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // Année affichable : -44 → « 44 av. J.-C. »
  const formatYear = (y) => (y < 0 ? `${-y} av. J.-C.` : String(y));

  // Identifiant unique d'un événement (sert à ne pas le rejouer)
  const eventKey = (e) => `${e.year}|${e.title}`;

  // Encode un texte pour un fragment de texte (#:~:text=...).
  // encodeURIComponent gère déjà « , » et « & » ; il faut ajouter « - ».
  const encodeFragment = (s) => encodeURIComponent(s).replace(/-/g, '%2D');

  // Lien vers la page d'où vient la phrase : la page Wikipédia du jour
  // (« 28 septembre »), qui liste les événements de ce jour. On y surligne la phrase
  // (entière, puis son début, puis sa fin). S'il n'y a pas de date connue, on
  // retombe sur la page de l'événement.
  function deepLink(url, e) {
    if (!e.mm) return url;
    const day = Number(e.dd) === 1 ? '1er' : String(Number(e.dd));
    const page = 'https://fr.wikipedia.org/wiki/' + day + '_' + MONTHS_FR[Number(e.mm) - 1];
    const words = cleanText(e.text).replace(/[.!?]+$/, '').split(/\s+/);
    const parts = [words.join(' ')];                       // phrase entière
    if (words.length > 6) {
      parts.push(words.slice(0, 5).join(' '));             // début
      parts.push(words.slice(-5).join(' '));               // fin
    }
    return page + '#:~:' + parts.map((p) => 'text=' + encodeFragment(p)).join('&');
  }

  // L'événement contient-il un mot de la liste « récurrent » ?
  function isRecurringEvent(text) {
    const t = (text || '').toLowerCase();
    return RECURRING_KEYWORDS.some((k) => t.includes(k));
  }

  // Nombre romain (pour les siècles : 18 → « XVIII »)
  function toRoman(n) {
    const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
                 [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let r = '';
    for (const [v, s] of map) while (n >= v) { r += s; n -= v; }
    return r;
  }

  // L’année (ou son siècle) apparaît-elle dans la phrase affichée ? (spoiler)
  // • Années à 3-4 chiffres : le nombre isolé (« 1789 », « 1789-1799 »).
  // • Années à 1-2 chiffres : seulement après « en », « an », « l'an » (sinon « 5 » matche tout).
  // • Siècle : « XVIIIe siècle », « Ier siècle »...
  function leaksYear(e) {
    const text = e.text || '';
    const y = Math.abs(e.year);
    const numRe = y >= 100
      ? new RegExp('(?<!\\d)' + y + '(?!\\d)')
      : new RegExp('(?:\\ban|\\ben|l[\'’]an)\\s+' + y + '(?!\\d)', 'i');
    if (numRe.test(text)) return true;
    const century = Math.max(1, Math.ceil(y / 100));
    return new RegExp('\\b' + toRoman(century) + '(?:e|er|ème)?\\s+siècle', 'i').test(text);
  }

  // L'événement est-il trop flou pour être compris sans contexte ?
  // • Trop court (moins de CONFIG.MIN_WORDS mots).
  // • Ou il parle de « la guerre / le traité / la bataille... » sans dire lesquels
  //   (rien de précis ensuite : pas de « de », « du », « d' », nom propre...).
  // Ex. « L'Italie rejoint la guerre » → flou. « L'Italie rejoint la guerre de Crimée » → ok.
  function isUnclearEvent(text) {
    const t = (text || '').trim();
    if (t.split(/\s+/).length < CONFIG.MIN_WORDS) return true;
    const m = new RegExp('(?<!\\p{L})(?:la|le|les|cette|ce)\\s+(?:' + VAGUE_NOUNS + ')(?!\\p{L})(.*)$', 'iu').exec(t);
    if (!m) return false;
    // Ce qui suit précise-t-il de quoi on parle ?
    return !/^\s+(?:de |du |des |d['’]|contre |entre |mondiale|civile|froide|sainte|[A-ZÉÈÀ0-9])/.test(m[1]);
  }

  // Un événement est utilisable s'il n'est pas récurrent, ne révèle pas
  // son année, est assez clair et n'a pas déjà été joué (ou mis en réserve).
  function isUsableEvent(e) {
    return !isRecurringEvent(e.text)
      && !leaksYear(e)
      && !isUnclearEvent(e.text)
      && !played.has(eventKey(e));
  }

  // Garde au plus `count` événements dont les années sont espacées d’au moins `minGap`
  // (évite deux cartes à 1 an d'écart, trop dures à départager)
  function pickSpread(list, count, minGap) {
    const chosen = [];
    for (const e of list) {
      if (chosen.length >= count) break;
      if (chosen.every((c) => Math.abs(c.year - e.year) >= minGap)) chosen.push(e);
    }
    return chosen;
  }

  // Le tableau est-il déjà trié par année croissante ?
  const isSorted = (arr) => arr.every((x, i) => i === 0 || (arr[i - 1].when ?? arr[i - 1].year) <= (x.when ?? x.year));

  // ============================================================
  // 7. DONNÉES (Wikipédia)
  // ============================================================

  // Télécharge du JSON avec un délai maximum.
  // Renvoie null en cas d'erreur (jamais d'exception : l'appelant décide quoi faire).
  async function fetchJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CONFIG.FETCH_TIMEOUT);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      return res.ok ? await res.json() : null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Quelle page liée représente le mieux l'événement ?
  // Une phrase contient souvent plusieurs liens (« Pays-Bas », « Rotterdam »,
  // « fusillade »...) et le premier est souvent le plus général. On préfère la page
  // dont le titre contient l'année de l'événement, puis celle dont le résumé la
  // contient. Si aucune ne se distingue, on garde la première.
  function bestPage(pages, year) {
    const y = String(Math.abs(year));
    let best = pages[0];
    let bestScore = 0;
    for (const p of pages) {
      if (!p || !p.title) continue;
      const score = (p.title.includes(y) ? 3 : 0)
        + (((p.extract || '') + ' ' + (p.description || '')).includes(y) ? 2 : 0);
      if (score > bestScore) { best = p; bestScore = score; }
    }
    return best;
  }

  // Quelle image mettre sur la carte ?
  // • On écarte les drapeaux, cartes, logos, blasons, icônes et SVG (BAD_IMAGE).
  // • Parmi le reste, on note chaque page liée : le titre ou le résumé contient
  //   l'année (+), la description parle d'un événement (+), la page est un
  //   lieu comme un pays ou une ville (−).
  // • Si aucune image n'est correcte, on renvoie null : mieux vaut pas d'image
  //   qu'un drapeau.
  // L'adresse est ensuite convertie en version plus large (IMAGE_WIDTH) pour être
  // moins floue (seulement pour les miniatures Wikimedia, qui ont « /thumb/ »).
  function bestImage(pages, year) {
    const y = String(Math.abs(year));
    let best = null;      // meilleure vraie image
    let bestScore = -Infinity;
    let weak = null;      // meilleure carte / SVG (dernier recours)
    let weakScore = -Infinity;
    for (const p of pages) {
      const src = p && p.thumbnail && p.thumbnail.source;
      if (!src) continue;
      let decoded = src;
      try { decoded = decodeURIComponent(src); } catch (e) { /* ignoré */ }
      if (BAD_IMAGE.test(decoded)) continue;
      const desc = p.description || '';
      const score = (p.title && p.title.includes(y) ? 4 : 0)
        + (((p.extract || '') + ' ' + desc).includes(y) ? 2 : 0)
        + (EVENT_DESC.test(desc) ? 1 : 0)
        - (PLACE_DESC.test(desc) ? 3 : 0);
      if (WEAK_IMAGE.test(decoded)) {
        if (score > weakScore) { weak = src; weakScore = score; }
      } else if (score > bestScore) {
        best = src; bestScore = score;
      }
    }
    return best || weak;
  }

  // Version plus large d'une miniature Wikimedia (seulement si l'adresse a « /thumb/ »)
  function enlargeImage(src) {
    return src && src.includes('/thumb/')
      ? src.replace(/\/\d+px-/, `/${CONFIG.IMAGE_WIDTH}px-`)
      : src;
  }

  const cssUrl = (src) => `url("${src.replace(/"/g, '%22')}")`;

  // En style alternatif : remplace la miniature par la version large, si elle existe
  function upgradeImages() {
    if (root.dataset.style !== 'alt') return;
    boardEl.querySelectorAll('.im[data-src]').forEach((im) => {
      const big = enlargeImage(im.dataset.src);
      delete im.dataset.src;
      const probe = new Image();
      probe.onload = () => im.style.setProperty('--img', cssUrl(big));
      probe.src = big;
    });
  }

  // Dernier filet de sécurité : pour les événements encore sans image, on demande
  // à Wikipédia l'image principale de leurs pages liées (une seule requête).
  // Même tri : drapeaux/logos refusés, cartes/SVG en dernier recours.
  async function fillMissingImages(list) {
    const missing = list.filter((e) => !e.img);
    if (!missing.length) return;
    const titles = [...new Set(missing.flatMap(titlesOf))];
    const url = 'https://fr.wikipedia.org/w/api.php?action=query&prop=pageimages&piprop=thumbnail'
      + '&pithumbsize=' + CONFIG.IMAGE_WIDTH
      + '&format=json&origin=*&redirects=1&titles=' + encodeURIComponent(titles.join('|'));
    const data = await fetchJson(url);
    if (!data || !data.query) return; // pas grave : les cartes auront le fond par défaut
    const q = data.query;
    const alias = {};
    (q.normalized || []).forEach((n) => { alias[n.from] = n.to; });
    (q.redirects || []).forEach((r) => { alias[r.from] = r.to; });
    const thumbs = {};
    Object.values(q.pages || {}).forEach((p) => {
      if (p.thumbnail && p.thumbnail.source) thumbs[p.title] = p.thumbnail.source;
    });
    missing.forEach((e) => {
      let strong = null;
      let weak = null;
      for (const t of titlesOf(e)) {
        let x = t;
        for (let i = 0; i < 3 && alias[x]; i++) x = alias[x]; // suit les redirections
        const src = thumbs[x];
        if (!src) continue;
        let decoded = src;
        try { decoded = decodeURIComponent(src); } catch (err) { /* ignoré */ }
        if (BAD_IMAGE.test(decoded)) continue;
        if (WEAK_IMAGE.test(decoded)) weak = weak || src;
        else strong = strong || src;
      }
      e.img = strong || weak || null;
    });
  }

  // On ne garde que l’essentiel de chaque événement (léger à mettre en cache)
  // Renvoie null si l'événement est incomplet.
  function normalizeEvent(e) {
    const pages = (e && e.pages) || [];
    if (!pages[0] || !Number.isFinite(e.year) || !e.text) return null;
    const p = bestPage(pages, e.year); // la page la plus précise, pas forcément la première
    if (!p || !p.title) return null;
    // Les premières pages liées (sans doublon) : servent à estimer la popularité
    const titles = [...new Set(pages.map((x) => x && x.title).filter(Boolean)
      .map((t) => t.replace(/_/g, ' ')))].slice(0, CONFIG.PAGES_PER_EVENT);
    return {
      text: e.text,                                  // la phrase affichée sur la carte
      year: e.year,                                  // l'année (cachée jusqu'à la validation)
      title: p.title.replace(/_/g, ' '),             // titre de la page Wikipédia choisie
      titles,                                        // titres des premières pages liées
      url: (p.content_urls && p.content_urls.desktop && p.content_urls.desktop.page) || null,
      img: bestImage(pages, e.year)                  // meilleure image (ou null)
    };
  }

  // Deux niveaux de cache : mémoire (eventsCache) puis sessionStorage.
  // Redemander la même date est donc instantané.
  // (Le cache reste dans sessionStorage : il disparaît à la fermeture de l'onglet.)
  const eventsCache = new Map();

  // Récupère tous les événements d'un jour donné (ex. « 14/07 »).
  // Chaque événement renvoyé porte aussi `mm` et `dd` (le jour de l'éphéméride),
  // utiles pour le lien vers la date dans la page Wikipédia.
  async function fetchEventsForDate(mm, dd) {
    const key = `${mm}-${dd}`;
    const withDate = (list) => list.map((e) => ({ ...e, mm, dd }));

    if (eventsCache.has(key)) return withDate(eventsCache.get(key));

    const ssKey = `wt:ev4:${key}`; // « ev4 » : on oublie les anciens caches
    try {
      const raw = sessionStorage.getItem(ssKey);
      if (raw) {
        const cached = JSON.parse(raw);
        eventsCache.set(key, cached);
        return withDate(cached);
      }
    } catch (e) { /* ignoré */ }

    const data = await fetchJson(`https://fr.wikipedia.org/api/rest_v1/feed/onthisday/events/${mm}/${dd}`);
    if (!data) return []; // un échec n’est jamais mis en cache

    const events = (data.events || []).map(normalizeEvent).filter(Boolean);
    eventsCache.set(key, events);
    try { sessionStorage.setItem(ssKey, JSON.stringify(events)); } catch (e) { /* quota */ }
    return withDate(events);
  }

  // titre -> vues sur 30 jours. Sauvegardé dans localStorage (24 h) : au rechargement,
  // les pages déjà analysées ne sont pas redemandées à Wikipédia.
  const VIEWS_KEY = 'wt:views';
  const viewsCache = new Map();
  let viewsStamp = Date.now();
  try {
    const raw = JSON.parse(localStorage.getItem(VIEWS_KEY) || 'null');
    if (raw && raw.v && Date.now() - raw.t < CONFIG.VIEWS_TTL) {
      viewsStamp = raw.t;
      Object.entries(raw.v).forEach(([k, n]) => viewsCache.set(k, n));
    }
  } catch (e) { /* ignoré */ }
  function saveViews() {
    try {
      const entries = [...viewsCache.entries()].slice(-4000); // garde les plus récents
      localStorage.setItem(VIEWS_KEY, JSON.stringify({ t: viewsStamp, v: Object.fromEntries(entries) }));
    } catch (e) { /* quota */ }
  }

  // Vues sur 30 jours pour une liste de titres (50 max). L'API peut répondre en
  // PLUSIEURS morceaux (champ "continue") : on suit la suite jusqu'au bout, sinon
  // des articles sans données seraient comptés à 0 vue. Renvoie null en cas
  // d'échec : l'appelant ignore alors le filtre au lieu de tout rejeter.
  async function getBatchPageviews(titles) {
    // On ne demande que les titres qu'on ne connaît pas déjà
    const missing = titles.filter((t) => !viewsCache.has(t));

    if (missing.length) {
      const base = 'https://fr.wikipedia.org/w/api.php?action=query&prop=pageviews&pvipdays=30'
        + '&format=json&origin=*&redirects=1&titles=' + encodeURIComponent(missing.join('|'));
      const alias = {};   // correspondances de titres (redirections, normalisation)
      const daily = {};   // titre final -> { date: vues }
      let extra = '';     // paramètres « continue » pour la requête suivante
      let finished = false;

      // Boucle de pagination : 10 tours maximum par sécurité
      for (let round = 0; round < 10; round++) {
        const data = await fetchJson(base + extra);
        if (!data) return null;
        const q = data.query || {};
        (q.normalized || []).forEach((n) => { alias[n.from] = n.to; });
        (q.redirects || []).forEach((r) => { alias[r.from] = r.to; });
        Object.values(q.pages || {}).forEach((p) => {
          daily[p.title] = Object.assign(daily[p.title] || {}, p.pageviews || {});
        });
        if (!data.continue) { finished = true; break; }
        extra = '&' + Object.entries(data.continue)
          .map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
      }

      // On additionne les vues des 30 jours pour chaque titre demandé
      missing.forEach((t) => {
        let x = t;
        for (let i = 0; i < 3 && alias[x]; i++) x = alias[x]; // suit les redirections
        const d = daily[x];
        if (d) viewsCache.set(t, Object.values(d).reduce((sum, v) => sum + (v || 0), 0));
        else if (finished) viewsCache.set(t, 0);
      });
      saveViews();
    }

    const out = {};
    titles.forEach((t) => { if (viewsCache.has(t)) out[t] = viewsCache.get(t); });
    return out;
  }

  // Titres à examiner pour un événement (anciens caches : seulement `title`)
  const titlesOf = (e) => (e.titles && e.titles.length ? e.titles : [e.title]);

  // Ne garde que les événements dont les pages Wikipédia sont assez consultées.
  // C'est ce qui fait la difficulté : « Facile » = pages très célèbres.
  // La popularité d'un événement = moyenne des vues de ses premières pages liées
  // (la première page seule est parfois un lieu ou un détail secondaire).
  async function filterByPopularity(list, minViews) {
    const sample = list.slice(0, CONFIG.SAMPLE);
    const allTitles = [...new Set(sample.flatMap(titlesOf))];
    const chunks = [];
    for (let i = 0; i < allTitles.length; i += CONFIG.BATCH) chunks.push(allTitles.slice(i, i + CONFIG.BATCH));

    // Les paquets sont demandés en parallèle
    const parts = await Promise.all(chunks.map((c) => getBatchPageviews(c)));
    if (parts.some((p) => p === null)) return sample; // stats indisponibles : pas de filtre

    const views = Object.assign({}, ...parts);
    return sample.filter((e) => {
      const t = titlesOf(e);
      const avg = t.reduce((sum, title) => sum + (views[title] || 0), 0) / t.length;
      return avg >= minViews;
    });
  }

  // Une tentative : on tire une date, on filtre, on renvoie 5 événements ou null.
  async function tryDate(mode, last, report) {
    // Dernière tentative : on assouplit pour ne jamais bloquer le jeu
    const minViews = last
      ? 0
      : CONFIG.THRESHOLDS[mode];
    const minGap = last ? 1 : CONFIG.MIN_YEAR_GAP;

    const { mm, dd } = randomMonthDay();
    let usable = shuffle(await fetchEventsForDate(mm, dd)).filter(isUsableEvent);

    if (minViews > 0 && usable.length >= CONFIG.CARDS) {
      report('Analyse de la popularité…');
      usable = await filterByPopularity(usable, minViews);
    }
    const picked = pickSpread(usable, CONFIG.CARDS, minGap);
    return picked.length === CONFIG.CARDS ? picked : null;
  }

  // Renvoie dès que UNE des promesses donne un résultat (null si toutes échouent)
  function firstSuccess(promises) {
    return new Promise((resolve) => {
      let left = promises.length;
      const fail = () => { if (--left === 0) resolve(null); };
      promises.forEach((p) => p.then((v) => (v ? resolve(v) : fail()), fail));
    });
  }

  // ------------------------------------------------------------
  // MODE THÉMATIQUE (Wikidata)
  // ------------------------------------------------------------
  // Clé de tri : l'année avec sa fraction (mode thématique) ou l'année seule.
  const timeOf = (e) => e.when ?? e.year;
  const themeCache = new Map();

  async function fetchTheme(mode) {
    if (themeCache.has(mode)) return themeCache.get(mode);
    const query = `SELECT ?e ?name ?article ?links (MIN(CONCAT(STR(?d), "|", STR(?prec))) AS ?date) (SAMPLE(?p) AS ?img) WHERE {
      ${THEMES[mode]}
      ?e wikibase:sitelinks ?links ; p:P585|p:P580 ?st .
      ?st a wikibase:BestRank ; psv:P585|psv:P580 ?v .
      ?v wikibase:timeValue ?d ; wikibase:timePrecision ?prec .
      FILTER(?links >= 8)
      ?article schema:about ?e ; schema:isPartOf <https://fr.wikipedia.org/> ; schema:name ?name .
      OPTIONAL { ?e wdt:P18 ?p }
    } GROUP BY ?e ?name ?article ?links ORDER BY DESC(?links) LIMIT 150`;
    const data = await fetchJson('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query));
    if (!data || !data.results) return []; // un échec n'est pas mis en cache

    const seen = new Set();
    const list = [];
    data.results.bindings.forEach((r) => {
      const m = /^(\d{4})-(\d\d)-(\d\d)[^|]*\|(\d+)/.exec(r.date.value);
      const name = r.name.value;
      // Un titre qui contient une année donnerait la réponse
      // Précision : 11 = jour, 10 = mois, 9 = année ; en dessous, trop vague
      if (!m || Number(m[4]) < 9 || seen.has(name) || /\d{4}/.test(name)) return;
      seen.add(name);
      const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const prec = Number(m[4]);
      const precise = prec >= 11;
      list.push({
        text: name,
        title: name,
        titles: [name],
        year,
        precise,
        when: year + (month - 1) / 12 + (day - 1) / 372,
        label: precise ? `${day === 1 ? '1er' : day} ${MONTHS_FR[month - 1]} ${year}`
          : prec === 10 ? `${MONTHS_FR[month - 1]} ${year}` : String(year),
        url: r.article.value,
        img: r.img ? r.img.value.replace(/^http:/, 'https:') + '?width=' + CONFIG.IMAGE_WIDTH : null
      });
    });
    if (list.length >= CONFIG.CARDS) themeCache.set(mode, list);
    return list;
  }

  // 5 événements assez éloignés : environ 1 mois, ou 1 an si une date est imprécise
  function pickTheme(list) {
    const chosen = [];
    for (const e of list) {
      if (chosen.length >= CONFIG.CARDS) break;
      if (chosen.every((c) => (c.precise && e.precise
        ? Math.abs(c.when - e.when) >= 0.1
        : c.year !== e.year))) chosen.push(e);
    }
    return chosen.length === CONFIG.CARDS ? chosen : null;
  }

  async function buildThemeGame(mode) {
    const pool = await fetchTheme(mode);
    const fresh = pool.filter((e) => !played.has(eventKey(e)));
    // Quand tout le thème a été vu, on recommence avec l'ensemble
    const game = pickTheme(shuffle(fresh)) || pickTheme(shuffle(pool));
    if (game) await fillMissingImages(game);
    return game;
  }

  // « Thème au hasard » : essaie les thèmes dans le désordre jusqu'à en trouver un jouable
  async function buildSurpriseGame() {
    for (const theme of shuffle(Object.keys(THEMES)).slice(0, 4)) {
      const game = await buildThemeGame(theme);
      // Le thème est noté sur chaque événement (conservé dans la réserve)
      if (game) return game.map((e) => ({ ...e, theme }));
    }
    return null;
  }

  // Construit une partie complète. Renvoie un tableau de CARDS événements, ou null.
  // Principe : on essaie plusieurs dates EN PARALLÈLE (CONFIG.PARALLEL), la première
  // qui donne assez d'événements gagne. Sinon on recommence avec d'autres dates.
  async function buildGame(mode, report = () => {}) {
    report('Chargement…');
    if (mode === 'surprise') return buildSurpriseGame();
    if (THEMES[mode]) return buildThemeGame(mode);

    const attempts = CONFIG.ATTEMPTS[mode];
    let game = null;
    for (let i = 0; i < attempts && !game; i += CONFIG.PARALLEL) {
      if (i > 0) report('Recherche d’autres dates…');
      const size = Math.min(CONFIG.PARALLEL, attempts - i);
      game = await firstSuccess(Array.from({ length: size }, () => tryDate(mode, false, report)));
    }
    // Dernier recours, seul : filtres assouplis
    if (!game) game = await tryDate(mode, true, report);
    if (game) await fillMissingImages(game); // seulement pour la partie gagnante
    return game;
  }

  // ------------------------------------------------------------
  // RÉSERVE : des parties toujours prêtes à l'avance
  // ------------------------------------------------------------
  // refill() prépare des parties UNE PAR UNE (pas de rafale de requêtes) jusqu'à
  // CONFIG.RESERVE pour la difficulté choisie. Chaque partie réservée est tout
  // de suite marquée « déjà vue » (played) : deux parties de la réserve ne
  // peuvent donc pas contenir le même événement.
  // La réserve est sauvegardée dans localStorage : au rechargement de la page,
  // la première partie est donc instantanée (valable 7 jours).
  // refill() s'arrête après 2 échecs d'affilée (réseau coupé) ; le prochain appel
  // (nouvelle partie, changement de difficulté) la relancera.
  const RESERVE_KEY = 'wt:reserve2';
  try { localStorage.removeItem('wt:reserve'); } catch (e) { /* ignoré */ }

  function persistReserve() {
    try { localStorage.setItem(RESERVE_KEY, JSON.stringify({ t: Date.now(), games: reserve })); }
    catch (e) { /* quota */ }
  }

  function loadReserve() {
    try {
      const raw = JSON.parse(localStorage.getItem(RESERVE_KEY) || 'null');
      if (!raw || !raw.games || Date.now() - raw.t > CONFIG.RESERVE_TTL) return;
      MODES.forEach((m) => {
        const list = Array.isArray(raw.games[m]) ? raw.games[m] : [];
        reserve[m] = list
          .filter((g) => Array.isArray(g) && g.length === CONFIG.CARDS && g.every((e) => e && e.text && Number.isFinite(e.year)))
          .slice(0, CONFIG.RESERVE);
        reserve[m].forEach((g) => g.forEach((e) => played.add(eventKey(e))));
      });
    } catch (e) { /* ignoré */ }
  }
  loadReserve();

  async function refill() {
    if (filling) return;
    if (navigator.connection && navigator.connection.saveData) return; // mode économie de données
    filling = true;
    try {
      let fails = 0;
      while (fails < 2) {
        const mode = modeSelect.value; // relu à chaque tour : suit le changement de difficulté
        if (reserve[mode].length >= CONFIG.RESERVE) break;
        const promise = buildGame(mode).catch(() => null);
        inFlight = { mode, promise };
        const game = await promise;
        inFlight = null;
        if (!game) { fails++; continue; }
        game.forEach((e) => played.add(eventKey(e)));
        reserve[mode].push(game);
        persistReserve();
      }
    } finally {
      filling = false;
      inFlight = null;
    }
  }

  // ============================================================
  // 8. MISE EN PAGE : positionner les cartes
  // ============================================================
  // Les cartes sont en position:absolute dans le plateau.
  // • Mise en page verticale (par défaut) : chaque carte est décalée avec
  //   translateY(y). On empile les cartes une par une :
  //   y = somme des hauteurs précédentes + espaces.
  // • Mise en page horizontale (style alternatif, écran large) : les cartes ont
  //   toutes la même largeur et sont décalées avec translateX(x).
  //
  // `excludeId` : carte à ne pas repositionner (celle qu'on est en train
  // de glisser, qui suit déjà le pointeur).
  function layout(excludeId) {
    if (isHorizontal()) { layoutHorizontal(excludeId); return; }

    // Retour en vertical : les largeurs fixées par la mise en page horizontale sont effacées
    order.forEach((item) => { if (cardEls[item.id]) Object.assign(cardEls[item.id].style, { width: '', height: '' }); });

    // Lectures groupées, puis écritures : pas de recalcul de mise en page en boucle
    const heights = order.map((item) => (cardEls[item.id] ? cardEls[item.id].offsetHeight : 0));

    let y = 0;
    const centers = []; // milieu de chaque carte : sert à placer les points du rail
    order.forEach((item, i) => {
      const el = cardEls[item.id];
      if (!el) return;
      if (item.id !== excludeId) {
        el.style.transition = CARD_TRANSITION;
        el.style.transform = `translateY(${y}px)`;
      }
      el.setAttribute('aria-posinset', i + 1); // accessibilité : « carte 2 sur 5 »
      centers.push(y + heights[i] / 2);
      y += heights[i] + CONFIG.GAP;
    });

    // Les cartes étant « absolues », le plateau ne connaît pas sa hauteur :
    // on la lui donne explicitement.
    const total = Math.max(0, y - CONFIG.GAP);
    boardEl.style.height = total + 'px';
    railEl.style.height = total + 'px';
    updateRail(centers);
  }

  // Version horizontale : n cartes de même largeur, côte à côte
  function layoutHorizontal(excludeId) {
    const n = order.length;
    if (!n) return;
    const w = (boardEl.clientWidth - CONFIG.GAP * (n - 1)) / n;
    const step = w + CONFIG.GAP;

    order.forEach((item, i) => {
      const el = cardEls[item.id];
      if (!el) return;
      el.style.width = w + 'px';
      if (item.id !== excludeId) {
        el.style.transition = CARD_TRANSITION;
        el.style.transform = `translateX(${i * step}px)`;
      }
      el.setAttribute('aria-posinset', i + 1);
    });

    // Toutes les cartes ont la même hauteur : celle du CSS, agrandie s'il le faut
    // pour que le texte le plus long ne soit jamais coupé
    const cards = order.map((item) => cardEls[item.id]).filter(Boolean);
    cards.forEach((el) => { el.style.height = ''; });
    const extra = Math.max(0, ...cards.map((el) =>
      el.querySelector('.title').scrollHeight - el.querySelector('.content').clientHeight));
    if (extra) {
      const height = cards[0].offsetHeight + extra;
      cards.forEach((el) => { el.style.height = height + 'px'; });
    }
    const first = cardEls[order[0].id];
    boardEl.style.height = (first ? first.offsetHeight : 0) + 'px';
    railEl.style.height = '0px';
    updateRail([]); // pas de rail en horizontal
  }

  // Crée le rail : une ligne verticale et un point par carte
  function buildRail() {
    railEl.innerHTML = '';
    railLine = document.createElement('div');
    railLine.className = 'rail-line';
    railEl.appendChild(railLine);
    railTicks = [];
    for (let i = 0; i < CONFIG.CARDS; i++) {
      const tick = document.createElement('div');
      tick.className = 'tick';
      railEl.appendChild(tick);
      railTicks.push(tick);
    }
  }

  // Place la ligne et les points du rail en face des cartes.
  // Une fois la partie finie, les points s'allument (classe « revealed »).
  function updateRail(centers) {
    if (!centers.length || !railLine) return;
    railLine.style.top = centers[0] + 'px';
    railLine.style.height = (centers[centers.length - 1] - centers[0]) + 'px';
    railTicks.forEach((tick, i) => {
      if (centers[i] !== undefined) tick.style.top = centers[i] + 'px';
      tick.classList.toggle('revealed', solved);
    });
  }

  // Vide le plateau avant une nouvelle partie
  function clearBoard() {
    boardEl.innerHTML = '';
    boardEl.style.height = '0px';
    boardEl.classList.remove('solved');
    railEl.innerHTML = '';
    railEl.style.height = '0px';
    order = [];
    cardEls = {};
  }

  // Construit l'élément HTML d'une carte (utilisé aussi par multi.js)
  function buildCard(item) {
    const card = document.createElement('div');
    card.className = 'card';
    card.tabIndex = 0; // focusable au clavier
    card.setAttribute('role', 'listitem');
    card.setAttribute('aria-describedby', 'help');

    // Image masquée (attribut hidden) : seul alt-style.css l'affiche
    const im = document.createElement('div');
    im.className = 'im';
    im.hidden = true;
    im.setAttribute('aria-hidden', 'true');
    if (item.img) {
      im.style.setProperty('--img', cssUrl(item.img));
      if (enlargeImage(item.img) !== item.img) im.dataset.src = item.img;
    } else im.classList.add('noimg');

    // La poignée : c'est par là qu'on attrape la carte au doigt
    const grip = document.createElement('div');
    grip.className = 'grip';
    grip.setAttribute('aria-hidden', 'true');

    const content = document.createElement('div');
    content.className = 'content';
    const title = document.createElement('div');
    title.className = 'title';
    if (item.url) {
      // Lien cliquable seulement après validation (voir pointer-events en CSS)
      const a = Object.assign(document.createElement('a'), { href: item.url, target: '_blank', rel: 'noopener noreferrer', tabIndex: -1, textContent: item.text });
      title.appendChild(a);
    } else title.textContent = item.text;
    content.appendChild(title);

    const year = document.createElement('div');
    year.className = 'year';
    year.textContent = item.label || (Number.isFinite(item.year) ? formatYear(item.year) : '');

    card.append(im, grip, content, year);
    return card;
  }

  // Crée les cartes HTML à partir du tableau `order`.
  // Structure d'une carte :
  //   [ image (cachée sauf style alt) ] [ poignée ] [ texte de l'événement ] [ année (cachée au départ) ]
  function render() {
    boardEl.innerHTML = '';
    cardEls = {};
    buildRail();

    // On assemble tout dans un « fragment » puis on l'ajoute d'un coup (plus rapide)
    const frag = document.createDocumentFragment();
    order.forEach((item) => {
      const card = buildCard(item);
      card.dataset.id = item.id;
      card.setAttribute('aria-setsize', order.length);
      card.style.transition = 'none'; // Pas d’animation au premier rendu
      cardEls[item.id] = card;
      frag.appendChild(card);
    });
    boardEl.appendChild(frag);
    upgradeImages();

    // On laisse le navigateur calculer les hauteurs avant de positionner
    requestAnimationFrame(() => {
      layout(null);
      Object.values(cardEls).forEach((el) => { el.style.transition = ''; });
    });
  }

  // Les hauteurs changent quand les polices finissent de charger ou quand la
  // largeur du plateau change (redimensionnement, rotation du téléphone).
  // Dans ces cas on recalcule les positions, sinon les cartes se chevaucheraient.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { if (order.length && !dragState) layout(null); });
  }
  let lastBoardWidth = 0;
  new ResizeObserver((entries) => {
    const w = entries[0].contentRect.width;
    if (w === lastBoardWidth) return; // seule la largeur nous intéresse
    lastBoardWidth = w;
    if (order.length && !dragState) layout(null);
  }).observe(boardEl);

  // ============================================================
  // 9. DRAG & DROP (un seul jeu d’écouteurs sur le plateau)
  // ============================================================
  // Déroulé d'un glissement :
  //   pointerdown  → on « attrape » la carte (onPointerDown)
  //   pointermove  → on mémorise juste la position du pointeur (onPointerMove)
  //   dragLoop     → à chaque image (~60 fois/s) : la carte suit le pointeur,
  //                  et si elle passe au-dessus d'une autre, on échange l'ordre
  //                  (dragLoopX pour la mise en page horizontale)
  //   pointerup    → on « lâche » la carte, elle se range (onPointerEnd)

  // Boucle de glissement en mise en page horizontale (style alternatif, écran large)
  function dragLoopX() {
    const { card, clientX, offsetX } = dragState;

    // 1) La carte suit le pointeur, bornée à l'intérieur du plateau
    const boardRect = boardEl.getBoundingClientRect();
    const step = card.offsetWidth + CONFIG.GAP;
    const maxT = (order.length - 1) * step;
    const t = Math.max(0, Math.min(maxT, clientX - boardRect.left - offsetX));
    card.style.transform = `translateX(${t}px)`;

    // 2) Toutes les cartes ont la même largeur : l'emplacement cible se déduit
    //    directement de la position (on arrondit au plus proche).
    const candidate = Math.max(0, Math.min(order.length - 1, Math.round(t / step)));

    // 3) Si la position cible a changé, on met à jour `order` et on
    //    repositionne les autres cartes
    const current = order.findIndex((o) => o.id === dragState.id);
    if (candidate !== current) {
      const [moved] = order.splice(current, 1);
      order.splice(candidate, 0, moved);
      layout(dragState.id);
    }

    rafId = requestAnimationFrame(dragLoop);
  }

  // Boucle exécutée à chaque image pendant un glissement
  function dragLoop() {
    if (!dragState) return;
    if (isHorizontal()) { dragLoopX(); return; }
    const { card, clientY, offsetY } = dragState;

    // Défilement automatique près des bords de l’écran
    // (plus on est près du bord, plus ça défile vite)
    const edge = CONFIG.EDGE_SCROLL;
    // Le bord du bas est le haut de la barre d'action (sinon la zone serait cachée dessous)
    const bottom = Math.min(window.innerHeight, actionsEl.getBoundingClientRect().top);
    if (clientY < edge) window.scrollBy(0, -Math.ceil((edge - clientY) / 5));
    else if (clientY > bottom - edge) window.scrollBy(0, Math.ceil((clientY - (bottom - edge)) / 5));

    // 1) La carte suit le pointeur, bornée à l'intérieur du plateau
    const boardRect = boardEl.getBoundingClientRect();
    const maxT = boardEl.offsetHeight - card.offsetHeight;
    const t = Math.max(0, Math.min(maxT, clientY - boardRect.top - offsetY));
    card.style.transform = `translateY(${t}px)`;

    // 2) Position cible : on prend l'emplacement le plus proche du haut de la carte,
    // en ne comptant QUE les autres cartes. Le résultat ne dépend que de la
    // position du pointeur, donc plus de va-et-vient quand les hauteurs diffèrent.
    const others = order.filter((o) => o.id !== dragState.id);
    let candidate = 0;   // index où la carte devrait se trouver
    let best = Infinity; // plus petite distance trouvée jusqu'ici
    let slotTop = 0;     // haut de l'emplacement testé
    for (let i = 0; i <= others.length; i++) {
      const d = Math.abs(t - slotTop);
      if (d < best) { best = d; candidate = i; }
      if (i < others.length) slotTop += cardEls[others[i].id].offsetHeight + CONFIG.GAP;
    }

    // 3) Si la position cible a changé, on met à jour `order` et on
    //    repositionne les autres cartes (qui glissent pour faire de la place)
    const current = order.findIndex((o) => o.id === dragState.id);
    if (candidate !== current) {
      const [moved] = order.splice(current, 1);
      order.splice(candidate, 0, moved);
      layout(dragState.id); // la carte glissée est exclue : elle suit le pointeur
    }

    rafId = requestAnimationFrame(dragLoop); // image suivante
  }

  // Début du glissement : on attrape une carte
  function onPointerDown(e) {
    const card = e.target.closest('.card');
    if (!card || solved || loading || dragState) return;  // rien si partie finie / chargement / déjà un drag
    if (e.pointerType === 'mouse' && e.button !== 0) return; // souris : clic gauche uniquement
    // Au doigt, on ne déplace une carte que par sa poignée : le reste de la
    // carte reste utilisable pour faire défiler la page.
    if (e.pointerType === 'touch' && !e.target.closest('.grip')) return;

    // setPointerCapture : la carte continue de recevoir les événements
    // même si le pointeur sort de sa zone
    card.setPointerCapture(e.pointerId);
    card.classList.remove('settling');
    card.classList.add('dragging');
    card.style.transition = 'none'; // pas d'animation : la carte colle au pointeur

    const rect = card.getBoundingClientRect();
    dragState = {
      card,
      id: card.dataset.id,
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      offsetX: e.clientX - rect.left, // où on a attrapé la carte (horizontal)
      offsetY: e.clientY - rect.top   // où on a attrapé la carte (vertical)
    };
    rafId = requestAnimationFrame(dragLoop);
  }

  // Pendant le glissement : on retient seulement la position (le travail est dans dragLoop)
  function onPointerMove(e) {
    if (dragState && e.pointerId === dragState.pointerId) {
      dragState.clientX = e.clientX;
      dragState.clientY = e.clientY;
    }
  }

  // Fin du glissement (relâché ou interrompu) : la carte se range à sa place
  function onPointerEnd(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    cancelAnimationFrame(rafId);
    rafId = null;

    // dragState est libéré tout de suite : un nouveau drag peut démarrer
    // pendant l’animation de retour.
    const { card } = dragState;
    dragState = null;

    card.classList.remove('dragging');
    card.classList.add('settling');
    layout(null); // la carte glisse jusqu'à son emplacement final

    const timer = setTimeout(() => {
      card.classList.remove('settling');
      card.style.transition = '';
    }, 320);
    settleTimers.push(timer);
  }

  // Un seul jeu d'écouteurs sur le plateau (au lieu d'un par carte) : plus léger,
  // et ça marche aussi pour les cartes recréées à chaque partie.
  boardEl.addEventListener('pointerdown', onPointerDown);
  boardEl.addEventListener('pointermove', onPointerMove);
  boardEl.addEventListener('pointerup', onPointerEnd);
  boardEl.addEventListener('pointercancel', onPointerEnd);

  // --- Clavier : flèches sur une carte ---
  // (accessibilité : on peut jouer sans souris ni écran tactile)
  // Haut / gauche = vers le plus ancien, bas / droite = vers le plus récent.
  boardEl.addEventListener('keydown', (e) => {
    if (solved || loading || dragState) return;
    const card = e.target.closest('.card');
    if (!card || e.target !== card) return;

    const dir = (e.key === 'ArrowUp' || e.key === 'ArrowLeft') ? -1
      : (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : 0;
    if (!dir) return;
    e.preventDefault(); // empêche la page de défiler avec les flèches

    const from = order.findIndex((o) => o.id === card.dataset.id);
    const to = from + dir;
    if (to < 0 || to >= order.length) return; // déjà au début / à la fin

    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    layout(null);
  });

  // ============================================================
  // 10. VALIDATION
  // ============================================================
  // Le résultat s'affiche dans la barre du bas (statut), sans bannière séparée
  const showResult = (kind, message) => setStatus(message, kind);

  // Plus grand groupe de cartes déjà dans le bon ordre les unes par rapport aux
  // autres (plus longue suite croissante). Une carte posée trop loin ne fait
  // donc pas passer toutes les autres en rouge.
  // Exemple : ordre réel 1,2,3,4,5 et joueur 2,3,4,5,1 → seule la carte « 1 » est fausse.
  function longestOrderedSet(items) {
    const n = items.length;
    const len = new Array(n).fill(1);   // len[i] = longueur de la meilleure suite finissant en i
    const prev = new Array(n).fill(-1); // prev[i] = élément précédent dans cette suite
    let end = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) {
        if (timeOf(items[j]) < timeOf(items[i]) && len[j] + 1 > len[i]) {
          len[i] = len[j] + 1;
          prev[i] = j;
        }
      }
      if (len[i] > len[end]) end = i;
    }
    // On remonte la suite pour récupérer les identifiants des bonnes cartes
    const ids = new Set();
    for (let k = end; k !== -1; k = prev[k]) ids.add(items[k].id);
    return ids;
  }

  // Appelée au clic sur « Valider »
  function checkOrder() {
    if (solved || loading || !order.length) return;
    solved = true;
    validateBtn.disabled = true;
    store.set('current', null);

    const correct = order.slice().sort((a, b) => timeOf(a) - timeOf(b)); // l'ordre exact
    const inOrder = longestOrderedSet(order); // cartes bien placées entre elles

    // Colore chaque carte : vert si bien placée, rouge sinon
    let correctCount = 0;
    order.forEach((item) => {
      const ok = inOrder.has(item.id);
      if (ok) correctCount++;
      cardEls[item.id].classList.add(ok ? 'correct' : 'wrong');
      cardEls[item.id].classList.remove('settling', 'dragging');
      const link = cardEls[item.id].querySelector('a');
      if (link) link.tabIndex = 0; // les liens deviennent accessibles au clavier
    });

    boardEl.classList.add('solved'); // débloque les liens, cache les poignées (CSS)
    layout(null);                    // `solved` est vrai : les repères du rail s'allument

    const perfect = correctCount === CONFIG.CARDS;
    recordResult(perfect);

    if (perfect) {
      showResult('win', 'Parfait !');
    } else {
      showResult('lose', `${correctCount} sur ${CONFIG.CARDS}`);
    }

    // Après un court instant, les cartes se rangent dans le bon ordre
    // (immédiatement si c'était parfait, sinon on laisse voir les erreurs)
    reorderTimer = setTimeout(() => {
      order = correct;
      layout(null);
      Object.values(cardEls).forEach((el) => el.setAttribute('aria-setsize', order.length));
    }, perfect ? 0 : CONFIG.REORDER_DELAY);

    newGameBtn.focus({ preventScroll: true }); // le focus passe sur « Nouvelle partie »
  }

  // ============================================================
  // 11. NOUVELLE PARTIE
  // ============================================================

  // Verrouille / déverrouille l'interface pendant un chargement
  function setBusy(busy) {
    loading = busy;
    newGameBtn.disabled = busy;
    modeSelect.disabled = busy;
    if (busy) validateBtn.disabled = true;
  }

  // Lance une partie : remet à zéro, prend une partie de la réserve, la mélange, l'affiche.
  async function newGame() {
    if (loading) return; // évite de lancer deux chargements en même temps
    setBusy(true);

    // Partie abandonnée (cartes affichées mais jamais validées) : ça casse la série,
    // sinon on pourrait zapper les parties difficiles sans rien risquer.
    if (order.length && !solved) { store.set('current', null); recordResult(false); }

    // Remise à zéro de tout ce qui concerne la partie précédente
    solved = false;
    dragState = null;
    cancelAnimationFrame(rafId);
    clearTimeout(reorderTimer);
    settleTimers.forEach(clearTimeout);
    settleTimers = [];
    clearBoard();
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });

    const mode = modeSelect.value;
    store.set('mode', mode);

    // 1) Une partie est déjà prête dans la réserve : affichage instantané
    let events = resume;
    resume = null;
    if (!events) {
      events = reserve[mode].shift() || null;
      if (events) persistReserve();
    }

    // 2) Sinon, si une partie de cette difficulté est en cours de préparation,
    //    on l'attend plutôt que de refaire les mêmes requêtes.
    if (!events && inFlight && inFlight.mode === mode) {
      setStatus('Chargement…', 'loading');
      await inFlight.promise;
      events = reserve[mode].shift() || null;
      if (events) persistReserve();
    }

    // 3) Sinon on construit une partie maintenant.
    if (!events) {
      setStatus('Chargement…', 'loading');
      events = await buildGame(mode, (t) => setStatus(t, 'loading'));
    }

    if (!events) {
      setBusy(false);
      setStatus('Connexion impossible. Réessaie.', 'error');
      refill(); // on retentera de remplir la réserve
      return;
    }

    // On note les événements comme « déjà vus » pour ne pas les reproposer
    events.forEach((e) => played.add(eventKey(e)));
    let items = events.map((e, i) => ({
      id: `c${i}`,              // identifiant interne de la carte (c0, c1...)
      text: cleanText(e.text),
      year: e.year,
      when: e.when,
      label: e.label,
      url: deepLink(e.url, e),  // page de l'événement, ouverte au bon passage
      img: e.img || null        // image de la page Wikipédia (affichée en style alternatif)
    }));
    do { items = shuffle(items); } while (isSorted(items)); // jamais déjà dans le bon ordre
    order = items;

    render();
    store.set('current', events); // reprise à l'identique après un rechargement
    setBusy(false);
    validateBtn.disabled = false;
    const { theme } = events[0];
    const option = theme && modeSelect.querySelector(`option[value="${theme}"]`);
    if (option) setStatus(`Thème : ${option.textContent}`);
    else setStatus(); // efface « Chargement… »

    refill(); // on complète la réserve en arrière-plan
  }

  // ============================================================
  // 12. ÉVÉNEMENTS & DÉMARRAGE
  // ============================================================
  validateBtn.addEventListener('click', checkOrder);
  newGameBtn.addEventListener('click', newGame);

  // Changer de mode relance aussitôt une partie
  modeSelect.addEventListener('change', () => {
    newGame(); // charge tout de suite une partie du nouveau mode (newGame mémorise le choix)
  });

  // Au chargement : on restaure la dernière difficulté choisie (« random » par défaut)
  const savedMode = store.get('mode', 'random');
  modeSelect.value = MODES.includes(savedMode) ? savedMode : 'random';

  renderStats(); // affiche les stats sauvegardées
  // Partie non validée au dernier passage : on la reprend (recharger ne permet pas de zapper)
  const saved = store.get('current', null);
  if (Array.isArray(saved) && saved.length === CONFIG.CARDS && saved.every((e) => e && e.text && Number.isFinite(e.year))) resume = saved;
  newGame();     // lance la première partie (puis remplit la réserve)

  // ============================================================
  // 13. ACCÈS POUR LE MULTIJOUEUR (multi.js)
  // ============================================================
  // Ne touche ni à l'affichage ni aux stats solo
  async function detach() {
    while (loading) await new Promise((r) => setTimeout(r, 100));
    order = [];   // le solo ne repositionne plus le plateau
    cardEls = {};
  }

  async function nextRound() {
    await detach();
    const mode = modeSelect.value;
    let events = reserve[mode].shift();
    if (!events && inFlight && inFlight.mode === mode) {
      await inFlight.promise;
      events = reserve[mode].shift();
    }
    if (events) persistReserve();
    else events = await buildGame(mode);
    if (!events) return null;
    events.forEach((e) => played.add(eventKey(e)));
    refill();

    let items = events.map((e, i) => ({
      id: `c${i}`,
      text: cleanText(e.text),
      year: e.year,
      when: e.when,
      label: e.label || formatYear(e.year),
      url: deepLink(e.url, e),
      img: e.img || null
    }));
    do { items = shuffle(items); } while (isSorted(items));
    return items;
  }

  window.wikiTimeline = { detach, nextRound, longestOrderedSet, buildCard, upgradeImages };
})();
