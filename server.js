const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');

const app = express();
const server = createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = new Map();

// Colors: 0=Red(bottom), 1=Yellow(right), 2=Blue(top), 3=Green(left)
// Turn order: 0 → 1 → 2 → 3 → 0
const PAWN_DIR = {
  0: { dr: -1, dc: 0 },  // Red moves up
  1: { dr: 0, dc: -1 },  // Yellow moves left
  2: { dr: 1, dc: 0 },   // Blue moves down
  3: { dr: 0, dc: 1 }    // Green moves right
};

function isDeadSquare(r, c) {
  return (r < 3 && c < 3) || (r < 3 && c > 10) ||
         (r > 10 && c < 3) || (r > 10 && c > 10);
}

function createBoard() {
  const board = Array(14).fill(null).map(() => Array(14).fill(null));
  const backRow = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

  // Red (bottom, color 0)
  for (let i = 0; i < 8; i++) {
    board[13][3 + i] = { type: backRow[i], color: 0 };
    board[12][3 + i] = { type: 'p', color: 0 };
  }
  // Yellow (right, color 1)
  for (let i = 0; i < 8; i++) {
    board[3 + i][13] = { type: backRow[i], color: 1 };
    board[3 + i][12] = { type: 'p', color: 1 };
  }
  // Blue (top, color 2)
  for (let i = 0; i < 8; i++) {
    board[0][3 + i] = { type: backRow[i], color: 2 };
    board[1][3 + i] = { type: 'p', color: 2 };
  }
  // Green (left, color 3)
  for (let i = 0; i < 8; i++) {
    board[3 + i][0] = { type: backRow[i], color: 3 };
    board[3 + i][1] = { type: 'p', color: 3 };
  }
  return board;
}

function createGameState() {
  return {
    board: createBoard(),
    currentTurn: 0,
    eliminated: [false, false, false, false],
    gameOver: false,
    winner: null
  };
}

function isInCheck(state, color) {
  let kr, kc;
  for (let r = 0; r < 14; r++) {
    for (let c = 0; c < 14; c++) {
      const p = state.board[r][c];
      if (p && p.type === 'k' && p.color === color) { kr = r; kc = c; break; }
    }
    if (kr !== undefined) break;
  }
  if (kr === undefined) return false;

  // Knights
  for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
    const r = kr + dr, c = kc + dc;
    if (r < 0 || r > 13 || c < 0 || c > 13) continue;
    const p = state.board[r][c];
    if (p && p.type === 'n' && p.color !== color && !state.eliminated[p.color]) return true;
  }
  // Pawns
  for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
    const r = kr + dr, c = kc + dc;
    if (r < 0 || r > 13 || c < 0 || c > 13) continue;
    const p = state.board[r][c];
    if (p && p.type === 'p' && p.color !== color && !state.eliminated[p.color]) {
      const dir = PAWN_DIR[p.color];
      const kDr = kr - r, kDc = kc - c;
      if (dir.dr !== 0) { if (kDr === dir.dr && Math.abs(kDc) === 1) return true; }
      else { if (kDc === dir.dc && Math.abs(kDr) === 1) return true; }
    }
  }
  // Kings
  for (const [dr, dc] of [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]) {
    const r = kr + dr, c = kc + dc;
    if (r < 0 || r > 13 || c < 0 || c > 13) continue;
    const p = state.board[r][c];
    if (p && p.type === 'k' && p.color !== color && !state.eliminated[p.color]) return true;
  }
  // Sliders
  for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]]) {
    let r = kr + dr, c = kc + dc;
    while (r >= 0 && r <= 13 && c >= 0 && c <= 13) {
      if (isDeadSquare(r, c)) break;
      const p = state.board[r][c];
      if (p) {
        if (p.color !== color && !state.eliminated[p.color]) {
          if (dr === 0 || dc === 0) {
            if (p.type === 'r' || p.type === 'q') return true;
          } else {
            if (p.type === 'b' || p.type === 'q') return true;
          }
        }
        break;
      }
      r += dr; c += dc;
    }
  }
  return false;
}

