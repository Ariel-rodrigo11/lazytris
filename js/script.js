// CONFIGURAÇÃO SUPABASE
const SUPABASE_URL = 'https://jejpslrpdoibmrchynsf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_futY1eH7eWsR1YulWuA7aQ_mPT-z9pN';
const dbSupabase = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

// CONFIGURAÇÃO DO JOGO
const COLS = 10, ROWS = 20, BLOCK_SIZE = 24;
const canvas = document.getElementById('gamecanvas');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('nextcanvas');
const nextCtx = nextCanvas.getContext('2d');
const startBtn = document.getElementById('startBtn');

const scoreEl = document.getElementById('score'), levelEl = document.getElementById('level');
const gameOverEl = document.getElementById('gameOver'), finalScoreEl = document.getElementById('finalScore');

const SHAPES = {
  I: [[1, 1, 1, 1]], O: [[1, 1], [1, 1]], T: [[0, 1, 0], [1, 1, 1]],
  S: [[0, 1, 1], [1, 1, 0]], Z: [[1, 1, 0], [0, 1, 1]], J: [[1, 0, 0], [1, 1, 1]], L: [[0, 0, 1], [1, 1, 1]]
};
const COLORS = { I: '#00f0f0', O: '#f0f000', T: '#a000f0', S: '#00f000', Z: '#f00000', J: '#0000f0', L: '#f0a000' };

// ESTADO DO JOGO
let gameState = 'menu', board = [], currentPiece = null, nextPiece = null;
let score = 0, level = 0, totalLines = 0, dropCounter = 0, dropInterval = 800;
let lastTime = performance.now(), isPaused = false, isAnimatingLines = false, animationId;
let shakeTime = 0, shakeMagnitude = 0;
const flashBlocks = []; let lineAnim = null;

// AUTENTICAÇÃO
let currentUser = null, authMode = 'login';
const ui = {
  guest: document.getElementById('guestView'), user: document.getElementById('userView'), name: document.getElementById('userName'),
  btnShow: document.getElementById('btnShowAuth'), btnLogout: document.getElementById('btnLogout'), overlay: document.getElementById('authOverlay'),
  form: document.getElementById('authForm'), email: document.getElementById('authEmail'), pass: document.getElementById('authPassword'),
  title: document.getElementById('authTitle'), submit: document.getElementById('authSubmit'), switchText: document.getElementById('authSwitchText'),
  switchBtn: document.getElementById('authSwitchBtn'), close: document.getElementById('authClose'), error: document.getElementById('authError'),
  rankList: document.getElementById('rankingList')
};

// LÓGICA BASE
function createBoard() { return Array.from({ length: ROWS }, () => Array(COLS).fill(null)); }
function createPiece(type) { return { type, shape: SHAPES[type].map(r => [...r]), x: Math.floor((COLS - SHAPES[type][0].length) / 2), y: 0 }; }
function randomPiece() { return createPiece(Object.keys(SHAPES)[Math.floor(Math.random() * 7)]); }

function collide(p, b) {
  for (let r = 0; r < p.shape.length; r++) for (let c = 0; c < p.shape[r].length; c++) {
    if (!p.shape[r][c]) continue;
    const bx = p.x + c, by = p.y + r;
    if (bx < 0 || bx >= COLS || by >= ROWS || (by >= 0 && b[by][bx])) return true;
  }
  return false;
}

function rotate(m) { return m[0].map((_, i) => m.map(r => r[i]).reverse()); }

function tryRotate() {
  if (isAnimatingLines) return;
  const rot = rotate(currentPiece.shape);
  currentPiece.shape = rot;
  for (const kick of [0, -1, 1, -2, 2]) {
    currentPiece.x += kick;
    if (!collide(currentPiece, board)) return;
    currentPiece.x -= kick;
  }
  currentPiece.shape = rotate(rotate(rotate(rot))); // Desfaz
}

function move(dx) { if (!isAnimatingLines) { currentPiece.x += dx; if (collide(currentPiece, board)) currentPiece.x -= dx; } }
function softDrop() { if (!isAnimatingLines) { currentPiece.y++; if (collide(currentPiece, board)) { currentPiece.y--; lockPiece(); } } }

function hardDrop() {
  if (isAnimatingLines) return;
  const sy = currentPiece.y;
  while (!collide(currentPiece, board)) currentPiece.y++;
  currentPiece.y--;
  triggerEffects(currentPiece.y - sy);
  lockPiece();
}

