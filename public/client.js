const $ = id => document.getElementById(id);

const SYMBOLS = { diamonds: '♦', hearts: '♥', spades: '♠', clubs: '♣' };
const RED_SUITS = ['diamonds', 'hearts'];

let socket;
let session = JSON.parse(localStorage.getItem('chkoba-session') || 'null');

// ---------- connection ----------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${proto}://${location.host}`);

  socket.addEventListener('open', () => {
    // after a refresh or a dropped connection, reclaim our seat
    if (session) send({ type: 'join_room', code: session.code, token: session.token });
  });

  socket.addEventListener('message', e => handle(JSON.parse(e.data)));

  socket.addEventListener('close', () => {
    $('lobby-msg').textContent = 'Disconnected. Retrying...';
    $('status').textContent = 'Disconnected. Retrying...';
    setTimeout(connect, 2000);
  });
}

function send(obj) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(obj));
}

// ---------- messages from the server ----------
function handle(msg) {
  if (msg.type === 'joined') {
    session = { code: msg.code, token: msg.token };
    localStorage.setItem('chkoba-session', JSON.stringify(session));
    $('lobby').hidden = true;
    $('game').hidden = false;
  } else if (msg.type === 'state') {
    render(msg.view);
  } else if (msg.type === 'error') {
    if (msg.message === 'Room not found') {
      session = null;
      localStorage.removeItem('chkoba-session');
    }
    if ($('game').hidden) $('lobby-msg').textContent = msg.message;
    else showToast(msg.message);
  } else if (msg.type === 'left') {
    session = null;
    localStorage.removeItem('chkoba-session');
    summaryDialog.close();
    resetSelection();
    view = null;
    lastSeenSeq = undefined;
    $('last-move').textContent = '';
    $('game').hidden = true;
    $('lobby').hidden = false;
    $('lobby-msg').textContent = '';
  }
}

// ---------- lobby buttons ----------
$('create-btn').addEventListener('click', () => send({ type: 'create_room' }));

$('join-btn').addEventListener('click', () => {
  const code = $('code-input').value.trim().toUpperCase();
  if (code.length !== 4) {
    $('lobby-msg').textContent = 'Enter the 4-letter code';
    return;
  }
  const token = session && session.code === code ? session.token : undefined;
  send({ type: 'join_room', code, token });
});

const leaveDialog = $('leave-dialog');

$('leave-btn').addEventListener('click', () => leaveDialog.showModal());
$('leave-cancel').addEventListener('click', () => leaveDialog.close());
$('leave-confirm').addEventListener('click', () => {
  leaveDialog.close();
  send({ type: 'leave_room' });
});


// ---------- selection state ----------
let view = null;            // the last state the server sent
let selectedCardId = null;  // the hand card the player clicked
let selectedTableIds = [];  // table cards clicked so far

const optionsFor = cardId => (view && view.options[cardId]) || [];
const sameSet = (a, b) => a.length === b.length && a.every(id => b.includes(id));

function resetSelection() {
  selectedCardId = null;
  selectedTableIds = [];
}

function playSelected(captureIds) {
  send({ type: 'play', cardId: selectedCardId, captureIds });
  resetSelection();
  highlight();
}

let toastTimer;
function showToast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
}

const isLastPlay = () =>
  view.deckCount === 0 && view.myHand.length === 1 && view.opponent.handCount === 0;

const clearsTable = opt => opt.length === view.table.length;
const chkobaPossible = opts => !isLastPlay() && opts.some(clearsTable);

function hintText(card, opts) {
  if (opts.length === 0) {
    return `No capture possible. Click ${card.rank}${SYMBOLS[card.suit]} again to drop it on the table`;
  }
  const base = opts[0].length === 1
    ? 'Click the matching card on the table'
    : `Select the highlighted cards that add up to ${card.value}`;

  if (!chkobaPossible(opts)) return base;
  return chkobaPossible(opts)
    ? `CHKOBBA! This clears the table for +1 point.`
    : base;
}

