/* Phase 2 test client: talks to the server over Socket.IO and redraws on every state. */
const socket = io();
const $ = (id) => document.getElementById(id);

let me = null;        // my player id (= my socket id)
let state = null;     // latest room:state from the server
let avatar = null;    // chosen logo
let config = null;

const emoji = { jalebi: '🌀', samosa: '🥟', lassi: '🥛', ladoo: '🟠', chai: '☕', paratha: '🫓', golgappa: '🔵', kulfi: '🍦' };

/* ---------- helpers ---------- */
function showError(msg) {
  $('error').textContent = msg;
  $('error').hidden = !msg;
  if (msg) setTimeout(() => { $('error').hidden = true; }, 4000);
}
// Send an event and show the server's error message if it says no.
function send(event, payload = {}) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => {
      if (!res.ok) showError(res.error.message);
      resolve(res);
    });
  });
}
const nameOf = (id) => (state.players.find((p) => p.id === id) || {}).name || '?';

/* ---------- home screen ---------- */
fetch('/api/config').then((r) => r.json()).then((c) => {
  config = c;
  avatar = c.avatars[0];
  for (const a of c.avatars) {
    const b = document.createElement('button');
    b.textContent = `${emoji[a] || ''} ${a}`;
    b.dataset.avatar = a;
    b.addEventListener('click', () => { avatar = a; drawAvatars(); });
    $('avatars').appendChild(b);
  }
  drawAvatars();
});
function drawAvatars() {
  for (const b of $('avatars').children) b.classList.toggle('selected', b.dataset.avatar === avatar);
}

// Invite links look like /?room=AB12CD
const params = new URLSearchParams(location.search);
if (params.get('room')) $('codeInput').value = params.get('room').toUpperCase();

$('createBtn').addEventListener('click', async () => {
  const res = await send('room:create', { name: $('name').value, avatar });
  if (res.ok) enterRoom(res);
});
$('joinBtn').addEventListener('click', async () => {
  const res = await send('room:join', { code: $('codeInput').value, name: $('name').value, avatar });
  if (res.ok) enterRoom(res);
});
function enterRoom(res) {
  me = res.playerId;
  $('home').hidden = true;
  $('room').hidden = false;
  history.replaceState(null, '', `?room=${res.code}`);
}

/* ---------- room controls ---------- */
$('copyBtn').addEventListener('click', () => {
  const link = `${location.origin}/?room=${state.code}`;
  navigator.clipboard?.writeText(link).then(() => showError('Invite link copied!'), () => prompt('Copy this link', link));
});
$('leaveBtn').addEventListener('click', async () => {
  await send('room:leave');
  location.href = '/';
});
$('readyBtn').addEventListener('click', () => {
  const mine = state.players.find((p) => p.id === me);
  send('player:ready', { ready: !mine.ready });
});
$('startBtn').addEventListener('click', () => send('game:start'));
$('rematchBtn').addEventListener('click', () => send('game:rematch'));
$('slapBtn').addEventListener('click', () => send('slap:hit'));
$('pullBtn').addEventListener('click', () => send('slap:pull'));

for (let n = 1; n <= 5; n++) {
  const b = document.createElement('button');
  b.textContent = '✋'.repeat(1) + ' ' + n;
  b.addEventListener('click', async () => {
    const res = await send('round:pick', { fingers: n });
    if (res.ok) {
      for (const x of $('fingerBtns').children) x.classList.remove('selected');
      b.classList.add('selected');
    }
  });
  $('fingerBtns').appendChild(b);
}

/* ---------- server events ---------- */
socket.on('room:state', (s) => {
  const newRound = !state || s.roundNumber !== state.roundNumber || s.phase !== state.phase;
  state = s;
  if (newRound) for (const x of $('fingerBtns').children) x.classList.remove('selected');
  draw();
});

socket.on('round:result', (r) => {
  const picks = r.picks.map((p) => `${p.name} ${p.fingers}${r.autoPicked.includes(p.playerId) ? '*' : ''}`).join(', ');
  $('lastRound').textContent = `Round ${r.round}: ${picks} = ${r.total}. ${r.sequence.join(' › ')}. `
    + (r.eliminatedId ? `${nameOf(r.eliminatedId)} is OUT!` : `Nobody holds ${r.word}, pick again.`);
});

