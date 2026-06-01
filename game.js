// 坦克大战 Tank Battle — 纯 Canvas 实现
(function () {
  "use strict";

  const TILE = 40;
  const COLS = 13;
  const ROWS = 13;
  const W = COLS * TILE; // 520
  const H = ROWS * TILE; // 520

  // 地图图块: 0 空地, 1 砖墙(可破坏), 2 钢墙(不可破坏), 3 基地(鹰旗)
  const EMPTY = 0, BRICK = 1, STEEL = 2, BASE = 3;

  // 关卡地图，13x13。'.'空 'B'砖 'S'钢，基地与出生点由代码放置
  const LEVELS = [
    [
      ".............",
      ".BB.BB.BB.BB.",
      ".BB.BB.BB.BB.",
      ".............",
      ".B.SS.B.SS.B.",
      ".B.S...S.B...",
      ".....S.......",
      "...S...S.B...",
      ".B.SS.SS.B.B.",
      ".............",
      ".BB.B.SS.B.B.",
      ".BB.B....B.B.",
      ".....BBB.....",
    ],
    [
      "..S.......S..",
      ".SBS.....SBS.",
      ".B.B.BBB.B.B.",
      ".B.B.B.B.B.B.",
      "...S.B.B.S...",
      ".BBB.....BBB.",
      "S...........S",
      ".BBB.....BBB.",
      "...S.B.B.S...",
      ".B.B.B.B.B.B.",
      ".B.B.BBB.B.B.",
      ".SBS.....SBS.",
      "..S.......S..",
    ],
    [
      ".SSSSSSSSSSS.",
      ".S.........S.",
      ".S.BB.B.BB.S.",
      ".S.B.....B.S.",
      ".S...BBB...S.",
      ".S.B.....B.S.",
      ".S.B..S..B.S.",
      ".S.B.....B.S.",
      ".S...BBB...S.",
      ".S.B.....B.S.",
      ".S.BB.B.BB.S.",
      ".S.........S.",
      ".SS.......SS.",
    ],
  ];

  const DIRS = {
    up:    { x: 0, y: -1 },
    down:  { x: 0, y: 1 },
    left:  { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const els = {
    level: document.getElementById("level"),
    score: document.getElementById("score"),
    lives: document.getElementById("lives"),
    enemiesLeft: document.getElementById("enemiesLeft"),
    overlay: document.getElementById("overlay"),
    overlayTitle: document.getElementById("overlayTitle"),
    overlayText: document.getElementById("overlayText"),
    startBtn: document.getElementById("startBtn"),
  };

  // ---------- 游戏状态 ----------
  const game = {
    grid: [],
    basePos: { col: 6, row: 12 },
    baseAlive: true,
    player: null,
    enemies: [],
    bullets: [],
    explosions: [],
    level: 0,
    score: 0,
    lives: 3,
    enemiesToSpawn: 0,   // 本关还能刷出的敌人数
    maxActive: 4,        // 同屏最大敌人
    running: false,
    paused: false,
    over: false,
  };

  const keys = {};
  document.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
    if (k === "p" && game.running) game.paused = !game.paused;
  });
  document.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });

  // ---------- 工具函数 ----------
  function buildGrid(levelIndex) {
    const rows = LEVELS[levelIndex % LEVELS.length];
    const grid = [];
    for (let r = 0; r < ROWS; r++) {
      const line = rows[r] || "";
      const row = [];
      for (let c = 0; c < COLS; c++) {
        const ch = line[c] || ".";
        row.push(ch === "B" ? BRICK : ch === "S" ? STEEL : EMPTY);
      }
      grid.push(row);
    }
    // 放置基地及其外围砖墙
    const { col, row } = game.basePos;
    grid[row][col] = BASE;
    [[row - 1, col - 1], [row - 1, col], [row - 1, col + 1], [row, col - 1], [row, col + 1]]
      .forEach(([rr, cc]) => { if (grid[rr] && grid[rr][cc] !== undefined && grid[rr][cc] !== BASE) grid[rr][cc] = BRICK; });
    // 清空出生点，避免坦克卡在墙里
    const spawns = [[0, 0], [0, 6], [0, 12], [12, 6]];
    spawns.forEach(([rr, cc]) => clearArea(grid, rr, cc));
    return grid;
  }

  function clearArea(grid, r, c) {
    for (let dr = 0; dr <= 1; dr++)
      for (let dc = 0; dc <= 1; dc++)
        if (grid[r + dr] && grid[r + dr][c + dc] !== undefined && grid[r + dr][c + dc] !== BASE)
          grid[r + dr][c + dc] = EMPTY;
  }

  // 判断矩形是否与实心图块(砖/钢/基地)重叠
  function rectHitsSolid(x, y, size) {
    const c0 = Math.floor(x / TILE), c1 = Math.floor((x + size - 1) / TILE);
    const r0 = Math.floor(y / TILE), r1 = Math.floor((y + size - 1) / TILE);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (r < 0 || c < 0 || r >= ROWS || c >= COLS) continue;
        const t = game.grid[r][c];
        if (t === BRICK || t === STEEL || t === BASE) return true;
      }
    }
    return false;
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.size && a.x + a.size > b.x && a.y < b.y + b.size && a.y + a.size > b.y;
  }

  // ---------- 坦克 ----------
  function makeTank(col, row, isPlayer) {
    return {
      x: col * TILE,
      y: row * TILE,
      size: TILE - 4,
      dir: isPlayer ? "up" : "down",
      speed: isPlayer ? 2.2 : 1.3,
      isPlayer,
      cooldown: 0,
      shield: isPlayer ? 90 : 0, // 出生保护帧数
      // 敌人 AI
      aiTimer: 0,
      shootTimer: 60 + Math.floor((col + row) * 7) % 90,
    };
  }

  function tryMove(tank, dir) {
    const d = DIRS[dir];
    let nx = tank.x + d.x * tank.speed;
    let ny = tank.y + d.y * tank.speed;
    // 边界
    nx = Math.max(0, Math.min(W - tank.size, nx));
    ny = Math.max(0, Math.min(H - tank.size, ny));
    // 与墙碰撞
    if (rectHitsSolid(nx, ny, tank.size)) return false;
    // 与其它坦克碰撞
    const all = [game.player, ...game.enemies].filter(Boolean);
    for (const o of all) {
      if (o === tank) continue;
      if (rectsOverlap({ x: nx, y: ny, size: tank.size }, o)) return false;
    }
    tank.x = nx;
    tank.y = ny;
    return true;
  }

  // 转向时对齐到 20px 网格，便于穿过缝隙
  function setDir(tank, dir) {
    if (tank.dir !== dir) {
      const perpVertical = dir === "left" || dir === "right";
      if (perpVertical) tank.y = Math.round(tank.y / (TILE / 2)) * (TILE / 2);
      else tank.x = Math.round(tank.x / (TILE / 2)) * (TILE / 2);
      tank.dir = dir;
    }
  }

  function shoot(tank) {
    if (tank.cooldown > 0) return;
    const d = DIRS[tank.dir];
    const cx = tank.x + tank.size / 2;
    const cy = tank.y + tank.size / 2;
    game.bullets.push({
      x: cx + d.x * tank.size / 2 - 3,
      y: cy + d.y * tank.size / 2 - 3,
      size: 6,
      dir: tank.dir,
      speed: 5,
      fromPlayer: tank.isPlayer,
    });
    tank.cooldown = tank.isPlayer ? 22 : 70;
  }

  // ---------- 子弹 ----------
  function updateBullets() {
    const alive = [];
    for (const b of game.bullets) {
      const d = DIRS[b.dir];
      b.x += d.x * b.speed;
      b.y += d.y * b.speed;

      if (b.x < 0 || b.y < 0 || b.x > W || b.y > H) { continue; }

      // 命中图块
      const col = Math.floor((b.x + b.size / 2) / TILE);
      const row = Math.floor((b.y + b.size / 2) / TILE);
      let consumed = false;
      if (row >= 0 && row < ROWS && col >= 0 && col < COLS) {
        const t = game.grid[row][col];
        if (t === BRICK) { game.grid[row][col] = EMPTY; addExplosion(b.x, b.y, 10); consumed = true; }
        else if (t === STEEL) { addExplosion(b.x, b.y, 8); consumed = true; }
        else if (t === BASE) { game.baseAlive = false; addExplosion(col * TILE + 20, row * TILE + 20, 40); endGame(false, "基地被摧毁了！"); consumed = true; }
      }
      if (consumed) continue;

      // 命中坦克
      if (b.fromPlayer) {
        let hit = false;
        for (const e of game.enemies) {
          if (rectsOverlap(b, e)) {
            e.dead = true; hit = true;
            game.score += 100;
            addExplosion(e.x + e.size / 2, e.y + e.size / 2, 24);
            break;
          }
        }
        if (hit) { game.enemies = game.enemies.filter((e) => !e.dead); continue; }
      } else {
        const p = game.player;
        if (p && p.shield <= 0 && rectsOverlap(b, p)) {
          addExplosion(p.x + p.size / 2, p.y + p.size / 2, 28);
          loseLife();
          continue;
        }
      }

      // 子弹互相抵消
      let canceled = false;
      for (const ob of game.bullets) {
        if (ob === b || ob.fromPlayer === b.fromPlayer) continue;
        if (rectsOverlap(b, ob)) { ob.dead = true; canceled = true; break; }
      }
      if (canceled || b.dead) continue;

      alive.push(b);
    }
    game.bullets = alive.filter((b) => !b.dead);
  }

  // ---------- 爆炸特效 ----------
  function addExplosion(x, y, r) {
    game.explosions.push({ x, y, r, life: 14, max: 14 });
  }
  function updateExplosions() {
    for (const ex of game.explosions) ex.life--;
    game.explosions = game.explosions.filter((ex) => ex.life > 0);
  }

  // ---------- 敌人 AI ----------
  function updateEnemies() {
    for (const e of game.enemies) {
      if (e.cooldown > 0) e.cooldown--;
      e.aiTimer--;
      e.shootTimer--;

      // 随机换向 或 撞墙后换向
      const moved = tryMove(e, e.dir);
      if (!moved || e.aiTimer <= 0) {
        const choices = ["up", "down", "left", "right"];
        // 偏向朝基地方向移动
        if (Math.abs(e.x - game.basePos.col * TILE) > 10)
          choices.push(e.x > game.basePos.col * TILE ? "left" : "right");
        choices.push("down", "down");
        const dir = choices[Math.floor(pseudoRandom() * choices.length)];
        setDir(e, dir);
        e.aiTimer = 40 + Math.floor(pseudoRandom() * 70);
      }

      if (e.shootTimer <= 0) { shoot(e); e.shootTimer = 60 + Math.floor(pseudoRandom() * 80); }
    }
  }

  // 轻量伪随机（不依赖 Math.random 也可，但这里用它即可）
  function pseudoRandom() { return Math.random(); }

  function spawnEnemies() {
    if (game.enemiesToSpawn <= 0) return;
    if (game.enemies.length >= game.maxActive) return;
    const spawnCols = [0, 6, 12];
    for (const c of spawnCols) {
      if (game.enemies.length >= game.maxActive || game.enemiesToSpawn <= 0) break;
      const box = { x: c * TILE, y: 0, size: TILE - 4 };
      if (rectHitsSolid(box.x, box.y, box.size)) continue;
      const occupied = [game.player, ...game.enemies].filter(Boolean).some((t) => rectsOverlap(box, t));
      if (occupied) continue;
      // 控制刷新节奏
      if (game.spawnTimer > 0) continue;
      const e = makeTank(c, 0, false);
      game.enemies.push(e);
      game.enemiesToSpawn--;
      game.spawnTimer = 90;
    }
  }

  // ---------- 生命/胜负 ----------
  function loseLife() {
    game.lives--;
    if (game.lives < 0) { endGame(false, "你的坦克全部被击毁！"); return; }
    respawnPlayer();
  }

  function respawnPlayer() {
    game.player = makeTank(4, 12, true);
  }

  function endGame(win, msg) {
    game.over = true;
    game.running = false;
    showOverlay(win ? "胜利！" : "游戏结束", msg + ` 最终得分：${game.score}`, "再玩一次");
  }

  function checkLevelClear() {
    if (game.enemiesToSpawn <= 0 && game.enemies.length === 0 && !game.over) {
      game.level++;
      if (game.level >= LEVELS.length) {
        endGame(true, "你击退了全部进攻，成功守住基地！");
      } else {
        startLevel();
        showOverlay(`第 ${game.level + 1} 关`, "敌人来势更猛，准备战斗！", "继续");
        game.running = false; // 等玩家点击继续
      }
    }
  }

  // ---------- 关卡 ----------
  function startLevel() {
    game.grid = buildGrid(game.level);
    game.baseAlive = true;
    game.enemies = [];
    game.bullets = [];
    game.explosions = [];
    game.enemiesToSpawn = 8 + game.level * 4;
    game.maxActive = Math.min(4 + game.level, 6);
    game.spawnTimer = 0;
    respawnPlayer();
    updateHUD();
  }

  function newGame() {
    game.level = 0;
    game.score = 0;
    game.lives = 3;
    game.over = false;
    startLevel();
    game.running = true;
    game.paused = false;
    hideOverlay();
  }

  // ---------- 渲染 ----------
  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);

    // 图块
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = game.grid[r][c];
        const x = c * TILE, y = r * TILE;
        if (t === BRICK) drawBrick(x, y);
        else if (t === STEEL) drawSteel(x, y);
        else if (t === BASE) drawBase(x, y);
      }
    }

    for (const e of game.enemies) drawTank(e, "#e85d4e", "#ffb4a8");
    if (game.player) drawTank(game.player, "#5db0e8", "#bfe4ff");

    // 子弹
    ctx.fillStyle = "#ffe28a";
    for (const b of game.bullets) ctx.fillRect(b.x, b.y, b.size, b.size);

    // 爆炸
    for (const ex of game.explosions) {
      const p = ex.life / ex.max;
      ctx.beginPath();
      ctx.fillStyle = `rgba(255,${Math.floor(150 + 100 * p)},60,${p})`;
      ctx.arc(ex.x, ex.y, ex.r * (1.2 - p * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }

    if (game.paused) {
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#f2c94c";
      ctx.font = "bold 36px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("暂停中 (按 P 继续)", W / 2, H / 2);
      ctx.textAlign = "left";
    }
  }

  function drawBrick(x, y) {
    ctx.fillStyle = "#8a4b2b";
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "#b5673a";
    for (let i = 0; i < 4; i++) {
      const yy = y + i * (TILE / 4);
      const off = i % 2 === 0 ? 0 : TILE / 4;
      ctx.fillRect(x + off, yy + 1, TILE / 2 - 2, TILE / 4 - 2);
      ctx.fillRect(x + ((off + TILE / 2) % TILE), yy + 1, TILE / 2 - 2, TILE / 4 - 2);
    }
  }

  function drawSteel(x, y) {
    ctx.fillStyle = "#8b9099";
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "#c5cbd3";
    ctx.fillRect(x + 4, y + 4, TILE / 2 - 6, TILE / 2 - 6);
    ctx.fillRect(x + TILE / 2 + 2, y + 4, TILE / 2 - 6, TILE / 2 - 6);
    ctx.fillRect(x + 4, y + TILE / 2 + 2, TILE / 2 - 6, TILE / 2 - 6);
    ctx.fillRect(x + TILE / 2 + 2, y + TILE / 2 + 2, TILE / 2 - 6, TILE / 2 - 6);
  }

  function drawBase(x, y) {
    if (!game.baseAlive) {
      ctx.fillStyle = "#444";
      ctx.fillRect(x + 6, y + 6, TILE - 12, TILE - 12);
      return;
    }
    ctx.fillStyle = "#caa84a";
    ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);
    ctx.fillStyle = "#3a2f12";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("★", x + TILE / 2, y + TILE / 2 + 1);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  function drawTank(t, body, accent) {
    const x = t.x, y = t.y, s = t.size;
    ctx.save();
    if (t.shield > 0 && Math.floor(t.shield / 4) % 2 === 0) {
      ctx.strokeStyle = "#9fe7ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 2, y - 2, s + 4, s + 4);
    }
    // 履带
    ctx.fillStyle = "#2c2f36";
    ctx.fillRect(x, y, s, s);
    // 车身
    ctx.fillStyle = body;
    ctx.fillRect(x + 5, y + 5, s - 10, s - 10);
    // 炮塔
    ctx.fillStyle = accent;
    const cx = x + s / 2, cy = y + s / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, s / 5, 0, Math.PI * 2);
    ctx.fill();
    // 炮管
    const d = DIRS[t.dir];
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + d.x * (s / 2 + 4), cy + d.y * (s / 2 + 4));
    ctx.stroke();
    ctx.restore();
  }

  // ---------- HUD / 覆盖层 ----------
  function updateHUD() {
    els.level.textContent = game.level + 1;
    els.score.textContent = game.score;
    els.lives.textContent = Math.max(0, game.lives);
    els.enemiesLeft.textContent = game.enemiesToSpawn + game.enemies.length;
  }

  function showOverlay(title, text, btn) {
    els.overlayTitle.textContent = title;
    els.overlayText.textContent = text;
    els.startBtn.textContent = btn || "开始游戏";
    els.overlay.classList.remove("hidden");
  }
  function hideOverlay() { els.overlay.classList.add("hidden"); }

  els.startBtn.addEventListener("click", () => {
    if (game.over || !game.grid.length) {
      newGame();
    } else {
      // 关卡间“继续”
      game.running = true;
      game.paused = false;
      hideOverlay();
    }
  });

  // ---------- 主循环 ----------
  function update() {
    if (!game.running || game.paused) return;

    const p = game.player;
    if (p) {
      if (p.cooldown > 0) p.cooldown--;
      if (p.shield > 0) p.shield--;
      let moveDir = null;
      if (keys["arrowup"] || keys["w"]) moveDir = "up";
      else if (keys["arrowdown"] || keys["s"]) moveDir = "down";
      else if (keys["arrowleft"] || keys["a"]) moveDir = "left";
      else if (keys["arrowright"] || keys["d"]) moveDir = "right";
      if (moveDir) { setDir(p, moveDir); tryMove(p, moveDir); }
      if (keys[" "] || keys["j"]) shoot(p);
    }

    if (game.spawnTimer > 0) game.spawnTimer--;
    spawnEnemies();
    updateEnemies();
    updateBullets();
    updateExplosions();
    checkLevelClear();
    updateHUD();
  }

  function loop() {
    update();
    draw();
    requestAnimationFrame(loop);
  }

  // 初始空地图用于背景展示
  game.grid = buildGrid(0);
  draw();
  loop();
})();