function clearPath(state, from, to) {
  const dr = Math.sign(to.row - from.row);
  const dc = Math.sign(to.col - from.col);
  let r = from.row + dr, c = from.col + dc;
  while (r !== to.row || c !== to.col) {
    if (isDeadSquare(r, c)) return false;
    if (state.board[r][c]) return false;
    r += dr; c += dc;
  }
  return true;
}

function isValidMove(state, from, to, color) {
  const piece = state.board[from.row][from.col];
  const target = state.board[to.row][to.col];
  if (!piece || piece.color !== color) return false;
  if (isDeadSquare(to.row, to.col)) return false;
  if (target && target.color === color) return false;

  const dr = to.row - from.row, dc = to.col - from.col;
  const adr = Math.abs(dr), adc = Math.abs(dc);

  switch (piece.type) {
    case 'p': {
      const dir = PAWN_DIR[color];
      if (dr === dir.dr && dc === dir.dc && !target) return true;
      if (!target) {
        const startRow = color === 0 ? 12 : color === 2 ? 1 : null;
        const startCol = color === 1 ? 12 : color === 3 ? 1 : null;
        const isStart = (startRow !== null && from.row === startRow) ||
                        (startCol !== null && from.col === startCol);
        if (isStart && dr === dir.dr * 2 && dc === dir.dc * 2) {
          const mr = from.row + dir.dr, mc = from.col + dir.dc;
          if (!isDeadSquare(mr, mc) && !state.board[mr][mc]) return true;
        }
      }
      if (target && target.color !== color) {
        if (dir.dr !== 0) return dr === dir.dr && adc === 1;
        else return dc === dir.dc && adr === 1;
      }
      return false;
    }
    case 'n': return (adr === 2 && adc === 1) || (adr === 1 && adc === 2);
    case 'b': return adr === adc && adr !== 0 && clearPath(state, from, to);
    case 'r': return (dr === 0 || dc === 0) && (dr !== 0 || dc !== 0) && clearPath(state, from, to);
    case 'q': return (dr === 0 || dc === 0 || adr === adc) && (dr !== 0 || dc !== 0) && clearPath(state, from, to);
    case 'k': return adr <= 1 && adc <= 1 && (adr + adc > 0);
  }
  return false;
}

function hasAnyLegalMove(state, color) {
  for (let fr = 0; fr < 14; fr++) {
    for (let fc = 0; fc < 14; fc++) {
      const p = state.board[fr][fc];
      if (!p || p.color !== color) continue;
      for (let tr = 0; tr < 14; tr++) {
        for (let tc = 0; tc < 14; tc++) {
          if (fr === tr && fc === tc) continue;
          if (!isValidMove(state, { row: fr, col: fc }, { row: tr, col: tc }, color)) continue;
          const captured = state.board[tr][tc];
          state.board[tr][tc] = p;
          state.board[fr][fc] = null;
          const inCheck = isInCheck(state, color);
          state.board[fr][fc] = p;
          state.board[tr][tc] = captured;
          if (!inCheck) return true;
        }
      }
    }
  }
  return false;
}

function isPromotionSquare(r, c, color) {
  switch (color) {
    case 0: return r === 0;
    case 1: return c === 0;
    case 2: return r === 13;
    case 3: return c === 13;
  }
  return false;
}

function removePieces(state, color) {
  for (let r = 0; r < 14; r++)
    for (let c = 0; c < 14; c++)
      if (state.board[r][c] && state.board[r][c].color === color)
        state.board[r][c] = null;
}

