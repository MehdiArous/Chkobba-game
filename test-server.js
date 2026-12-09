const WebSocket = require('ws');
const URL = 'ws://localhost:3000';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const send = (ws, obj) => ws.send(JSON.stringify(obj));
const lastOf = (ws, type) => [...ws.inbox].reverse().find(m => m.type === type);
const view = ws => lastOf(ws, 'state').view;

let failed = 0;
function check(name, ok) {
  if (!ok) failed++;
  console.log(ok ? 'PASS' : 'FAIL', name);
}

function connect() {
  return new Promise(resolve => {
    const ws = new WebSocket(URL);
    ws.inbox = [];
    ws.on('message', raw => ws.inbox.push(JSON.parse(raw)));
    ws.on('open', () => resolve(ws));
  });
}

(async () => {
  const A = await connect();
  const B = await connect();

  // 0. messages before joining
  send(A, { type: 'play', cardId: 'x', captureIds: [] });
  await sleep(150);
  check('play before joining is rejected', lastOf(A, 'error')?.message === 'Join a room first');

  // 1. bad JSON
  A.send('hello');
  await sleep(150);
  check('bad JSON is rejected', lastOf(A, 'error')?.message === 'Bad message');

  // 2. create room
  send(A, { type: 'create_room' });
  await sleep(150);
  const joinedA = lastOf(A, 'joined');
  check('A gets a room code and token', !!joinedA && joinedA.code.length === 4 && !!joinedA.token);
  check('A is seat 0', joinedA.playerIndex === 0);
  check('room waits for opponent', view(A).phase === 'waiting');

  // 3. B joins
  send(B, { type: 'join_room', code: joinedA.code });
  await sleep(150);
  const joinedB = lastOf(B, 'joined');
  check('B is seat 1', joinedB.playerIndex === 1);
  check('both see phase playing', view(A).phase === 'playing' && view(B).phase === 'playing');
  check('each has 3 cards', view(A).myHand.length === 3 && view(B).myHand.length === 3);
  check('table has 4 cards', view(A).table.length === 4);
  check('deck count is 30', view(A).deckCount === 30);

  // 4. secrecy
  const vA = view(A), vB = view(B);
  const seenByB = new Set([...vB.myHand, ...vB.table].map(c => c.id));
  check('B cannot see any of A\'s cards', vA.myHand.every(c => !seenByB.has(c.id)));
  check('views contain no deck or opponent hand',
    !('deck' in vB) && !('hand' in vB.opponent) && vB.opponent.handCount === 3);

  // 5. full room
  const C = await connect();
  send(C, { type: 'join_room', code: joinedA.code });
  await sleep(150);
  check('third player gets "Room is full"', lastOf(C, 'error')?.message === 'Room is full');

  // 6. turn enforcement
  const mover = view(A).myTurn ? A : B;
  const waiter = mover === A ? B : A;
  const waiterCard = view(waiter).myHand[0];
  send(waiter, { type: 'play', cardId: waiterCard.id, captureIds: [] });
  await sleep(150);
  check('playing out of turn is rejected', lastOf(waiter, 'error')?.message === 'Not your turn');

  // 7. cheating: play a card you do not hold
  send(mover, { type: 'play', cardId: waiterCard.id, captureIds: [] });
  await sleep(150);
  check('playing a card you do not hold is rejected',
    lastOf(mover, 'error')?.message === 'You do not hold that card');

  // 8. a legal move
  const mv = view(mover);
  const card = mv.myHand[0];
  const opts = mv.options[card.id];
  send(mover, { type: 'play', cardId: card.id, captureIds: opts.length ? opts[0] : [] });
  await sleep(150);
  check('mover now has 2 cards', view(mover).myHand.length === 2);
  check('turn passed to the other player', view(waiter).myTurn === true && view(mover).myTurn === false);
  check('lastMove is told from each viewpoint',
    view(mover).lastMove.by === 'me' && view(waiter).lastMove.by === 'opp');

  // 9. disconnect and reconnect with the token
  const tokenB = joinedB.token;
  const handBefore = view(B).myHand.map(c => c.id).sort().join();
  B.close();
  await sleep(200);
  check('A is told the opponent left', view(A).opponentConnected === false);

  const B2 = await connect();
  send(B2, { type: 'join_room', code: joinedA.code, token: tokenB });
  await sleep(150);
  check('reconnect keeps seat 1', lastOf(B2, 'joined')?.playerIndex === 1);
  check('reconnect keeps the same hand', view(B2).myHand.map(c => c.id).sort().join() === handBefore);
  check('A sees the opponent is back', view(A).opponentConnected === true);

  console.log(failed === 0 ? '\nAll checks passed' : `\n${failed} check(s) failed`);
  [A, B2, C].forEach(w => w.close());
  process.exit(failed ? 1 : 0);
})();
