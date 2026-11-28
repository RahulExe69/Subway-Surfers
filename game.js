(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const scoreEl = document.getElementById('scoreValue');
  const coinEl = document.getElementById('coinValue');
  const bestEl = document.getElementById('bestValue');
  const finalScoreEl = document.getElementById('finalScore');
  const finalCoinsEl = document.getElementById('finalCoins');
  const finalBestEl = document.getElementById('finalBest');

  const startOverlay = document.getElementById('startOverlay');
  const pauseOverlay = document.getElementById('pauseOverlay');
  const gameOverOverlay = document.getElementById('gameOverOverlay');

  const startBtn = document.getElementById('startBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartBtn = document.getElementById('restartBtn');
  const restartPauseBtn = document.getElementById('restartPauseBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const soundBtn = document.getElementById('soundBtn');

  const powerupBanner = document.getElementById('powerupBanner');
  const powerupText = document.getElementById('powerupText');
  const powerupBarFill = document.getElementById('powerupBarFill');

  const BEST_KEY = 'subway_surfers_web_best_v1';
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  bestEl.textContent = bestScore;

  // Lightweight WebAudio sound effects (no external files required)
  let audioCtx = null;
  let soundEnabled = true;

  function playTone(freq, duration, type = 'sine', gainPeak = 0.08, slideTo = null) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
      }
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch (_) {
      // Ignore audio errors on restricted devices
    }
  }

  // Virtual 3D-style perspective world coordinates
  const WORLD = {
    width: 480,
    height: 854,
    horizonY: 220,
    groundY: 750,
    laneCount: 3,
    laneSpreadBottom: 105,
    laneSpreadTop: 30
  };

  let viewScale = 1;
  let viewOffsetX = 0;
  let viewOffsetY = 0;

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    const scaleX = canvas.width / WORLD.width;
    const scaleY = canvas.height / WORLD.height;
    viewScale = Math.min(scaleX, scaleY);
    viewOffsetX = (canvas.width - WORLD.width * viewScale) * 0.5;
    viewOffsetY = (canvas.height - WORLD.height * viewScale) * 0.5;
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // depth z: 0 = player plane (front), 1 = horizon (far)
  function project(laneFloat, z, elevation = 0) {
    const clampedZ = Math.max(0, Math.min(1, z));
    const persp = Math.pow(1 - clampedZ, 1.35);
    const y = WORLD.groundY - (WORLD.groundY - WORLD.horizonY) * (1 - persp) - elevation * persp;
    const spread = WORLD.laneSpreadTop + (WORLD.laneSpreadBottom - WORLD.laneSpreadTop) * persp;
    const centerX = WORLD.width * 0.5 + laneFloat * spread;
    return { x: centerX, y, scale: persp };
  }

  const STATE = {
    MENU: 'menu',
    PLAYING: 'playing',
    PAUSED: 'paused',
    GAME_OVER: 'gameover'
  };

  let gameState = STATE.MENU;
  let score = 0;
  let coins = 0;
  let speed = 0.72; // world z-units per second
  let trackScroll = 0;
  let spawnTimer = 0;
  let coinPatternTimer = 0;
  let powerupTimer = 6;
  let screenShake = 0;

  const player = {
    lane: 1,         // 0 = left, 1 = center, 2 = right
    visualLane: 1,
    yOffset: 0,      // vertical jump height in virtual px
    vy: 0,
    isJumping: false,
    slideTimer: 0,
    runCycle: 0,
    hoverboardTimer: 0,
    magnetTimer: 0,
    invulnTimer: 0
  };

  let obstacles = [];
  let collectibles = [];
  let particles = [];
  let buildings = [];

  function initScenery() {
    buildings = [];
    for (let i = 0; i < 10; i++) {
      buildings.push({
        side: i % 2 === 0 ? -1 : 1,
        z: i / 10,
        height: 75 + (i * 23) % 90,
        hue: i % 2 === 0 ? '#1e293b' : '#263349'
      });
    }
  }

  function resetGame() {
    score = 0;
    coins = 0;
    speed = 0.72;
    trackScroll = 0;
    spawnTimer = 0.45;
    coinPatternTimer = 0.25;
    powerupTimer = 5.5;
    screenShake = 0;

    player.lane = 1;
    player.visualLane = 1;
    player.yOffset = 0;
    player.vy = 0;
    player.isJumping = false;
    player.slideTimer = 0;
    player.runCycle = 0;
    player.hoverboardTimer = 0;
    player.magnetTimer = 0;
    player.invulnTimer = 0;

    obstacles = [];
    collectibles = [];
    particles = [];
    initScenery();

    scoreEl.textContent = '0';
    coinEl.textContent = '0';
    updatePowerupUI();
  }

  initScenery();

  function setState(next) {
    gameState = next;
    startOverlay.classList.toggle('hidden', next !== STATE.MENU);
    pauseOverlay.classList.toggle('hidden', next !== STATE.PAUSED);
    gameOverOverlay.classList.toggle('hidden', next !== STATE.GAME_OVER);
  }

  function startRun() {
    resetGame();
    setState(STATE.PLAYING);
    playTone(440, 0.14, 'triangle', 0.09, 660);
  }

  function triggerGameOver() {
    screenShake = 12;
    playTone(170, 0.32, 'sawtooth', 0.11, 65);
    if (score > bestScore) {
      bestScore = Math.floor(score);
      localStorage.setItem(BEST_KEY, String(bestScore));
      bestEl.textContent = bestScore;
    }
    finalScoreEl.textContent = String(Math.floor(score));
    finalCoinsEl.textContent = String(coins);
    finalBestEl.textContent = String(bestScore);
    setState(STATE.GAME_OVER);
  }

  function moveLane(delta) {
    if (gameState !== STATE.PLAYING) return;
    const target = Math.max(0, Math.min(WORLD.laneCount - 1, player.lane + delta));
    if (target !== player.lane) {
      player.lane = target;
      playTone(320, 0.07, 'sine', 0.05, 420);
    }
  }

  function jump() {
    if (gameState !== STATE.PLAYING) return;
    if (!player.isJumping) {
      player.isJumping = true;
      player.vy = 690;
      player.slideTimer = 0;
      playTone(280, 0.16, 'triangle', 0.08, 560);
    }
  }

  function slide() {
    if (gameState !== STATE.PLAYING) return;
    if (player.isJumping) {
      player.vy = Math.min(player.vy, -560);
    }
    player.slideTimer = 0.62;
    playTone(240, 0.12, 'sine', 0.06, 130);
  }

  function activateHoverboard() {
    if (gameState !== STATE.PLAYING) return;
    if (player.hoverboardTimer <= 0) {
      player.hoverboardTimer = 7.0;
      playTone(520, 0.22, 'triangle', 0.09, 780);
    }
  }

  function spawnParticles(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 60 + Math.random() * 140;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 50,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        color,
        size: 3 + Math.random() * 4
      });
    }
  }

  function spawnObstacleWave() {
    // Always keep at least 1 lane clear so patterns stay fair
    const blockedLanes = new Set();
    const count = Math.random() < 0.35 ? 2 : 1;
    while (blockedLanes.size < count) {
      blockedLanes.add(Math.floor(Math.random() * WORLD.laneCount));
    }

    const types = ['barrier', 'low_bar', 'train'];
    for (const lane of blockedLanes) {
      const type = types[Math.floor(Math.random() * types.length)];
      obstacles.push({
        lane,
        z: 1.0,
        type,
        // train is longer along z
        lengthZ: type === 'train' ? 0.22 : 0.06,
        // height in virtual px (low_bar can be slid under; barrier/train can be jumped over)
        heightPx: type === 'low_bar' ? 42 : type === 'barrier' ? 54 : 84,
        // clearance from ground for low_bar so sliding underneath passes safely
        clearUnder: type === 'low_bar',
        color: type === 'train' ? '#e63946' : type === 'barrier' ? '#ff9f1c' : '#3a86ff'
      });
    }
  }

  function spawnCoinArc() {
    const lane = Math.floor(Math.random() * WORLD.laneCount);
    const arcCount = 5;
    for (let i = 0; i < arcCount; i++) {
      const t = i / (arcCount - 1);
      const jumpArc = Math.sin(t * Math.PI) * 95;
      collectibles.push({
        kind: 'coin',
        lane,
        z: 1.0 + i * 0.055,
        elevation: jumpArc,
        collected: false
      });
    }
  }

  function spawnPowerup() {
    const lane = Math.floor(Math.random() * WORLD.laneCount);
    const kind = Math.random() < 0.55 ? 'magnet' : 'board';
    collectibles.push({
      kind,
      lane,
      z: 1.0,
      elevation: 24,
      collected: false
    });
  }

  function updatePowerupUI() {
    if (player.hoverboardTimer > 0) {
      powerupBanner.classList.remove('hidden');
      powerupText.textContent = '🛹 HOVERBOARD';
      powerupBarFill.style.width = `${Math.max(0, Math.min(100, (player.hoverboardTimer / 7.0) * 100))}%`;
    } else if (player.magnetTimer > 0) {
      powerupBanner.classList.remove('hidden');
      powerupText.textContent = '🧲 COIN MAGNET';
      powerupBarFill.style.width = `${Math.max(0, Math.min(100, (player.magnetTimer / 8.0) * 100))}%`;
    } else {
      powerupBanner.classList.add('hidden');
    }
  }

  function update(dt) {
    if (gameState !== STATE.PLAYING) {
      if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 45);
      return;
    }

    // Gradual speed & score progression
    speed = Math.min(1.65, speed + dt * 0.018);
    score += dt * 45 * (speed / 0.72);
    scoreEl.textContent = String(Math.floor(score));

    trackScroll = (trackScroll + speed * dt * 2.4) % 1;

    // Smooth lane interpolation
    const laneLerp = 1 - Math.exp(-18 * dt);
    player.visualLane += (player.lane - player.visualLane) * laneLerp;

    // Jump & gravity physics
    if (player.isJumping) {
      player.yOffset += player.vy * dt;
      player.vy -= 1850 * dt;
      if (player.yOffset <= 0) {
        player.yOffset = 0;
        player.vy = 0;
        player.isJumping = false;
      }
    }

    if (player.slideTimer > 0) {
      player.slideTimer = Math.max(0, player.slideTimer - dt);
    }
    if (player.hoverboardTimer > 0) {
      player.hoverboardTimer = Math.max(0, player.hoverboardTimer - dt);
    }
    if (player.magnetTimer > 0) {
      player.magnetTimer = Math.max(0, player.magnetTimer - dt);
    }
    if (player.invulnTimer > 0) {
      player.invulnTimer = Math.max(0, player.invulnTimer - dt);
    }
    updatePowerupUI();

    player.runCycle += dt * (9 + speed * 5);

    // Scenery movement
    for (const b of buildings) {
      b.z -= speed * 0.45 * dt;
      if (b.z < 0.02) b.z = 1.0;
    }

    // Spawning entities
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnObstacleWave();
      const minGap = Math.max(0.55, 1.15 - (speed - 0.72) * 0.55);
      spawnTimer = minGap + Math.random() * 0.35;
    }

    coinPatternTimer -= dt;
    if (coinPatternTimer <= 0) {
      spawnCoinArc();
      coinPatternTimer = 1.35 + Math.random() * 0.8;
    }

    powerupTimer -= dt;
    if (powerupTimer <= 0) {
      spawnPowerup();
      powerupTimer = 9 + Math.random() * 5;
    }

    // Player vertical hitbox bounds (in virtual px above ground)
    const isSliding = player.slideTimer > 0 && !player.isJumping;
    const playerBottom = player.yOffset;
    const playerTop = player.yOffset + (isSliding ? 34 : 66);

    // Update obstacles & check collisions near player plane (z near 0.06)
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const obs = obstacles[i];
      obs.z -= speed * dt;

      const frontZ = obs.z;
      const backZ = obs.z + obs.lengthZ;
      const hitsZPlane = frontZ <= 0.075 && backZ >= 0.0;
      const sameLane = Math.abs(player.visualLane - obs.lane) < 0.36;

      if (hitsZPlane && sameLane && player.invulnTimer <= 0) {
        const obsBottom = obs.clearUnder ? 46 : 0;
        const obsTop = obs.clearUnder ? 96 : obs.heightPx;
        const overlapsY = playerTop > obsBottom && playerBottom < obsTop;

        if (overlapsY) {
          if (player.hoverboardTimer > 0) {
            // Hoverboard shatters obstacle and grants brief safety
            player.hoverboardTimer = 0;
            player.invulnTimer = 0.85;
            screenShake = 7;
            const p = project(obs.lane, 0.06, obs.heightPx * 0.5);
            spawnParticles(p.x, p.y, '#06d6a0', 14);
            playTone(620, 0.2, 'square', 0.07, 240);
            obstacles.splice(i, 1);
            continue;
          } else {
            const p = project(player.visualLane, 0.04, player.yOffset + 30);
            spawnParticles(p.x, p.y, '#ef476f', 18);
            triggerGameOver();
            return;
          }
        }
      }

      if (backZ < -0.15) {
        obstacles.splice(i, 1);
      }
    }

    // Update collectibles
    for (let i = collectibles.length - 1; i >= 0; i--) {
      const item = collectibles[i];
      item.z -= speed * dt;

      if (player.magnetTimer > 0 && item.kind === 'coin' && item.z < 0.55) {
        item.lane += (player.visualLane - item.lane) * Math.min(1, dt * 10);
      }

      const nearPlayerZ = item.z <= 0.11 && item.z >= -0.04;
      const nearLane = Math.abs(player.visualLane - item.lane) < 0.45;
      const nearHeight = Math.abs((player.yOffset + 32) - item.elevation) < 58;

      if (!item.collected && nearPlayerZ && nearLane && nearHeight) {
        item.collected = true;
        const p = project(item.lane, item.z, item.elevation);

        if (item.kind === 'coin') {
          coins += 1;
          score += 25;
          coinEl.textContent = String(coins);
          spawnParticles(p.x, p.y, '#ffd166', 7);
          playTone(880, 0.08, 'sine', 0.06, 1180);
        } else if (item.kind === 'magnet') {
          player.magnetTimer = 8.0;
          score += 50;
          spawnParticles(p.x, p.y, '#ef476f', 12);
          playTone(540, 0.18, 'triangle', 0.08, 840);
        } else if (item.kind === 'board') {
          player.hoverboardTimer = 7.0;
          score += 50;
          spawnParticles(p.x, p.y, '#06d6a0', 12);
          playTone(480, 0.2, 'triangle', 0.08, 920);
        }

        collectibles.splice(i, 1);
        continue;
      }

      if (item.z < -0.15) {
        collectibles.splice(i, 1);
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 320 * dt;
      pt.life -= dt;
      if (pt.life <= 0) {
        particles.splice(i, 1);
      }
    }

    if (screenShake > 0) {
      screenShake = Math.max(0, screenShake - dt * 45);
    }
  }

  function drawBackground() {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, WORLD.horizonY + 20);
    skyGrad.addColorStop(0, '#090f24');
    skyGrad.addColorStop(0.65, '#1d2d50');
    skyGrad.addColorStop(1, '#3a506b');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, WORLD.width, WORLD.horizonY + 20);

    // City skyline silhouettes
    for (const b of buildings) {
      const p = project(b.side * 1.9, b.z, 0);
      const w = 56 * p.scale;
      const h = b.height * p.scale;
      ctx.fillStyle = b.hue;
      ctx.fillRect(p.x - w * 0.5, p.y - h, w, h);
    }

    // Ground & tracks
    const groundGrad = ctx.createLinearGradient(0, WORLD.horizonY, 0, WORLD.height);
    groundGrad.addColorStop(0, '#1e2433');
    groundGrad.addColorStop(1, '#10141f');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, WORLD.horizonY, WORLD.width, WORLD.height - WORLD.horizonY);

    // Lane rails & sleepers
    for (let lane = 0; lane < WORLD.laneCount; lane++) {
      const laneOffset = lane - 1;
      const topPt = project(laneOffset, 0.96, 0);
      const botPt = project(laneOffset, 0.0, 0);

      // Left and right rails per lane
      for (const railShift of [-0.16, 0.16]) {
        const t2 = project(laneOffset + railShift, 0.96, 0);
        const b2 = project(laneOffset + railShift, 0.0, 0);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(t2.x, t2.y);
        ctx.lineTo(b2.x, b2.y);
        ctx.stroke();
      }

      // Moving railroad ties
      for (let step = 0; step < 12; step++) {
        const rawZ = 1 - ((step + trackScroll) / 12);
        const p1 = project(laneOffset - 0.22, rawZ, 0);
        const p2 = project(laneOffset + 0.22, rawZ, 0);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = Math.max(1, 3 * p1.scale);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      // Subtle lane divider shadow
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topPt.x, topPt.y);
      ctx.lineTo(botPt.x, botPt.y);
      ctx.stroke();
    }
  }

  function drawObstacles() {
    const sorted = [...obstacles].sort((a, b) => b.z - a.z);
    for (const obs of sorted) {
      const p = project(obs.lane, obs.z, 0);
      const w = 68 * p.scale;
      const h = obs.heightPx * p.scale;

      if (obs.type === 'train') {
        const rear = project(obs.lane, obs.z + obs.lengthZ, 0);
        const rw = 68 * rear.scale;
        const rh = obs.heightPx * rear.scale;

        ctx.fillStyle = '#991b1b';
        ctx.beginPath();
        ctx.moveTo(rear.x - rw * 0.5, rear.y - rh);
        ctx.lineTo(rear.x + rw * 0.5, rear.y - rh);
        ctx.lineTo(p.x + w * 0.5, p.y - h);
        ctx.lineTo(p.x - w * 0.5, p.y - h);
        ctx.closePath();
        ctx.fill();

        // Front train face
        ctx.fillStyle = obs.color;
        ctx.fillRect(p.x - w * 0.5, p.y - h, w, h);

        // Train windshield & headlight
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(p.x - w * 0.36, p.y - h * 0.82, w * 0.72, h * 0.28);
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(p.x, p.y - h * 0.25, Math.max(2, 6 * p.scale), 0, Math.PI * 2);
        ctx.fill();
      } else if (obs.type === 'low_bar') {
        // Overhead sign/bar you slide under (supported by side posts)
        const barBottom = p.y - 46 * p.scale;
        const barTop = p.y - 92 * p.scale;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = Math.max(2, 4 * p.scale);
        ctx.beginPath();
        ctx.moveTo(p.x - w * 0.52, p.y);
        ctx.lineTo(p.x - w * 0.52, barTop);
        ctx.moveTo(p.x + w * 0.52, p.y);
        ctx.lineTo(p.x + w * 0.52, barTop);
        ctx.stroke();

        ctx.fillStyle = obs.color;
        ctx.fillRect(p.x - w * 0.55, barTop, w * 1.1, barBottom - barTop);
      } else {
        // Ground barrier to jump over
        ctx.fillStyle = obs.color;
        ctx.fillRect(p.x - w * 0.46, p.y - h, w * 0.92, h);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(p.x - w * 0.4, p.y - h * 0.72, w * 0.8, h * 0.18);
        ctx.fillRect(p.x - w * 0.4, p.y - h * 0.36, w * 0.8, h * 0.18);
      }
    }
  }

  function drawCollectibles() {
    const sorted = [...collectibles].sort((a, b) => b.z - a.z);
    for (const item of sorted) {
      const p = project(item.lane, item.z, item.elevation);
      const r = Math.max(4, 13 * p.scale);

      if (item.kind === 'coin') {
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r * 0.85, r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = Math.max(1, 2 * p.scale);
        ctx.stroke();
      } else if (item.kind === 'magnet') {
        ctx.fillStyle = '#ef476f';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.max(10, Math.floor(13 * p.scale))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('M', p.x, p.y + 1);
      } else if (item.kind === 'board') {
        ctx.fillStyle = '#06d6a0';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#042f2e';
        ctx.font = `bold ${Math.max(10, Math.floor(13 * p.scale))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('B', p.x, p.y + 1);
      }
    }
  }

  function drawPlayer() {
    const groundPt = project(player.visualLane, 0.04, 0);
    const p = project(player.visualLane, 0.04, player.yOffset);

    // Shadow on tracks
    const shadowScale = Math.max(0.35, 1 - player.yOffset / 240);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(groundPt.x, groundPt.y + 2, 22 * shadowScale, 7 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    if (player.invulnTimer > 0 && Math.floor(player.invulnTimer * 16) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }

    const isSliding = player.slideTimer > 0 && !player.isJumping;
    const legSwing = Math.sin(player.runCycle) * 10;

    if (isSliding) {
      // Low rolling/sliding posture
      ctx.fillStyle = '#ff6b35';
      ctx.beginPath();
      ctx.roundRect(p.x - 24, p.y - 26, 48, 22, 10);
      ctx.fill();

      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(p.x + 16, p.y - 22, 11, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Legs
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - 7, p.y - 24);
      ctx.lineTo(p.x - 7 + legSwing, p.y - 4);
      ctx.moveTo(p.x + 7, p.y - 24);
      ctx.lineTo(p.x + 7 - legSwing, p.y - 4);
      ctx.stroke();

      // Torso hoodie
      ctx.fillStyle = '#ff6b35';
      ctx.beginPath();
      ctx.roundRect(p.x - 15, p.y - 50, 30, 28, 8);
      ctx.fill();

      // Head + cap
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 60, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#06d6a0';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 63, 12, Math.PI, Math.PI * 2);
      ctx.fill();
    }

    // Hoverboard deck when active
    if (player.hoverboardTimer > 0) {
      ctx.fillStyle = '#06d6a0';
      ctx.beginPath();
      ctx.roundRect(p.x - 26, p.y - 4, 52, 9, 5);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
  }

  function drawParticles() {
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function render() {
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const shakeX = screenShake > 0 ? (Math.random() - 0.5) * screenShake * viewScale : 0;
    const shakeY = screenShake > 0 ? (Math.random() - 0.5) * screenShake * viewScale : 0;

    ctx.translate(viewOffsetX + shakeX, viewOffsetY + shakeY);
    ctx.scale(viewScale, viewScale);

    drawBackground();
    drawCollectibles();
    drawObstacles();
    drawPlayer();
    drawParticles();

    ctx.restore();
  }

  let lastTimestamp = null;
  function loop(timestamp) {
    if (lastTimestamp === null) {
      lastTimestamp = timestamp;
    }
    const rawDelta = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;
    const dt = Math.min(rawDelta, 0.08);

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      moveLane(-1);
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      moveLane(1);
    } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
      if (gameState === STATE.MENU || gameState === STATE.GAME_OVER) {
        startRun();
      } else {
        jump();
      }
    } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      slide();
    } else if (e.key === 'h' || e.key === 'H') {
      activateHoverboard();
    } else if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      if (gameState === STATE.PLAYING) setState(STATE.PAUSED);
      else if (gameState === STATE.PAUSED) setState(STATE.PLAYING);
    }
  });

  // Touch swipe & double-tap support for mobile devices
  let touchStartX = 0;
  let touchStartY = 0;
  let lastTapTime = 0;

  canvas.addEventListener('touchstart', (e) => {
    if (!e.touches.length) return;
    const t = e.touches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;

    const now = performance.now();
    if (now - lastTapTime < 280) {
      activateHoverboard();
    }
    lastTapTime = now;
  }, { passive: true });

  canvas.addEventListener('touchend', (e) => {
    if (!e.changedTouches.length) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (Math.max(absX, absY) < 24) return;

    if (absX > absY) {
      moveLane(dx > 0 ? 1 : -1);
    } else if (dy < 0) {
      jump();
    } else {
      slide();
    }
  }, { passive: true });

  // UI buttons
  startBtn.addEventListener('click', startRun);
  restartBtn.addEventListener('click', startRun);
  restartPauseBtn.addEventListener('click', startRun);

  pauseBtn.addEventListener('click', () => {
    if (gameState === STATE.PLAYING) setState(STATE.PAUSED);
    else if (gameState === STATE.PAUSED) setState(STATE.PLAYING);
  });

  resumeBtn.addEventListener('click', () => {
    if (gameState === STATE.PAUSED) setState(STATE.PLAYING);
  });

  soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = soundEnabled ? '🔊' : '🔇';
  });
})();