socket.on('slap:turn', (t) => {
  $('slapInfo').textContent = t.slapperId === me ? 'Your turn: SLAP when you want!'
    : t.dodgerId === me ? `${nameOf(t.slapperId)} is about to slap. Pull away when they swing!`
    : `${nameOf(t.slapperId)} is lining up a slap...`;
});
socket.on('slap:swing', () => { if (state.dodgerId === me) $('slapInfo').textContent = 'SWING! PULL NOW!'; });
socket.on('slap:result', (r) => {
  $('slapInfo').textContent = r.outcome === 'HIT'
    ? `${nameOf(r.slapperId)} slapped ${nameOf(r.dodgerId)}! (${r.reason})`
    : `${nameOf(r.dodgerId)} dodged ${nameOf(r.slapperId)}! (${r.reason})`;
});
socket.on('disconnect', () => showError('Lost connection to the server'));

/* ---------- countdown ---------- */
let deadline = null;
setInterval(() => {
  if (!deadline) { $('timer').textContent = ''; return; }
  const left = Math.max(0, deadline - Date.now());
  $('timer').textContent = `${Math.ceil(left / 1000)} s`;
}, 200);

/* ---------- draw everything from state ---------- */
function draw() {
  const s = state;
  const mine = s.players.find((p) => p.id === me) || {};
  const isHost = s.hostId === me;
  $('code').textContent = s.code;

  const phaseText = {
    LOBBY: `Lobby: ${s.players.length}/5 players. Everyone presses ready, then the host starts.`,
    COUNTING: `Round ${s.roundNumber}: pick 1 to 5 fingers.`,
    SLAP: `Slap & Dodge! Dodger: ${nameOf(s.dodgerId)}`,
    FINISHED: 'Match over!',
  }[s.phase];
  $('phase').textContent = phaseText;

  $('players').innerHTML = '';
  for (const p of s.players) {
    const li = document.createElement('li');
    const bits = [`${emoji[p.avatar] || ''} ${p.name}`];
    if (p.id === s.hostId) bits.push('(host)');
    if (p.id === me) bits.push('(you)');
    if (p.word) bits.push(`: ${p.word}`);
    if (s.phase === 'LOBBY') bits.push(p.ready ? '✅ ready' : '⏳');
    if (s.phase === 'COUNTING' && p.active) bits.push(p.hasPicked ? '✅ picked' : '🤔');
    if (s.phase === 'SLAP' && p.id === s.dodgerId) bits.push('🛡️ Dodger');
    if (!p.connected) bits.push('(left)');
    li.textContent = bits.join(' ');
    if (s.phase !== 'LOBBY' && !p.active && p.id !== s.dodgerId) li.classList.add('out');
    $('players').appendChild(li);
  }

  $('lobbyControls').hidden = s.phase !== 'LOBBY';
  $('readyBtn').textContent = mine.ready ? 'Not ready' : "I'm ready";
  $('startBtn').hidden = !isHost;
  $('startBtn').disabled = !(s.players.length >= 2 && s.players.every((p) => p.ready));

  $('pickControls').hidden = !(s.phase === 'COUNTING' && mine.active);
  deadline = s.phase === 'COUNTING' ? Date.now() + s.pickMsLeft + (s.picksOpenInMs || 0) : null;

  const turn = s.slapTurn;
  $('slapControls').hidden = s.phase !== 'SLAP';
  $('slapBtn').hidden = !(turn && turn.slapperId === me);
  $('pullBtn').hidden = !(turn && s.dodgerId === me);

  $('finishedControls').hidden = s.phase !== 'FINISHED';
  $('rematchBtn').hidden = !isHost;

  $('scoreboard').innerHTML = '';
  for (const r of s.scoreboard) {
    const li = document.createElement('li');
    li.textContent = `${r.name}: ${r.points}`;
    $('scoreboard').appendChild(li);
  }
  $('log').innerHTML = '';
  for (const e of s.log) {
    const li = document.createElement('li');
    li.textContent = e.text;
    $('log').appendChild(li);
  }
}
