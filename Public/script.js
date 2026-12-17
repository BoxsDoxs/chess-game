const socket = io();

const PIECES = { k:'♚', q:'♛', r:'♜', b:'♝', n:'♞', p:'♟' };
const COLOR_NAMES = ['Red', 'Yellow', 'Blue', 'Green'];
const COLOR_RU = ['Красный', 'Жёлтый', 'Синий', 'Зелёный'];
const COLOR_CLASS = ['red', 'yellow', 'blue', 'green'];
const PAWN_DIR = { 0:{dr:-1,dc:0}, 1:{dr:0,dc:-1}, 2:{dr:1,dc:0}, 3:{dr:0,dc:1} };

let myColor = null, currentState = null, selected = null, legalMoves = [], roomId = null;

const $ = id => document.getElementById(id);
const lobby = $('lobby'), game = $('game'), gameOverEl = $('gameOver');
const boardEl = $('board'), turnInfo = $('turnInfo'), statusMsg = $('statusMsg');
const errorMsg = $('errorMsg'), createBtn = $('createBtn'), joinBtn = $('joinBtn');
const roomInput = $('roomInput'), roomInfo = $('roomInfo'), createSection = $('createSection');
const roomCodeEl = $('roomCode'), shareLinkEl = $('shareLink');
const playerListEl = $('playerList'), playersBarEl = $('playersBar');

function isDeadSquare(r, c) {
  return (r < 3 && c < 3) || (r < 3 && c > 10) ||
         (r > 10 && c < 3) || (r > 10 && c > 10);
}

function showScreen(el) {
  lobby.classList.remove('active');
  game.classList.remove('active');
  el.classList.add('active');
}

// URL param check
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) {
  roomInput.value = urlRoom.toUpperCase();
  createSection.style.display = 'none';
}

createBtn.addEventListener('click', () => socket.emit('createRoom'));
joinBtn.addEventListener('click', () => {
  const rid = roomInput.value.trim().toUpperCase();
  if (rid.length !== 6) return errorMsg.textContent = 'Введите 6-значный код';
  socket.emit('joinRoom', { roomId: rid });
});
roomInput.addEventListener('keypress', e => { if (e.key === 'Enter') joinBtn.click(); });
shareLinkEl.addEventListener('click', () => shareLinkEl.select());

socket.on('roomJoined', ({ roomId: rid, color, players }) => {
  roomId = rid; myColor = color; errorMsg.textContent = '';
  createSection.style.display = 'none';
  roomInfo.style.display = 'block';
  roomCodeEl.textContent = rid;
  shareLinkEl.value = `${location.origin}${location.pathname}?room=${rid}`;
  updatePlayerList(players);
});

socket.on('playersUpdated', players => updatePlayerList(players));

function updatePlayerList(players) {
  playerListEl.innerHTML = '';
  players.forEach((p, i) => {
    const d = document.createElement('div');
    d.className = `player-item ${p ? COLOR_CLASS[i] : 'empty'}`;
    d.textContent = `${COLOR_RU[i]} ${p ? '✓' : '...'}`;
    playerListEl.appendChild(d);
  });
}

socket.on('gameStarted', state => {
  currentState = state;
  showScreen(game);
  renderBoard();
  updateTurnInfo();
  renderPlayersBar();
});

socket.on('gameUpdated', state => {
  currentState = state;
  selected = null; legalMoves = [];
  renderBoard();
  updateTurnInfo();
  renderPlayersBar();
  if (state.gameOver) showGameOver();
});

socket.on('invalidMove', reason => {
  statusMsg.textContent = reason;
  setTimeout(() => { if (statusMsg.textContent === reason) statusMsg.textContent = ''; }, 2500);
});

socket.on('error', msg => { errorMsg.textContent = msg; });

function updateTurnInfo() {
  if (!currentState) return;
  const t = currentState.currentTurn;
  turnInfo.textContent = `Ход: ${COLOR_RU[t]}`;
  turnInfo.style.color = {
    red: '#dc2626', yellow: '#eab308', blue: '#3b82f6', green: '#22c55e'
  }[COLOR_CLASS[t]];
}