// Redraws every highlight from the selection variables (never asks "what changed?")
function highlight() {
  const card = view && view.myHand.find(c => c.id === selectedCardId);
  const opts = card ? optionsFor(card.id) : [];
  const dropReady = !!card && opts.length === 0;

  document.querySelectorAll('#my-hand .card').forEach(el => {
    const isSelected = !!card && el.dataset.id === card.id;
    el.classList.toggle('selected', isSelected);
    el.classList.toggle('drop-ready', isSelected && dropReady);
  });

  const capturable = new Set(opts.flat());
  document.querySelectorAll('#table .card').forEach(el => {
    el.classList.toggle('capturable', capturable.has(el.dataset.id));
    el.classList.toggle('picked', selectedTableIds.includes(el.dataset.id));
  });

  if (view) {
    $('status').textContent = card ? hintText(card, opts) : statusText(view);
    $('status').classList.toggle('chkoba-hint', chkobaPossible(opts));
  }
}

// ---------- clicks ----------
$('my-hand').addEventListener('click', e => {
  const el = e.target.closest('.card');
  if (!el || !view || !view.myTurn) return;

  const id = el.dataset.id;

  if (id === selectedCardId) {
    if (optionsFor(id).length === 0) return playSelected([]);  // second click: drop it
    resetSelection();                                          // otherwise: cancel
    return highlight();
  }

  selectedCardId = id;      // first click, or switching to another card
  selectedTableIds = [];
  highlight();
});

$('table').addEventListener('click', e => {
  const el = e.target.closest('.card');
  if (!el || !selectedCardId) return;

  const id = el.dataset.id;
  const opts = optionsFor(selectedCardId);
  if (!opts.some(o => o.includes(id))) return;   // this card can't be captured

  if (selectedTableIds.includes(id)) {
    selectedTableIds = selectedTableIds.filter(x => x !== id);   // click again = unpick
  } else {
    const next = [...selectedTableIds, id];
    const stillPossible = opts.some(o => next.every(x => o.includes(x)));
    selectedTableIds = stillPossible ? next : [id];              // wrong combo: start over
  }

  const match = opts.find(o => sameSet(o, selectedTableIds));
  if (match) return playSelected(match);
  highlight();
});

// cancel: Escape, or a click on an empty spot of the table area
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && selectedCardId) {
    resetSelection();
    highlight();
  }
});

$('table-zone').addEventListener('click', e => {
  if (e.target.closest('.card') || !selectedCardId) return;
  resetSelection();
  highlight();
});


// ---------- drawing ----------
function makeCard(card) {
  const el = document.createElement('div');
  el.className = 'card';

  if (!card) {                       // opponent's hidden card
    el.classList.add('face-down');
    return el;
  }

  if (RED_SUITS.includes(card.suit)) el.classList.add('red');
  el.dataset.id = card.id;           // remember which card this is

  const rank = document.createElement('span');
  rank.className = 'rank';
  rank.textContent = card.rank;

  const suit = document.createElement('span');
  suit.className = 'suit';
  suit.textContent = SYMBOLS[card.suit];

  el.append(rank, suit);
  return el;
}

function fill(containerId, elements) {
  $(containerId).replaceChildren(...elements);
}

function statusText(v) {
  if (v.phase === 'waiting') return `Waiting for your friend... Room code: ${v.room}`;
  if (!v.opponentConnected) return 'Your friend disconnected. Waiting for them to come back...';
  if (v.phase === 'playing') return v.myTurn ? 'Your turn' : "Friend's turn";
  return 'Round over';
}


// ---------- last move, banner, round summary ----------
const cardLabel = c => `${c.rank}${SYMBOLS[c.suit]}`;