function makeMove(state, from, to, color) {
  if (state.gameOver) return { valid: false, reason: 'Игра окончена' };
  if (state.currentTurn !== color) return { valid: false, reason: 'Не ваш ход' };
  if (state.eliminated[color]) return { valid: false, reason: 'Вы выбыли' };
  if (!isValidMove(state, from, to, color)) return { valid: false, reason: 'Неверный ход' };

  const piece = state.board[from.row][from.col];
  const captured = state.board[to.row][to.col];
  state.board[to.row][to.col] = piece;
  state.board[from.row][from.col] = null;

  if (isInCheck(state, color)) {
    state.board[from.row][from.col] = piece;
    state.board[to.row][to.col] = captured;
    return { valid: false, reason: 'Король под шахом' };
  }

  if (piece.type === 'p' && isPromotionSquare(to.row, to.col, color)) {
    state.board[to.row][to.col] = { type: 'q', color };
  }

  let next = (color + 1) % 4;
  while (state.eliminated[next]) next = (next + 1) % 4;

  // Проверяем, не выбыл ли следующий игрок
  if (!hasAnyLegalMove(state, next)) {
    state.eliminated[next] = true;
    removePieces(state, next);

    // Проверяем победителя
    const active = [];
    for (let i = 0; i < 4; i++) if (!state.eliminated[i]) active.push(i);

    if (active.length <= 1) {
      state.gameOver = true;
      state.winner = active[0] !== undefined ? active[0] : color;
    } else {
      let next2 = (next + 1) % 4;
      while (state.eliminated[next2]) next2 = (next2 + 1) % 4;
      state.currentTurn = next2;
    }
  } else {
    state.currentTurn = next;
  }

  const activeCount = state.eliminated.filter(e => !e).length;
  if (activeCount <= 1 && !state.gameOver) {
    state.gameOver = true;
    state.winner = state.eliminated.findIndex(e => !e);
  }

  return { valid: true };
}

io.on('connection', (socket) => {
  socket.on('createRoom', () => {
    const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const room = {
      id: roomId,
      players: [socket.id, null, null, null],
      state: createGameState(),
      started: false
    };
    rooms.set(roomId, room);
    socket.join(roomId);
    socket.data = { roomId, color: 0 };
    socket.emit('roomJoined', { roomId, color: 0, players: room.players });
    io.to(roomId).emit('playersUpdated', room.players);
  });

  socket.on('joinRoom', ({ roomId }) => {
    roomId = (roomId || '').toUpperCase();
    const room = rooms.get(roomId);
    if (!room) return socket.emit('error', 'Комната не найдена');
    const slot = room.players.findIndex(p => p === null);
    if (slot === -1) return socket.emit('error', 'Комната заполнена');

    room.players[slot] = socket.id;
    socket.join(roomId);
    socket.data = { roomId, color: slot };
    socket.emit('roomJoined', { roomId, color: slot, players: room.players });
    io.to(roomId).emit('playersUpdated', room.players);

    if (room.players.every(p => p !== null)) {
      room.started = true;
      io.to(roomId).emit('gameStarted', room.state);
    }
  });

  socket.on('move', ({ from, to }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room || !room.started) return;
    const result = makeMove(room.state, from, to, socket.data.color);
    if (result.valid) io.to(room.id).emit('gameUpdated', room.state);
    else socket.emit('invalidMove', result.reason);
  });

  socket.on('disconnect', () => {
    const roomId = socket.data?.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    const color = socket.data.color;
    if (color === undefined) return;

    room.players[color] = null;
    if (room.started && !room.state.gameOver) {
      room.state.eliminated[color] = true;
      removePieces(room.state, color);
      if (room.state.currentTurn === color) {
        let n = (color + 1) % 4;
        while (room.state.eliminated[n]) n = (n + 1) % 4;
        room.state.currentTurn = n;
      }
      io.to(roomId).emit('gameUpdated', room.state);
    }
    io.to(roomId).emit('playersUpdated', room.players);
    if (room.players.every(p => p === null)) rooms.delete(roomId);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`🎮 Сервер: http://0.0.0.0:${PORT}`));
