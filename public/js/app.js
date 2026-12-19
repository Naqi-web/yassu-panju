/**
 * app.js — the Yassu Panju frontend.
 *
 * The browser never decides game results. It sends what the player wants
 * ("pick 3", "slap") to the server and draws whatever state comes back.
 * Server events used here are listed in the README (Phase 2 section).
 *
 * Sections:
 *   1. setup + helpers      4. lobby          7. slap & dodge
 *   2. loader / background  5. counting       8. finished screen
 *   3. home screen          6. chant anim.    9. socket events + render()
 */
(function () {
  /* ================= 1. setup + helpers ================= */
  const socket = io();
  const $ = (id) => document.getElementById(id);

  let me = null;            // my player id (my socket id)
  let state = null;         // latest room:state
  let config = { avatars: Object.keys(Art.labels), chantWords: ['Yassu', 'Panju', 'Har', 'Kabootar', 'Dolli'] };
  let avatar = localStorage.getItem('yp-avatar') || 'jalebi';
  let chantPlaying = false; // while true, render() leaves the ring alone
  let myPick = null;        // { round, fingers } so the chosen hand stays highlighted
  let lastTurnKey = null;   // which slap turn the stage is showing
  let prevPoints = {};      // for the "+100" bump animation
  let holdSlapUntil = 0;    // show the last slap result before the podium
  let holdTimer = null;

  /** Make an element with a class and plain text (text is never parsed as HTML). */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  /** An element holding one of our own SVG drawings (trusted, made in art.js). */
  function art(svg, cls) {
    const e = el('span', cls);
    e.innerHTML = svg;
    return e;
  }

  let toastTimer;
  function toast(msg, good = false) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('good', good);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  /** Emit an event; resolves with the server's reply and toasts any error. */
  function send(event, payload = {}) {
    return new Promise((resolve) => {
      socket.timeout(8000).emit(event, payload, (err, res) => {
        if (err) { toast('Server is not answering. Check your connection.'); return resolve({ ok: false }); }
        if (!res.ok) toast(res.error.message);
        resolve(res);
      });
    });
  }

  const player = (id) => (state && state.players.find((p) => p.id === id)) || null;
  const nameOf = (id) => (player(id) || {}).name || '?';
  const vibrate = (ms) => navigator.vibrate && navigator.vibrate(ms);

  function showScreen(name) {
    for (const s of ['home', 'lobby', 'game', 'finished']) $(`screen-${s}`).hidden = s !== name;
    const inMatch = name === 'game';
    $('sidebar').hidden = !inMatch;
    $('app').classList.toggle('in-match', inMatch);
  }

  /* ================= 2. loader + background ================= */
  $('loaderJalebi').innerHTML = Art.jalebi(84);
  function showLoader(text) {
    $('loaderText').textContent = text || 'Frying fresh jalebis...';
    $('loader').classList.remove('hide');
  }
  function hideLoader() { $('loader').classList.add('hide'); }

  (function fillBackground() {
    const foods = config.avatars;
    const count = window.innerWidth < 600 ? 12 : 22;
    for (let i = 0; i < count; i++) {
      const item = art(Art.food(foods[i % foods.length], 40 + Math.random() * 50), 'bg-item');
      item.style.left = `${Math.random() * 95}%`;
      item.style.top = `${Math.random() * 95}%`;
      item.style.setProperty('--dur', `${10 + Math.random() * 10}s`);
      item.style.setProperty('--r0', `${Math.random() * 60 - 30}deg`);
      item.style.setProperty('--r1', `${Math.random() * 60 - 30}deg`);
      item.style.animationDelay = `${-Math.random() * 10}s`;
      $('bg').appendChild(item);
    }
  })();

  /* ================= 3. home screen ================= */
  $('nameInput').value = localStorage.getItem('yp-name') || '';
  const params = new URLSearchParams(location.search);
  if (params.get('room')) $('codeInput').value = params.get('room').toUpperCase();

  let takenAvatars = [];
  function drawAvatarGrid() {
    const grid = $('avatarGrid');
    grid.replaceChildren();
    for (const a of config.avatars) {
      const b = el('button', 'avatar-btn');
      b.type = 'button';
      b.appendChild(art(Art.food(a, 44)));
      b.appendChild(el('span', '', Art.labels[a] || a));
      b.classList.toggle('selected', a === avatar);
      b.classList.toggle('taken', takenAvatars.includes(a));
      b.title = takenAvatars.includes(a) ? 'Someone in that room already has this one (you can still pick it)' : '';
      b.addEventListener('click', () => {
        avatar = a;
        localStorage.setItem('yp-avatar', a);
        drawAvatarGrid();
      });
      grid.appendChild(b);
    }
  }
  drawAvatarGrid();

  // When a full code is typed, peek at the room to grey out logos already used.
  $('codeInput').addEventListener('input', async (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    takenAvatars = [];
    if (e.target.value.length === 6) {
      try {
        const res = await fetch(`/api/rooms/${e.target.value}`);
        if (res.ok) {
          const info = await res.json();
          takenAvatars = info.takenAvatars || [];
          if (!info.joinable) toast(info.phase === 'LOBBY' ? 'That room is full' : 'That room is already playing');
        } else {
          toast('No room with that code');
        }
      } catch (_) { /* offline: the join itself will report it */ }
    }
    drawAvatarGrid();
  });

  function readName() {
    const name = $('nameInput').value.trim();
    if (!name) { toast('Enter your name first!'); $('nameInput').focus(); return null; }
    localStorage.setItem('yp-name', name);
    return name;
  }

  async function createOrJoin(event, payload) {
    showLoader(event === 'room:create' ? 'Creating your room...' : 'Joining the room...');
    const started = Date.now();
    const res = await send(event, payload);
    // keep the jalebi rolling for a moment so it doesn't just flash
    setTimeout(hideLoader, Math.max(0, 700 - (Date.now() - started)));
    if (res.ok) {
      me = res.playerId;
      saveSeat({ code: res.code, playerId: res.playerId, token: res.token });
      history.replaceState(null, '', `?room=${res.code}`);
      render(); // the first room:state can arrive before this reply
    }
  }
  $('createBtn').addEventListener('click', () => {
    const name = readName();
    if (name) createOrJoin('room:create', { name, avatar });
  });
  $('joinBtn').addEventListener('click', () => {
    const name = readName();
    const code = $('codeInput').value.trim();
    if (!name) return;
    if (code.length !== 6) { toast('Room code has 6 letters'); return; }
    createOrJoin('room:join', { code, name, avatar });
  });
  $('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });

  /* Seat saved per tab, so a refresh or a dropped phone connection can rejoin. */
  function saveSeat(seat) { sessionStorage.setItem('yp-seat', JSON.stringify(seat)); }
  function loadSeat() { try { return JSON.parse(sessionStorage.getItem('yp-seat')); } catch (_) { return null; } }
  function clearSeat() { sessionStorage.removeItem('yp-seat'); }

  /* ================= 4. lobby ================= */
  function inviteLink() { return `${location.origin}/?room=${state.code}`; }
  $('copyBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(inviteLink()); toast('Link copied!', true); }
    catch (_) { prompt('Copy this link', inviteLink()); }
  });
  $('shareBtn').addEventListener('click', async () => {
    const text = `Come play Yassu Panju with me! Room code: ${state.code}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Yassu Panju', text, url: inviteLink() }); } catch (_) { /* cancelled */ }
    } else {
      try { await navigator.clipboard.writeText(`${text}\n${inviteLink()}`); toast('Invite copied!', true); }
      catch (_) { prompt('Copy this invite', inviteLink()); }
    }
  });
  $('readyBtn').addEventListener('click', () => {
    const mine = player(me);
    send('player:ready', { ready: !(mine && mine.ready) });
  });
  $('startBtn').addEventListener('click', () => send('game:start'));
  for (const b of document.querySelectorAll('.leave-btn')) {
    b.addEventListener('click', async () => {
      await send('room:leave');
      clearSeat();
      location.href = '/';
    });
  }

  function renderLobby() {
    $('roomCode').textContent = state.code;
    $('playerCount').textContent = `(${state.players.length}/5)`;
    const list = $('seatList');
    list.replaceChildren();
    for (let i = 0; i < 5; i++) {
      const p = state.players[i];
      const li = el('li', 'seat' + (p ? '' : ' empty'));
      if (p) {
        li.appendChild(art(Art.food(p.avatar, 46)));
        const who = el('div');
        who.appendChild(el('div', 'who', p.name + (p.id === me ? ' (you)' : '') + (p.id === state.hostId ? ' 👑' : '')));
        who.appendChild(el('div', 'word', `Seat ${i + 1} · ${config.chantWords[i]}`));
        li.appendChild(who);
        li.appendChild(!p.connected
          ? el('span', 'badge wait', 'Reconnecting...')
          : el('span', 'badge ' + (p.ready ? 'ready' : 'wait'), p.ready ? 'Ready!' : 'Waiting'));
      } else {
        li.appendChild(el('span', '', '🪑'));
        li.appendChild(el('div', 'word', `Seat ${i + 1} · ${config.chantWords[i]} · empty`));
        li.appendChild(el('span'));
      }
      list.appendChild(li);
    }
    const mine = player(me) || {};
    const isHost = state.hostId === me;
    const allReady = state.players.length >= 2 && state.players.every((p) => p.ready);
    $('readyBtn').textContent = mine.ready ? 'Not ready' : "I'm ready!";
    $('readyBtn').className = 'btn btn-lg ' + (mine.ready ? 'btn-ghost' : 'btn-green');
    $('startBtn').hidden = !isHost;
    $('startBtn').disabled = !allReady;
    $('lobbyHint').textContent = state.players.length < 2
      ? 'Share the code! You need at least 2 players.'
      : !allReady ? 'Waiting for everyone to press ready...'
      : isHost ? 'Everyone is ready! Press start.' : `Waiting for ${nameOf(state.hostId)} to start...`;
  }

  /* ================= 5. counting ================= */
  // Hand buttons 1..5
  for (let n = 1; n <= 5; n++) {
    const b = el('button', 'hand-btn');
    b.type = 'button';
    b.dataset.n = n;
    b.appendChild(art(Art.hand(n, { size: 54 })));
    b.appendChild(el('span', 'num', String(n)));
    b.addEventListener('click', async () => {
      const round = state.roundNumber;
      const res = await send('round:pick', { fingers: n });
      if (res.ok) { myPick = { round, fingers: n }; vibrate(15); renderPickButtons(); }
    });
    $('handButtons').appendChild(b);
  }

  // Ring nodes: 5 positions around a circle, Yassu at the top, clockwise.
  const nodeEls = {};
  config.chantWords.forEach((word, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const node = el('div', 'word-node');
    node.style.left = `${50 + 40 * Math.cos(a)}%`;
    node.style.top = `${50 + 40 * Math.sin(a)}%`;
    $('ring').appendChild(node);
    nodeEls[word] = node;
  });

  function renderRing() {
    for (const slot of state.ring) {
      const node = nodeEls[slot.word];
      const p = player(slot.playerId);
      node.className = 'word-node' + (p ? '' : ' vacant') + (p && p.id === me ? ' me' : '')
        + (p && p.hasPicked ? ' picked' : '');
      node.replaceChildren(
        art(p ? Art.food(p.avatar, 34) : '<svg width="34" height="34"></svg>'),
        el('span', 'w', slot.word),
        el('span', 'n', p ? p.name + (p.connected ? '' : ' 📵') : 'empty'),
      );
    }
  }

  function renderPickButtons() {
    const mine = player(me) || {};
    const open = state.phase === 'COUNTING' && mine.active && !chantPlaying && pickOpensAt <= Date.now();
    $('pickPanel').hidden = !(state.phase === 'COUNTING' && mine.active);
    for (const b of $('handButtons').children) {
      b.disabled = !open;
      b.classList.toggle('selected', !!myPick && myPick.round === state.roundNumber && myPick.fingers === Number(b.dataset.n));
    }
    $('pickLabel').textContent = (myPick && myPick.round === state.roundNumber) || mine.hasPicked
      ? 'Picked! You can still change it.'
      : 'How many fingers?';
  }

  // Countdown timer drawn every animation frame
  let pickDeadline = 0;
  let pickOpensAt = 0;
  let pickTotal = 10000;
  function tick() {
    requestAnimationFrame(tick);
    if (!state || state.phase !== 'COUNTING' || chantPlaying) return;
    const now = Date.now();
    const left = Math.max(0, pickDeadline - now);
    const frac = now < pickOpensAt ? 1 : Math.min(1, left / pickTotal);
    const arc = $('timerArc');
    arc.style.strokeDashoffset = String(276.5 * (1 - frac));
    arc.classList.toggle('low', left < 3000);
    const c = $('centerText');
    c.classList.remove('chant');
    c.textContent = '';
    if (now < pickOpensAt) {
      c.appendChild(document.createTextNode('Ready?'));
      c.appendChild(el('small', '', 'next round'));
    } else {
      c.appendChild(document.createTextNode(String(Math.ceil(left / 1000))));
      c.appendChild(el('small', '', 'seconds'));
    }
    if (now >= pickOpensAt && $('handButtons').firstChild.disabled && (player(me) || {}).active) renderPickButtons();
  }
  requestAnimationFrame(tick);

  /* ================= 6. chant animation ================= */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function playChant(r) {
    chantPlaying = true;
    renderPickButtons();
    $('gameTitle').textContent = `Round ${r.round}`;
    $('gameSub').textContent = 'Show your hands!';
    $('timerArc').style.strokeDashoffset = '0';

    // 1. Everyone's hand pops up
    const row = $('revealRow');
    row.replaceChildren();
    r.picks.forEach((p, i) => {
      const h = el('div', 'reveal-hand');
      h.style.animationDelay = `${i * 90}ms`;
      h.appendChild(art(Art.hand(p.fingers, { size: 40 })));
      h.appendChild(el('b', '', String(p.fingers)));
      h.appendChild(el('span', '', p.name + (r.autoPicked.includes(p.playerId) ? ' 🎲' : '')));
      row.appendChild(h);
    });
    const c = $('centerText');
    c.replaceChildren(document.createTextNode(String(r.total)), el('small', '', 'total'));
    await sleep(1000);

    // 2. Hop around the ring, one word per finger
    const step = Math.max(80, Math.min(400, 1900 / r.sequence.length));
    for (let i = 0; i < r.sequence.length; i++) {
      const word = r.sequence[i];
      Object.values(nodeEls).forEach((n) => n.classList.remove('hop'));
      nodeEls[word].classList.add('hop');
      c.classList.remove('chant'); void c.offsetWidth; c.classList.add('chant');
      c.replaceChildren(document.createTextNode(word), el('small', '', `${i + 1} / ${r.total}`));
      await sleep(step);
    }

    // 3. Land on the losing word
    const last = nodeEls[r.word];
    last.classList.remove('hop');
    if (r.eliminatedId) {
      last.classList.add('loser');
      c.replaceChildren(document.createTextNode('OUT!'), el('small', '', nameOf(r.eliminatedId)));
      $('gameSub').textContent = r.eliminatedId === me ? 'Oh no, you are out! Your slap turn comes later 😈' : `${nameOf(r.eliminatedId)} is out!`;
      if (r.eliminatedId === me) vibrate([60, 40, 60]);
    } else {
      last.classList.add('safe-hit');
      c.replaceChildren(document.createTextNode('Safe!'), el('small', '', `nobody holds ${r.word}`));
      $('gameSub').textContent = `${r.word} is empty, pick again!`;
    }
    // Whole animation is about 1 + 1.9 + 1.5 s, inside the server's 4.5 s pause.
    await sleep(1500);

    row.replaceChildren();
    Object.values(nodeEls).forEach((n) => n.classList.remove('hop', 'loser', 'safe-hit'));
    chantPlaying = false;
    render();
  }

  /* ================= 7. slap & dodge ================= */
  const slapperHandEl = $('slapperHand');
  const dodgerHandEl = $('dodgerHand');
  slapperHandEl.innerHTML = Art.hand(5, { size: 130, bangle: '#2563eb' });
  dodgerHandEl.innerHTML = Art.hand(5, { size: 130 });

  /*
   * How a slap turn plays out (works the same on every device):
   *
   *  1. slap:turn  -> the swing animation is PRELOADED with the exact length
   *                   of this turn's window (400-600 ms), but not started.
   *  2. slap:swing -> just a signal. Each device starts the preloaded swing
   *                   the moment the signal arrives. Screens may start a few
   *                   ms apart, but every one plays the same timespan.
   *  3. The Dodger's device times the reaction itself (performance.now(),
   *     from when ITS swing started to the tap) and sends that number. So
   *     Wi-Fi delay never eats into the Dodger's time.
   *  4. If the hand lands before a pull, the Dodger's device reports it.
   *
   * Tapping before the swing is a FLINCH: the hand jerks, nothing is sent,
   * and taps are ignored for a short moment (so spamming doesn't work).
   *
   * Movement uses the Web Animations API on transform only, so the browser
   * runs it on the GPU at full frame rate.
   */
  const HOVER = 'translateX(-50%) translateY(0px) rotate(180deg)';
  const LAND = 'translateX(-50%) translateY(118px) rotate(180deg)';
  const REST = 'translateX(-50%)';
  const AWAY = 'translateX(120%) translateY(10px) rotate(25deg)';
  const FLINCH_LOCK_MS = 500;
  const SWING_EASING = 'cubic-bezier(.3, .15, .75, .55)'; // moves at once, speeds up at the end

  let swingAnim = null;     // preloaded, started on the signal
  let swingStartedAt = 0;   // performance.now() when THIS device started the swing
  let swingMs = 500;
  let pullAnim = null;
  let dodgerDone = false;   // this turn's pull/landing already reported
  let flinchUntil = 0;
  let nextTurnMs = 500;     // from slap:turn, used to preload

  function prepareSwing(durationMs) {
    swingMs = durationMs;
    // Built now, played later: new Animation() does not start until play().
    const effect = new KeyframeEffect(slapperHandEl, [{ transform: HOVER }, { transform: LAND }],
      { duration: durationMs, easing: SWING_EASING, fill: 'forwards' });
    swingAnim = new Animation(effect, document.timeline);
    swingAnim.onfinish = onSwingLanded;
    swingStartedAt = 0;
  }

  function playSwing() {
    if (!swingAnim) prepareSwing(swingMs);
    if (swingStartedAt) return; // already coming down
    swingStartedAt = performance.now();
    slapperHandEl.classList.remove('ready');
    swingAnim.play();
  }

  function onSwingLanded() {
    if (!pullAnim) shakeTable();
    // Dodger didn't pull in time on this device: say so straight away.
    if (state && state.dodgerId === me && !dodgerDone) {
      dodgerDone = true;
      send('slap:landed');
      $('actionBtn').hidden = true;
    }
  }

  /** Slam down fast from wherever it is (when the server already knows it's a hit). */
  function slamNow() {
    if (swingAnim && swingAnim.playState === 'finished') return;
    if (swingAnim && swingStartedAt) { swingAnim.playbackRate = 6; return; }
    playSwing();
    swingAnim.playbackRate = 6;
  }

  function pullAway() {
    if (pullAnim) return;
    pullAnim = dodgerHandEl.animate([{ transform: REST }, { transform: AWAY }],
      { duration: 130, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'forwards' });
  }

  function flinch() {
    dodgerHandEl.animate(
      [{ transform: REST }, { transform: 'translateX(-10%) translateY(16px) rotate(8deg)' }, { transform: REST }],
      { duration: 260, easing: 'ease-out' },
    );
  }

  function shakeTable() {
    document.querySelector('.table').animate(
      [{ transform: 'none' }, { transform: 'translate(-7px, 4px)' }, { transform: 'translate(6px, -4px)' }, { transform: 'translate(-3px, 2px)' }, { transform: 'none' }],
      { duration: 320, easing: 'ease-out' },
    );
  }

  function resetHands() {
    if (swingAnim) swingAnim.cancel();
    if (pullAnim) pullAnim.cancel();
    swingAnim = pullAnim = null;
    swingStartedAt = 0;
    dodgerDone = false;
    flinchUntil = 0;
    slapperHandEl.className = 'slapper-hand';
    dodgerHandEl.className = 'dodger-hand';
    $('impact').className = 'impact';
    $('actionBtn').classList.remove('flash');
  }

  function boom(text) {
    const imp = $('impact');
    imp.textContent = text;
    imp.className = 'impact';
    void imp.offsetWidth;
    imp.classList.add('show');
  }

  function renderSlap() {
    const turn = state.slapTurn;
    const isDodger = state.dodgerId === me;
    const isSlapper = turn && turn.slapperId === me;

    $('gameTitle').textContent = 'Slap & Dodge!';
    $('gameSub').textContent = `Dodger: ${nameOf(state.dodgerId)}`;

    // queue chips: current slapper first, then who is waiting
    const q = $('slapQueue');
    q.replaceChildren();
    const order = (turn ? [turn.slapperId] : []).concat(state.slapQueue);
    order.forEach((id, i) => {
      const p = player(id);
      if (!p) return;
      const chip = el('span', 'chip' + (turn && i === 0 ? ' now' : ''));
      chip.appendChild(art(Art.food(p.avatar, 20)));
      chip.appendChild(document.createTextNode(p.name));
      q.appendChild(chip);
    });

    const key = turn ? `${turn.slapperId}:${turn.startedAt}` : null;
    if (key !== lastTurnKey) {
      lastTurnKey = key;
      if (turn) {
        resetHands();
        prepareSwing(nextTurnMs);
        slapperHandEl.classList.add('ready');
        $('slapInfo').textContent = isSlapper ? 'Your turn! Slap whenever you want 😏'
          : isDodger ? `${nameOf(turn.slapperId)} is coming for you... pull when they swing!`
          : `${nameOf(turn.slapperId)} is lining up a slap...`;
      } else if (!state.slapResults.length) {
        resetHands();
        $('slapInfo').textContent = isDodger ? 'You are the Dodger! Get ready to pull away 👀'
          : `${nameOf(state.dodgerId)} is the Dodger! Get ready...`;
      }
    }

    const btn = $('actionBtn');
    if (turn && isSlapper) {
      btn.hidden = false; btn.textContent = 'SLAP! 👋'; btn.className = 'btn btn-action';
    } else if (turn && isDodger && !dodgerDone) {
      btn.hidden = false; btn.textContent = 'PULL! ✋';
      btn.className = 'btn btn-action pull' + (swingStartedAt ? ' flash' : '');
    } else {
      btn.hidden = true;
    }
    $('keyHint').hidden = btn.hidden;
  }

  function fireAction() {
    const turn = state && state.slapTurn;
    if (!turn) return;
    if (turn.slapperId === me) {
      if ($('actionBtn').hidden) return;
      send('slap:hit');
      playSwing(); // start right away on my own screen
      $('actionBtn').hidden = true;
    } else if (state.dodgerId === me) {
      if (dodgerDone) return;
      const now = performance.now();
      if (!swingStartedAt) {
        // Too early: flinch. Nothing is sent, but taps pause briefly.
        if (now < flinchUntil) return;
        flinchUntil = now + FLINCH_LOCK_MS;
        flinch();
        vibrate(20);
        $('slapInfo').textContent = 'Flinched! Wait for the swing... 😬';
        return;
      }
      if (now < flinchUntil) return; // still shaking from a flinch
      dodgerDone = true;
      const reactionMs = Math.round(now - swingStartedAt);
      send('slap:pull', { reactionMs }); // send first: the server judges this number
      pullAway();
      $('actionBtn').hidden = true;
    }
  }
  // The whole table is a tap target too, so a slightly-off tap still counts.
  document.querySelector('.table').addEventListener('pointerdown', (e) => { e.preventDefault(); fireAction(); });
  // pointerdown fires the moment a finger touches the screen. "click" waits
  // for the finger to lift, which adds 50-150 ms on phones.
  $('actionBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); fireAction(); });
  $('actionBtn').addEventListener('click', fireAction); // keyboard / screen readers
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.repeat && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      fireAction();
    }
  });

  /* ================= 8. finished ================= */
  let confettiDone = 0;
  function renderFinished() {
    const board = state.scoreboard;
    const podium = $('podium');
    podium.replaceChildren();
    board.slice(0, 3).forEach((r, i) => {
      const p = player(r.id) || {};
      const step = el('div', `step p${i + 1}`);
      step.appendChild(art(Art.food(p.avatar, i === 0 ? 64 : 50)));
      step.appendChild(el('div', 'pname', r.name));
      step.appendChild(el('div', 'ppts', `${r.points} pts`));
      step.appendChild(el('div', 'block', ['🥇', '🥈', '🥉'][i]));
      podium.appendChild(step);
    });
    fillBoard($('finalBoard'), board);
    const isHost = state.hostId === me;
    $('rematchBtn').hidden = !isHost;
    $('rematchHint').textContent = isHost ? 'One more round?' : `Waiting for ${nameOf(state.hostId)} to start a rematch...`;
    if (confettiDone !== state.matchNumber) { confettiDone = state.matchNumber; jalebiRain(); }
  }
  $('rematchBtn').addEventListener('click', () => send('game:rematch'));

  function jalebiRain() {
    for (let i = 0; i < 26; i++) {
      const f = art(Art.food(config.avatars[i % config.avatars.length], 26 + Math.random() * 26), 'confetti');
      f.style.left = `${Math.random() * 100}vw`;
      f.style.setProperty('--d', `${2.4 + Math.random() * 2}s`);
      f.style.setProperty('--rot', `${Math.random() * 900 - 450}deg`);
      f.style.animationDelay = `${Math.random() * 1.2}s`;
      document.body.appendChild(f);
      setTimeout(() => f.remove(), 5000);
    }
  }

  /* ================= scoreboard + log ================= */
  function fillBoard(list, board) {
    list.replaceChildren();
    for (const r of board) {
      const p = player(r.id) || {};
      const li = el('li');
      li.appendChild(el('span', 'rank', `#${r.rank}`));
      li.appendChild(art(Art.food(p.avatar, 28)));
      li.appendChild(el('span', '', r.name + (r.id === me ? ' (you)' : '')));
      const pts = el('span', 'pts', String(r.points));
      if (prevPoints[r.id] !== undefined && r.points > prevPoints[r.id]) pts.classList.add('bump');
      li.appendChild(pts);
      list.appendChild(li);
    }
  }
  function renderSidebar() {
    fillBoard($('scoreboard'), state.scoreboard);
    const log = $('log');
    log.replaceChildren(...state.log.map((e) => el('li', '', e.text)));
  }

  /* ================= 9. socket events + render ================= */
  function render() {
    document.body.classList.remove('slap-mode');
    if (!state || !me) return showScreen('home');
    switch (state.phase) {
      case 'LOBBY':
        showScreen('lobby');
        renderLobby();
        lastTurnKey = null;
        break;
      case 'COUNTING':
        showScreen('game');
        $('counting').hidden = false;
        $('slapStage').hidden = true;
        if (!chantPlaying) {
          $('gameTitle').textContent = `Round ${state.roundNumber}`;
          const mine = player(me) || {};
          $('gameSub').textContent = mine.active ? 'Choose your fingers before the timer ends' : 'You are out. Watch and wait for your slap turn!';
          renderRing();
        }
        renderPickButtons();
        renderSidebar();
        break;
      case 'SLAP':
        showScreen('game');
        document.body.classList.add('slap-mode'); // pauses the floating background
        if (chantPlaying) break; // let the last chant finish first
        $('counting').hidden = true;
        $('slapStage').hidden = false;
        renderSlap();
        renderSidebar();
        break;
      case 'FINISHED':
        if (chantPlaying) break;
        // Keep the last slap on screen for a moment before the podium.
        if (Date.now() < holdSlapUntil) {
          clearTimeout(holdTimer);
          holdTimer = setTimeout(render, holdSlapUntil - Date.now());
          renderSidebar(); // scores update straight away
          break;
        }
        showScreen('finished');
        renderFinished();
        break;
    }
    for (const r of state.scoreboard) prevPoints[r.id] = r.points;
  }

  socket.on('room:state', (s) => {
    state = s;
    if (s.phase === 'COUNTING') {
      const now = Date.now();
      pickOpensAt = now + (s.picksOpenInMs || 0);
      pickDeadline = now + (s.picksOpenInMs || 0) + s.pickMsLeft;
      pickTotal = Math.max(pickTotal, s.pickMsLeft) || 10000;
    }
    render();
  });

  socket.on('round:result', (r) => { playChant(r); });

  socket.on('yp:ping', (ack) => ack && ack()); // lets the server measure our delay

  socket.on('slap:turn', ({ durationMs }) => { nextTurnMs = durationMs || 500; });

  socket.on('slap:swing', ({ slapperId, durationMs }) => {
    if (durationMs && !swingStartedAt && durationMs !== swingMs) prepareSwing(durationMs);
    playSwing();
    if (state && state.dodgerId === me) {
      $('actionBtn').classList.add('flash');
      $('slapInfo').textContent = 'HERE IT COMES! PULL! 😱';
      vibrate(30);
    } else if (slapperId !== me) {
      $('slapInfo').textContent = `${nameOf(slapperId)} swings!`;
    }
  });

  socket.on('slap:result', (r) => {
    holdSlapUntil = Date.now() + 2200;
    $('actionBtn').hidden = true;
    $('keyHint').hidden = true;
    if (r.outcome === 'HIT') {
      if (r.reason === 'pulled-early') pullAway();
      slamNow();
      boom('THAPP!');
      shakeTable();
      if (r.dodgerId === me) vibrate(200);
      const why = r.reason === 'pulled-early' ? `${nameOf(r.dodgerId)} flinched too early!`
        : r.reason === 'no-pull' ? `${nameOf(r.dodgerId)} froze!`
        : `${nameOf(r.dodgerId)} was too slow (${r.reactionMs} ms)!`;
      $('slapInfo').textContent = `${why} +100 ${nameOf(r.slapperId)}`;
    } else {
      pullAway();
      if (r.reason === 'dodged') { playSwing(); boom('WHOOSH!'); }
      else boom('Too scared?');
      $('slapInfo').textContent = r.reason === 'no-slap'
        ? `${nameOf(r.slapperId)} didn't slap in time! +100 ${nameOf(r.dodgerId)}`
        : `${nameOf(r.dodgerId)} dodged in ${r.reactionMs} ms! +100`;
    }
  });

  socket.on('match:over', () => { /* the FINISHED room:state draws the podium */ });

  // On every (re)connect: if this tab has a saved seat, try to take it back.
  let everConnected = false;
  socket.on('connect', async () => {
    const seat = loadSeat();
    if (seat) {
      showLoader('Rejoining your room...');
      const res = await new Promise((r) => socket.emit('room:rejoin', seat, r));
      if (res && res.ok) {
        me = res.playerId;
        render();
      } else {
        clearSeat();
        me = null; state = null;
        $('codeInput').value = seat.code;
        render();
        toast('Your seat was given up. Join again with the code.');
      }
      if (configLoaded) hideLoader();
    } else if (everConnected || configLoaded) {
      hideLoader();
    }
    everConnected = true;
  });
  socket.on('disconnect', () => { if (me) showLoader('Connection lost... reconnecting'); });

  // The jalebi rolls for at least 1.2 s so it doesn't just flash.
  let configLoaded = false;
  const loadStarted = Date.now();
  fetch('/api/config').then((r) => r.json()).then((c) => {
    config = c;
    drawAvatarGrid();
  }).catch(() => {}).finally(() => {
    setTimeout(() => {
      configLoaded = true;
      if (socket.connected) hideLoader(); // otherwise the connect handler hides it
    }, Math.max(0, 1200 - (Date.now() - loadStarted)));
  });
  showScreen('home');
})();