// EFEITOS
function triggerEffects(dist) {
  const mag = Math.min(dist * 1.2, 15);
  if (mag > 0.5) { shakeTime = 200; shakeMagnitude = mag; }
  currentPiece.shape.forEach((row, r) => row.forEach((val, c) => {
    if (val) flashBlocks.push({ x: currentPiece.x + c, y: currentPiece.y + r, color: COLORS[currentPiece.type], life: 300, maxLife: 300 });
  }));
}

function updateEffects(dt) {
  if (shakeTime > 0) {
    shakeTime -= dt;
    const mag = shakeMagnitude * Math.max(shakeTime / 200, 0);
    document.querySelector('.game-container').style.transform = `translate(${(Math.random()-0.5)*2*mag}px, ${(Math.random()-0.5)*2*mag}px)`;
  } else { document.querySelector('.game-container').style.transform = ''; }

  for (let i = flashBlocks.length - 1; i >= 0; i--) {
    flashBlocks[i].life -= dt;
    if (flashBlocks[i].life <= 0) flashBlocks.splice(i, 1);
  }
  if (lineAnim && (lineAnim.elapsed += dt) >= lineAnim.duration && !lineAnim.cleared) {
    lineAnim.cleared = true; finalizeLines();
  }
}

// FIXAR E LIMPAR
function lockPiece() {
  currentPiece.shape.forEach((row, r) => row.forEach((val, c) => {
    if (val && currentPiece.y + r >= 0) board[currentPiece.y + r][currentPiece.x + c] = COLORS[currentPiece.type];
    else if (val && currentPiece.y + r < 0) endGame();
  }));
  const full = board.reduce((acc, row, i) => row.every(c => c) ? [...acc, i] : acc, []);
  if (full.length) startLineAnim(full); else spawnPiece();
}

function startLineAnim(rows) {
  isAnimatingLines = true;
  const cells = [];
  rows.forEach(row => { for (let c = 0; c < COLS; c++) cells.push({ x: c, row, color: board[row][c], delay: c * 25 }); });
  lineAnim = { rows, cells, elapsed: 0, duration: 350 + COLS * 25, cleared: false, count: rows.length };
}

function finalizeLines() {
  lineAnim.rows.sort((a,b)=>b-a).forEach(r => { board.splice(r, 1); board.unshift(Array(COLS).fill(null)); });
  totalLines += lineAnim.count;
  score += [0, 100, 300, 500, 800][lineAnim.count] * (level + 1);
  scoreEl.textContent = score;
  if (Math.floor(score / 1000) > level) { level++; levelEl.textContent = level; dropInterval = Math.max(100, 800 - level * 70); }
  lineAnim = null; isAnimatingLines = false; spawnPiece();
}

function spawnPiece() {
  currentPiece = nextPiece || randomPiece();
  nextPiece = randomPiece();
  drawNext();
  if (collide(currentPiece, board)) endGame();
}

// DESENHO
function drawBlock(c, x, y, col, s = BLOCK_SIZE) {
  c.fillStyle = col; c.fillRect(x*s, y*s, s, s);
  c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 2; c.strokeRect(x*s+1, y*s+1, s-2, s-2);
  c.strokeStyle = 'rgba(255,255,255,0.3)'; c.strokeRect(x*s+3, y*s+3, s-6, s-6);
}

