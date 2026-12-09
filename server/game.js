const SUITS = ['diamonds', 'hearts', 'spades', 'clubs'];

const RANKS = [
    { label: 'A', value: 1 },
    { label: '2', value: 2 },
    { label: '3', value: 3 },
    { label: '4', value: 4 },
    { label: '5', value: 5 },
    { label: '6', value: 6 },
    { label: '7', value: 7 },
    { label: 'Q', value: 8 },
    { label: 'J', value: 9 },
    { label: 'K', value: 10 },
];

const TARGET_SCORE = 11;

function createDeck() {
    const deck = [];
    for (const suit of SUITS) {
        for (const rank of RANKS) {
            deck.push({
                id: `${rank.label}-${suit}`,
                suit, 
                rank: rank.label,
                value: rank.value,
            });
        }
    }
    return deck;
}

function shuffle(cards) {
    const a = [...cards];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function createPlayer() {
    return { hand: [], captured: [], chkobas: 0 };
}

function createGame() {
    return {
        phase: 'waiting', // 'waiting' | 'playing' | 'roundOver' | 'gameOver'
        scores: [0, 0],
        dealer: 0,
        roundNumber: 0,
        deck: [],
        table: [],
        players: [createPlayer(), createPlayer()],
        turn: 0,
        lastCapturer: null,
    };
}

function dealHands(state) {
    for (const p of state.players) {
        p.hand.push(...state.deck.splice(0, 3));
    }
}

function startRound(state) {
    state.roundNumber++;
    state.deck = shuffle(createDeck());
    state.table = state.deck.splice(0, 4);
    for (const p of state.players) {
        p.hand = [];
        p.captured = [];
        p.chkobas = 0;
    }
    state.lastCapturer = null;
    state.turn = 1 - state.dealer;
    state.phase = 'playing';
    dealHands(state);
    return state;
}

function cardWeight(card) {
    if (card.suit == 'diamonds' && card.value == 7) return 100; // Haya
    let w = 1;
    if (card.value == 7) w += 10;
    if (card.suit == 'diamonds') w += 5;
    if (card.value == 6) w += 3;
    return w;
}

function optionWeight(option) {
    return option.reduce((sum, c) => sum + cardWeight(c), 0);
}

function getCaptureOptions(table, card) {
    let options = [];

    const matches = table.filter(c => c.value == card.value);
    
    if (matches.length > 0) {
        options = matches.map(c => [c]);
    } else {
        function search(i, sum, chosen) {
            if (sum == card.value) {
                options.push([...chosen]);
                return;
            }
            if (sum > card.value || i == table.length) return;
            chosen.push(table[i]);
            search(i + 1, sum + table[i].value, chosen);
            chosen.pop();
            search(i + 1, sum, chosen);
        }
        search(0, 0, []);

        if (options.length > 0) {
            const min = Math.min(...options.map(o => o.length));
            options = options.filter(o => o.length == min);
        }
    }
    return options.sort((a, b) => optionWeight(b) - optionWeight(a));
}

function getPlayOptions(state, playerIdx) {
    const result = {};
    for (const card of state.players[playerIdx].hand) {
        result[card.id] = getCaptureOptions(state.table, card)
          .map(option => option.map(c => c.id));
    }
    return result;
}

function sameIds(option, ids) {
    return option.length == ids.length && option.every(c => ids.includes(c.id));
}

function playCard(state, playerIdx, cardId, captureIds = []) {

    // ------------ validations --------------------
    if (state.phase !== 'playing') return { ok: false, error: 'Round is not in progress' };
    if (state.turn !== playerIdx) return { ok: false, error: 'Not your turn' };

    const player = state.players[playerIdx];
    const card = player.hand.find(c => c.id === cardId);
    if (!card) return { ok: false, error: 'You do not hold that card' };

    const options = getCaptureOptions(state.table, card);
    let capture = [];

    if (options.length === 1) {
        capture = options[0]
    } else if (options.length > 1) {
        capture = options.find(o => sameIds(o, captureIds));
        if (!capture) return { ok: false, error: 'Choose which cards to capture' };
    }

    // ------------- play card --------
    player.hand = player.hand.filter(c => c.id !== card.id);

    if (capture.length > 0) {
        const takenIds = capture.map(c => c.id);
        state.table = state.table.filter(c => !takenIds.includes(c.id));
        player.captured.push(card, ...capture);
        state.lastCapturer = playerIdx;
    } else {
        state.table.push(card);
    }

    // ----- Chkoba check -------
    const handsEmpty = state.players.every(p => p.hand.length === 0);
    const roundEnds = handsEmpty && state.deck.length === 0;

    let chkoba = false;
    if (capture.length > 0 && state.table.length === 0 && !roundEnds) {
        player.chkobas++;
        chkoba = true;
    }

    let = roundResult = null;
    if (roundEnds) {
        roundResult = endRound(state);
    } else {
        if (handsEmpty) dealHands(state);
        state.turn = 1 - state.turn;
    }

    return { ok: true, played: card, captured: capture, chkoba, roundOver: roundEnds, round: roundResult };
}

function countStats(captured) {
    return {
        cards: captured.length,
        diamonds: captured.filter(c => c.suit ==='diamonds').length,
        sevens: captured.filter(c => c.value === 7).length,
        sixes: captured.filter(c => c.value === 6).length,
        haya: captured.some(c => c.suit === 'diamonds' && c.value === 7),
    };
}

function winnerOf(a, b) {
    if (a > b) return 0;
    if (a < b) return 1;
    return null;
}

function scoreRound(state) {
    const [s0, s1] = state.players.map(p => countStats(p.captured));

    let sevensWinner = winnerOf(s0.sevens, s1.sevens);
    if (sevensWinner === null) sevensWinner = winnerOf(s0.sixes, s1.sixes);

    const details = [
        { label: 'Most cards', winner: winnerOf(s0.cards, s1.cards) },
        { label: 'Most Diamonds', winner: winnerOf(s0.diamonds, s1.diamonds) },
        { label: 'Sevens', winner: sevensWinner },
        { label: 'Haya', winner: s0.haya ? 0 : 1 },
    ]

    const points = [0, 0];
    for (const d of details) {
        if (d.winner !== null) points[d.winner]++;
    }
    points[0] += state.players[0].chkobas;
    points[1] += state.players[1].chkobas;

    return { points, details, stats: [s0, s1] };
}

function endRound(state) {
    if (state.lastCapturer !== null) {
        state.players[state.lastCapturer].captured.push(...state.table);
        state.table = [];
    }

    const result = scoreRound(state);

    state.scores[0] += result.points[0];
    state.scores[1] += result.points[1];

    state.dealer = 1 - state.dealer;
    const someoneReached = state.scores.some(s => s >= TARGET_SCORE);
    const level = state.scores[0] === state.scores[1];
    state.phase = someoneReached && !level ? 'gameOver' : 'roundOver';

    return {
        ...result,
        scores: [...state.scores],
        winner: state.phase === 'gameOver' ? winnerOf(state.scores[0], state.scores[1]) : null,
    };
}

function getView(state, idx) {
    const me = state.players[idx];
    const opp = state.players[1 - idx];
    const myTurn = state.phase === 'playing' && state.turn === idx;

    return {
        phase: state.phase,
        myTurn,
        myHand: me.hand,
        table: state.table,
        deckCount: state.deck.length,
        myScore: state.scores[idx],
        oppScore: state.scores[1 - idx],
        me: {
            capturedCount: me.captured.length,
            chkobas: me.chkobas,
        },
        opponent: {
            handCount: opp.hand.length,
            capturedCount: opp.captured.length,
            chkobas: opp.chkobas,
        },
        options: myTurn ? getPlayOptions(state, idx) : {},
    };
}

module.exports = {
  SUITS, RANKS, TARGET_SCORE,
  createDeck, shuffle,
  createGame, startRound, dealHands,
  getCaptureOptions, getPlayOptions,
  playCard, endRound, scoreRound, getView,
};
