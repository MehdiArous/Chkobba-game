# Chkobba

Play Chkobba, the Tunisian card game, 1v1 in the browser. Create a room, share the 4-letter code, and play with a friend anywhere.

## Features
- Real-time two-player games over WebSockets
- Server-authoritative rules: the server validates every move, and hidden cards never leave it
- Reconnect after a refresh or a dropped connection
- Round summary with scoring: most cards, most diamonds, sevens, Haya (7♦), and Chkobas

## Run locally
```bash
npm install
npm start
```
Open http://localhost:3000 in two browser windows (use a private window for the second player).

## Project structure
- `server/game.js`: the rules (pure functions, no networking)
- `server/rooms.js`: rooms, seats and reconnect tokens
- `server/index.js`: Express and WebSocket server
- `public/`: the HTML, CSS and client-side JavaScript

## House rules
- 40-card deck, first to 11 points
- Capturing a card of the same value is mandatory; otherwise take the fewest cards that add up to yours
- Clearing the table scores a Chkoba, except on the last play of a round
