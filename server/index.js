const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { createGame, startRound, playCard, getView } = require('./game');
const rooms = require('./rooms');

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// ---------- helpers ----------
function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

const who = (by, idx) => (by === idx ? 'me' : 'opp');

// The personalized view, plus room info and "what just happened"
function buildView(room, idx) {
  const view = getView(room.game, idx);
  const otherSeat = room.seats[1 - idx];

  view.room = room.code;
  view.opponentConnected = !!(otherSeat && otherSeat.ws);
  view.iAmReady = room.ready[idx];
  view.opponentReady = room.ready[1 - idx];

  if (room.lastMove) {
    view.lastMove = {
      by: who(room.lastMove.by, idx),
      played: room.lastMove.played,
      captured: room.lastMove.captured,
      chkoba: room.lastMove.chkoba,
      seq: room.lastMove.seq,
    };
  }

  if (room.lastRound && (view.phase === 'roundOver' || view.phase === 'gameOver')) {
    const r = room.lastRound;
    view.lastRound = {
      myPoints: r.points[idx],
      oppPoints: r.points[1 - idx],
      details: r.details.map(d => ({
        label: d.label,
        winner: d.winner === null ? 'nobody' : who(d.winner, idx),
      })),
      gameWinner: r.winner === null ? null : who(r.winner, idx),
    };
  }
  return view;
}

function broadcast(room) {
  room.seats.forEach((seat, idx) => {
    if (seat) send(seat.ws, { type: 'state', view: buildView(room, idx) });
  });
}

function beginRound(room) {
  startRound(room.game);
  room.lastMove = null;
  room.lastRound = null;
  room.ready = [false, false];
}

function enterRoom(ws, room, token) {
  const seat = rooms.seatPlayer(room, token);
  if (seat.error) return send(ws, { type: 'error', message: seat.error });

  const old = room.seats[seat.idx].ws;
  if (old && old !== ws) old.close();          // same player reconnecting elsewhere

  room.seats[seat.idx].ws = ws;
  ws.ctx = { room, idx: seat.idx };
  rooms.touchCleanup(room);

  send(ws, { type: 'joined', code: room.code, token: seat.token, playerIndex: seat.idx });

  if (room.game.phase === 'waiting' && room.seats.every(s => s)) beginRound(room);
  broadcast(room);
}

// ---------- connections ----------
wss.on('connection', ws => {
  ws.isAlive = true;
  ws.ctx = null;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return send(ws, { type: 'error', message: 'Bad message' }); }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'create_room') {
      return enterRoom(ws, rooms.createRoom(), null);
    }

    
    if (msg.type === 'join_room') {
      const room = rooms.getRoom(msg.code);
      if (!room) return send(ws, { type: 'error', message: 'Room not found' });
      return enterRoom(ws, room, msg.token);
    }
    
    if (!ws.ctx) return send(ws, { type: 'error', message: 'Join a room first' });
    const { room, idx } = ws.ctx;
    
    if (msg.type === 'leave_room') {
      room.seats[idx] = null;
      ws.ctx = null;
      room.game = createGame();
      room.ready = [false, false];
      room.lastMove = null;
      room.lastRound = null;
      rooms.touchCleanup(room);
      send(ws, { type: 'left' });
      return broadcast(room);
    }

    if (msg.type === 'play') {
      const captureIds = Array.isArray(msg.captureIds) ? msg.captureIds : [];
      const res = playCard(room.game, idx, String(msg.cardId), captureIds);
      if (!res.ok) return send(ws, { type: 'error', message: res.error });

      room.lastMove = { seq: ++room.moveSeq, by: idx, played: res.played, captured: res.captured, chkoba: res.chkoba };
      if (res.round) room.lastRound = res.round;
      return broadcast(room);
    }

    if (msg.type === 'next_round') {
      const phase = room.game.phase;
      if (phase !== 'roundOver' && phase !== 'gameOver') {
        return send(ws, { type: 'error', message: 'Round is still in progress' });
      }
      room.ready[idx] = true;
      if (room.ready.every(Boolean)) {
        if (phase === 'gameOver') room.game = createGame();   // rematch: fresh scores
        beginRound(room);
      }
      return broadcast(room);
    }
  });

  ws.on('close', () => {
    if (!ws.ctx) return;
    const { room, idx } = ws.ctx;
    const seat = room.seats[idx];
    if (seat && seat.ws === ws) {          // ignore if the seat already has a newer socket
      seat.ws = null;
      rooms.touchCleanup(room);
      broadcast(room);
    }
  });
});

// Heartbeat: keeps hosts from closing idle sockets, and drops dead ones
setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Chkoba running on http://localhost:${PORT}`));