function drawGhost() {
  if (!currentPiece || isAnimatingLines) return;
  let gy = currentPiece.y;
  while (!collide({ ...currentPiece, y: gy + 1 }, board)) gy++;
  if (gy === currentPiece.y) return;
  ctx.save();
  currentPiece.shape.forEach((row, r) => row.forEach((val, c) => {
    if (val) {
      ctx.globalAlpha = 0.12; ctx.fillStyle = COLORS[currentPiece.type];
      ctx.fillRect((currentPiece.x+c)*BLOCK_SIZE, (gy+r)*BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
      ctx.globalAlpha = 0.7; ctx.strokeStyle = COLORS[currentPiece.type]; ctx.lineWidth = 2; ctx.setLineDash([4,4]);
      ctx.strokeRect((currentPiece.x+c)*BLOCK_SIZE+1, (gy+r)*BLOCK_SIZE+1, BLOCK_SIZE-2, BLOCK_SIZE-2);
    }
  }));
  ctx.restore(); ctx.setLineDash([]);
}

function drawBoard() {
  if (gameState === 'menu') {
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    for (let c = 1; c < COLS; c++) { ctx.beginPath(); ctx.moveTo(c*BLOCK_SIZE,0); ctx.lineTo(c*BLOCK_SIZE,canvas.height); ctx.stroke(); }
    for (let r = 1; r < ROWS; r++) { ctx.beginPath(); ctx.moveTo(0,r*BLOCK_SIZE); ctx.lineTo(canvas.width,r*BLOCK_SIZE); ctx.stroke(); }
    return;
  }
  if (gameState === 'gameover') {
    ctx.fillStyle = '#1a1a22'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    board.forEach((row, r) => row.forEach((val, c) => {
      if (val) { ctx.fillStyle = '#4a4458'; ctx.fillRect(c*BLOCK_SIZE, r*BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE); }
    }));
    ctx.fillStyle = '#d0d0e0'; ctx.font = 'bold 26px Arial'; ctx.textAlign = 'center';
    ctx.fillText('GAME OVER', canvas.width/2, canvas.height/2);
    return;
  }

  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  for (let c = 1; c < COLS; c++) { ctx.beginPath(); ctx.moveTo(c*BLOCK_SIZE,0); ctx.lineTo(c*BLOCK_SIZE,canvas.height); ctx.stroke(); }
  for (let r = 1; r < ROWS; r++) { ctx.beginPath(); ctx.moveTo(0,r*BLOCK_SIZE); ctx.lineTo(canvas.width,r*BLOCK_SIZE); ctx.stroke(); }

  flashBlocks.forEach(f => {
    const a = f.life / f.maxLife, g = (1 - a) * 6;
    ctx.save(); ctx.globalAlpha = a * 0.7; ctx.fillStyle = f.color;
    ctx.fillRect(f.x*BLOCK_SIZE-g, f.y*BLOCK_SIZE-g, BLOCK_SIZE+g*2, BLOCK_SIZE+g*2); ctx.restore();
  });

  board.forEach((row, r) => row.forEach((val, c) => { if (val && !(lineAnim && lineAnim.rows.includes(r))) drawBlock(ctx, c, r, val); }));
  drawGhost();

  if (currentPiece && !isAnimatingLines) {
    currentPiece.shape.forEach((row, r) => row.forEach((val, c) => { if (val) drawBlock(ctx, currentPiece.x + c, currentPiece.y + r, COLORS[currentPiece.type]); }));
  }

  if (lineAnim) {
    lineAnim.cells.forEach(cell => {
      const loc = lineAnim.elapsed - cell.delay;
      if (loc <= 0) { drawBlock(ctx, cell.x, cell.row, cell.color); return; }
      const t = Math.min(loc / 200, 1);
      ctx.save(); ctx.globalAlpha = t < 0.4 ? 1 - t/0.4 : 1 - (t-0.4)/0.6;
      ctx.fillStyle = t < 0.4 ? '#ffffff' : cell.color;
      const size = t < 0.4 ? BLOCK_SIZE : BLOCK_SIZE * (1 - (t-0.4)/0.6);
      const off = (BLOCK_SIZE - size) / 2;
      ctx.fillRect(cell.x*BLOCK_SIZE+off, cell.row*BLOCK_SIZE+off, size, size); ctx.restore();
    });
  }
}

function drawNext() {
  nextCtx.fillStyle = '#111'; nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  if (!nextPiece) return;
  const offX = (nextCanvas.width - nextPiece.shape[0].length * 20) / 2;
  const offY = (nextCanvas.height - nextPiece.shape.length * 20) / 2;
  nextPiece.shape.forEach((row, r) => row.forEach((val, c) => {
    if (val) {
      nextCtx.fillStyle = COLORS[nextPiece.type]; nextCtx.fillRect(offX+c*20, offY+r*20, 20, 20);
      nextCtx.strokeStyle = 'rgba(0,0,0,0.5)'; nextCtx.strokeRect(offX+c*20+1, offY+r*20+1, 18, 18);
    }
  }));
}

// LOOP E CONTROLES
function loop(time = 0) {
  const dt = time - lastTime; lastTime = time;
  if (gameState !== 'menu') updateEffects(dt);
  if (gameState === 'playing' && !isPaused && !isAnimatingLines && (dropCounter += dt) > dropInterval) {
    currentPiece.y++; if (collide(currentPiece, board)) { currentPiece.y--; lockPiece(); } dropCounter = 0;
  }
  drawBoard();
  animationId = requestAnimationFrame(loop);
}

function startGame() {
  gameState = 'playing'; board = createBoard(); score = 0; level = 0; totalLines = 0; dropCounter = 0; dropInterval = 800;
  lastTime = performance.now(); isPaused = false; isAnimatingLines = false; lineAnim = null; shakeTime = 0; flashBlocks.length = 0;
  scoreEl.textContent = '0'; levelEl.textContent = '0'; gameOverEl.style.display = 'none';
  if (startBtn) startBtn.style.display = 'none'; // Esconde botão de start
  nextPiece = randomPiece(); spawnPiece(); drawBoard();
}

// FUNÇÃO PARA O BOTÃO RESTART (Estava faltando)
function restartGame() {
  gameOverEl.style.display = 'none'; // Esconde o painel
  startGame();
}

async function endGame() {
  gameState = 'gameover'; finalScoreEl.textContent = score; gameOverEl.style.display = 'block';
  if (currentUser && dbSupabase) await submitScore();
  await loadRanking();
}

document.addEventListener('keydown', (e) => {
  if (gameState === 'menu' && e.key === 'Enter') return startGame();
  if (gameState === 'gameover' && e.key === 'Enter') return restartGame(); // Chama restartGame
  if (gameState !== 'playing' || isPaused) return;
  if (['ArrowLeft','a','A'].includes(e.key)) move(-1);
  if (['ArrowRight','d','D'].includes(e.key)) move(1);
  if (['ArrowDown','s','S'].includes(e.key)) softDrop();
  if (['ArrowUp','w','W'].includes(e.key)) tryRotate();
  if (e.key === ' ') { e.preventDefault(); hardDrop(); }
  if (e.key === 'p' || e.key === 'P') { isPaused = !isPaused; if (!isPaused) lastTime = performance.now(); }
  drawBoard();
});

// SUPABASE AUTH / RANKING
async function initAuth() {
  if (!dbSupabase) return;
  const { data: { session } } = await dbSupabase.auth.getSession();
  currentUser = session?.user ?? null; updateAuthUI();
  dbSupabase.auth.onAuthStateChange((_e, s) => { currentUser = s?.user ?? null; updateAuthUI(); loadRanking(); });
  loadRanking();
}

function updateAuthUI() {
  if (currentUser) { ui.guest.classList.add('hidden'); ui.user.classList.remove('hidden'); ui.name.textContent = currentUser.email; }
  else { ui.guest.classList.remove('hidden'); ui.user.classList.add('hidden'); }
}

async function submitScore() {
  if (!currentUser || !dbSupabase) return;
  await dbSupabase.from('scores').insert({ user_id: currentUser.id, player_name: currentUser.email.split('@')[0], score, level, lines: totalLines });
}

async function loadRanking() {
  if (!dbSupabase || !ui.rankList) return;
  const { data } = await dbSupabase.from('scores').select('player_name, score').order('score', { ascending: false }).limit(10);
  ui.rankList.innerHTML = data?.length ? data.map((d, i) => `<li><span class="rank">${i+1}.</span><span class="name">${d.player_name}</span><span class="score">${d.score}</span></li>`).join('') : '<li class="muted">Sem scores ainda</li>';
}

function openAuthOverlay(mode) {
  authMode = mode; ui.error.textContent = ''; ui.email.value = ''; ui.pass.value = '';
  ui.title.textContent = mode === 'login' ? 'Login' : 'Sign Up'; ui.submit.textContent = mode === 'login' ? 'Login' : 'Sign Up';
  ui.switchText.textContent = mode === 'login' ? "Don't have an account?" : 'Already have an account?';
  ui.switchBtn.textContent = mode === 'login' ? 'Sign up' : 'Login'; ui.overlay.classList.remove('hidden');
}

ui.btnShow?.addEventListener('click', () => openAuthOverlay('login'));
ui.close?.addEventListener('click', () => ui.overlay.classList.add('hidden'));
ui.switchBtn?.addEventListener('click', () => openAuthOverlay(authMode === 'login' ? 'signup' : 'login'));
ui.form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = authMode === 'login' 
    ? await dbSupabase.auth.signInWithPassword({ email: ui.email.value, password: ui.pass.value })
    : await dbSupabase.auth.signUp({ email: ui.email.value, password: ui.pass.value });
  if (res.error) ui.error.textContent = res.error.message;
  else if (authMode === 'signup' && !res.data.session) ui.error.textContent = 'Confirme seu email!';
  else ui.overlay.classList.add('hidden');
});
ui.btnLogout?.addEventListener('click', async () => { await dbSupabase.auth.signOut(); });

// INICIALIZAÇÃO
initAuth();
if (startBtn) startBtn.addEventListener('click', startGame);
loop();