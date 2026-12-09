const { createGame, startRound, createDeck, endRound, getPlayOptions, playCard } = require('./game');

g = createGame();
let rounds = 0;
while (g.phase !== 'gameOver') {
  startRound(g); rounds++;
  while (g.phase === 'playing') {
    const p = g.turn;
    const opts = getPlayOptions(g, p);
    const ids = Object.keys(opts);
    const id = ids[Math.floor(Math.random() * ids.length)];
    const ch = opts[id];
    const res = playCard(g, p, id, ch.length ? ch[Math.floor(Math.random() * ch.length)] : []);
    if (!res.ok) throw new Error(res.error);
  }
}
console.log('Rounds:', rounds, 'Final:', g.scores);  // e.g. Rounds: 4 Final: [11, 7]