function renderPlayersBar() {
  playersBarEl.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const d = document.createElement('div');
    d.className = `player-tag ${COLOR_CLASS[i]}`;
    if (currentState.currentTurn === i) d.classList.add('active');
    if (currentState.eliminated[i]) d.classList.add('eliminated');
    d.textContent = COLOR_RU[i] + (i === myColor ? ' (Вы)' : '');
    playersBarEl.appendChild(d);
  }
}

function renderBoard() {
  boardEl.innerHTML = '';
  const state = currentState;

  // Найти короля в шахе
  const checkKing = findCheckKing(state);

  for (let r = 0; r < 14; r++) {
    for (let c = 0; c < 14; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';

      if (isDeadSquare(r, c)) cell.classList.add('dead');
      else cell.classList.add((r + c) % 2 === 0 ? 'light' : 'dark');

      const piece = state.board[r][c];
      if (piece) {
        const el = document.createElement('span');
        el.className = `piece ${COLOR_CLASS[piece.color]}`;
        el.textContent = PIECES[piece.type];
        cell.appendChild(el);
      }

      if (selected && selected.row === r && selected.col === c) cell.classList.add('selected');

      if (legalMoves.some(m => m.row === r && m.col === c)) {
        cell.classList.add(state.board[r][c] ? 'legal-capture' : 'legal');
      }

      if (checkKing && checkKing.row === r && checkKing.col === c) cell.classList.add('check');

      cell.addEventListener('click', () => handleClick(r, c));
      boardEl.appendChild(cell);
    }
  }
}

function findCheckKing(state) {
  const color = state.currentTurn;
  if (state.eliminated[color]) return null;
  if (!isInCheckClient(state, color)) return null;
  for (let r = 0; r < 14; r++)
    for (let c = 0; c < 14; c++) {
      const p = state.board[r][c];
      if (p && p.type === 'k' && p.color === color) return { row: r, col: c };
    }
  return null;
}

function handleClick(r, c) {
  if (!currentState || currentState.gameOver) return;
  if (currentState.currentTurn !== myColor) return;
  if (currentState.eliminated[myColor]) return;
  if (isDeadSquare(r, c)) return;

  if (selected && legalMoves.some(m => m.row === r && m.col === c)) {
    socket.emit('move', { from: selected, to: { row: r, col: c } });
    return;
  }

  const p = currentState.board[r][c];
  if (p && p.color === myColor) {
    selected = { row: r, col: c };
    legalMoves = computeLegalMoves(currentState, myColor, selected);
  } else {
    selected = null; legalMoves = [];
  }
  renderBoard();
}

// ==================== Client-side move rules ====================
function computeLegalMoves(state, color, from) {
  const moves = [];
  for (let tr = 0; tr < 14; tr++) {
    for (let tc = 0; tc < 14; tc++) {
      if (from.row === tr && from.col === tc) continue;
      if (!isValidMoveClient(state, from, { row: tr, col: tc }, color)) continue;
      const p = state.board[from.row][from.col];
      const cap = state.board[tr][tc];
      state.board[tr][tc] = p;
      state.board[from.row][from.col] = null;
      const inCheck = isInCheckClient(state, color);
      state.board[from.row][from.col] = p;
      state.board[tr][tc] = cap;
      if (!inCheck) moves.push({ row: tr, col: tc });
    }
  }
  return moves;
}

function isValidMoveClient(state, from, to, color) {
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
    case 'b': return adr === adc && adr !== 0 && clearPathClient(state, from, to);
    case 'r': return (dr === 0 || dc === 0) && (dr !== 0 || dc !== 0) && clearPathClient(state, from, to);
    case 'q': return (dr === 0 || dc === 0 || adr === adc) && (dr !== 0 || dc !== 0) && clearPathClient(state, from, to);
    case 'k': return adr <= 1 && adc <= 1 && (adr + adc > 0);
  }
  return false;
}

function clearPathClient(state, from, to) {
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

function isInCheckClient(state, color) {
  let kr, kc;
  for (let r = 0; r < 14; r++)
    for (let c = 0; c < 14; c++) {
      const p = state.board[r][c];
      if (p && p.type === 'k' && p.color === color) { kr = r; kc = c; break; }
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

function showGameOver() {
  gameOverEl.style.display = 'block';
  const w = currentState.winner;
  gameOverEl.innerHTML = w >= 0
    ? `🏆 Победил ${COLOR_RU[w]}!<br><span style="font-size:16px;opacity:0.9">Спасибо за игру</span>`
    : `Игра окончена`;
}