function describeMove(m) {
  const who = m.by === 'me' ? 'You' : 'Friend';
  const taken = m.captured.length
    ? ` and captured ${m.captured.map(cardLabel).join(' + ')}`
    : ' (no capture)';
  return `${who} played ${cardLabel(m.played)}${taken}`;
}

let bannerTimer;
function showBanner(text) {
  $('banner').textContent = text;
  $('banner').hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { $('banner').hidden = true; }, 1800);
}

let lastSeenSeq;   // undefined until this page has drawn its first state

function announceMove(v) {
  const m = v.lastMove;
  $('last-move').textContent = m ? describeMove(m) : '';

  const seq = m ? m.seq : 0;
  const isNew = lastSeenSeq !== undefined && seq !== lastSeenSeq;
  if (isNew && m && m.chkoba) {
    showBanner(m.by === 'me' ? 'CHKOBBA!' : 'Friend made a CHKOBBA!');
  }
  lastSeenSeq = seq;
}

const summaryDialog = $('summary-dialog');
summaryDialog.addEventListener('cancel', e => e.preventDefault());   // Escape must not hide it
$('next-btn').addEventListener('click', () => send({ type: 'next_round' }));
$('summary-leave').addEventListener('click', () => $('leave-dialog').showModal());

const pts = n => (n > 0 ? `+${n}` : '–');

function makeRow(label, mine, theirs, cls = '') {
  const tr = document.createElement('tr');
  tr.className = cls;
  for (const text of [label, mine, theirs]) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.append(td);
  }
  return tr;
}

function updateSummary(v) {
  const over = v.phase === 'roundOver' || v.phase === 'gameOver';
  if (!over || !v.lastRound) {
    if (summaryDialog.open) summaryDialog.close();
    return;
  }

  const r = v.lastRound;
  const gameOver = v.phase === 'gameOver';

  $('summary-title').textContent = gameOver
    ? (r.gameWinner === 'me' ? 'You won the game!' : 'Friend won the game')
    : 'Round over';

  const rows = r.details.map(d =>
    makeRow(d.label, pts(d.winner === 'me' ? 1 : 0), pts(d.winner === 'opp' ? 1 : 0))
  );
  rows.push(makeRow('Chkobas', pts(v.me.chkobas), pts(v.opponent.chkobas)));

  $('summary-rows').replaceChildren(...rows);
  $('summary-totals').replaceChildren(
    makeRow('Round points', `+${r.myPoints}`, `+${r.oppPoints}`),
    makeRow('Score', v.myScore, v.opponent ? v.oppScore : '', 'score')
  );

  const btn = $('next-btn');
  btn.disabled = v.iAmReady;
  btn.textContent = v.iAmReady ? 'Waiting for your friend...' : gameOver ? 'Play again' : 'Next round';
  $('summary-note').textContent = v.opponentReady && !v.iAmReady ? 'Your friend is ready' : '';

  if (!summaryDialog.open) summaryDialog.showModal();
}




function render(v) {
  view = v;                                                           
  if (!v.myTurn || !v.myHand.some(c => c.id === selectedCardId)) resetSelection();

  $('room-code').textContent = v.room;
  $('score-me').textContent = v.myScore;
  $('score-opp').textContent = v.oppScore;
  $('opp-captured').textContent = v.opponent.capturedCount;
  $('opp-chkobas').textContent = v.opponent.chkobas;
  $('deck-count').textContent = v.deckCount;
  $('my-captured').textContent = v.me.capturedCount;
  $('my-chkobas').textContent = v.me.chkobas;

  fill('opponent-hand', Array.from({ length: v.opponent.handCount }, () => makeCard(null)));
  fill('table', v.table.map(c => makeCard(c)));
  fill('my-hand', v.myHand.map(c => makeCard(c)));

  $('status').textContent = statusText(v);
  $('my-hand').classList.toggle('disabled', !v.myTurn);   
  announceMove(v);
  updateSummary(v);      
  highlight(); 
}

connect();
