const crypto = require('crypto');
const { createGame } = require('./game');

const rooms = new Map();
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; 

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function createRoom() {
  const room = {
    code: makeCode(),
    game: createGame(),
    seats: [null, null],        // each seat: { token, web_socket }
    ready: [false, false],
    lastMove: null,
    lastRound: null,
    cleanupTimer: null,
    moveSeq: 0,
  };
  rooms.set(room.code, room);
  return room;
}

function getRoom(code) {
  return rooms.get(String(code || '').toUpperCase());
}

// Returns { idx, token } or { error }
function seatPlayer(room, token) {
  if (token) {
    const idx = room.seats.findIndex(s => s && s.token === token);
    if (idx !== -1) return { idx, token };          // reclaiming own seat
  }
  const idx = room.seats.findIndex(s => s === null);
  if (idx === -1) return { error: 'Room is full' };
  const newToken = crypto.randomUUID();
  room.seats[idx] = { token: newToken, ws: null };
  return { idx, token: newToken };
}

// Delete a room 10 minutes after the last player disconnects
function touchCleanup(room) {
  clearTimeout(room.cleanupTimer);
  if (room.seats.every(s => !s || !s.ws)) {
    room.cleanupTimer = setTimeout(() => rooms.delete(room.code), 10 * 60 * 1000);
  }
}

module.exports = { createRoom, getRoom, seatPlayer, touchCleanup };
