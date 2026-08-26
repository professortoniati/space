/* =========================================================================
   SPACE BATTLE — combate espacial 3D em navegador (Three.js, sem backend)
   Arquivo único de lógica do jogo. Organizado em seções:
     1. Configuração / estado global
     2. Construção da cena (estrelas, planeta, luzes)
     3. Construção de naves (jogador e inimigos) com geometrias primitivas
     4. Armas (lasers com object pooling)
     5. IA de inimigos e spawn
     6. Explosões / partículas
     7. Câmera, entrada (teclado/mouse), HUD, áudio sintetizado
     8. Loop principal (requestAnimationFrame)
   ========================================================================= */

/* -------------------------------------------------------------------------
   1. CONFIGURAÇÃO
   ------------------------------------------------------------------------- */
const CONFIG = {
  MAX_ENEMIES: 6,
  ENEMY_SPAWN_INTERVAL: 2.4,
  ENEMY_SPAWN_DIST_MIN: 220,
  ENEMY_SPAWN_DIST_MAX: 420,
  ENEMY_SPEED: 46,
  ENEMY_FIRE_RATE: 1.7,
  ENEMY_FIRE_RANGE: 260,
  ENEMY_HP: 2,

  PLAYER_MAX_SHIELD: 100,
  PLAYER_FIRE_RATE: 0.14,
  PLAYER_BASE_SPEED: 60,
  PLAYER_BOOST_SPEED: 150,
  PLAYER_MIN_SPEED: 22,
  PLAYER_STRAFE_SPEED: 46,
  AIM_TURN_RATE: 1.7,

  LASER_SPEED: 340,
  ENEMY_LASER_SPEED: 210,
  PLAYER_LASER_DAMAGE: 1,
  ENEMY_LASER_DAMAGE: 9,
  RAM_DAMAGE: 14,

  HIT_RADIUS_ENEMY: 5.5,
  HIT_RADIUS_PLAYER: 5,
  RAM_RADIUS: 7,

  WORLD_RADIUS: 1300,
  WORLD_CENTER_Y: 150,
  MIN_ALTITUDE: -60,

  PLANET_RADIUS: 900,
  PLANET_Y: -1040,
};

let scene, camera, renderer, clock;
let starfield, planetMesh;
let glowTexture;
let player;              // { group, hardpoints, glows, flames, ... }
let enemies = [];        // inimigos ativos
let bgShips = [];        // naves de fundo (decorativas)
let playerLasers = [];   // pool
let enemyLasers = [];    // pool
let explosions = [];

let gameState = 'start'; // 'start' | 'playing' | 'gameover'
let keys = {};
let mouseNDC = { x: 0, y: 0 };
let mouseDown = false;
let spawnTimer = 1.0;
let bgSpawnTimer = 2.0;
let idleAngle = 0;
let shake = { time: 0, intensity: 0 };
let audioCtx = null;

init();
animate();

/* -------------------------------------------------------------------------
   2. CENA
   ------------------------------------------------------------------------- */
function init() {
  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 9000);
  camera.position.set(0, 220, 320);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x03050a, 1);
  document.getElementById('game-container').appendChild(renderer.domElement);

  clock = new THREE.Clock();
  glowTexture = createGlowTexture();

  // Luzes: dramática, com luz principal quente e contra-luz fria
  scene.add(new THREE.HemisphereLight(0x6fb0dc, 0x0a0a14, 0.55));
  const sun = new THREE.DirectionalLight(0xfff2df, 1.4);
  sun.position.set(500, 700, 250);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x3fa8ff, 0.55);
  rim.position.set(-600, -150, -450);
  scene.add(rim);

  starfield = createStarfield();
  planetMesh = createPlanet();
  createNebulaHaze();

  // Pools de projéteis (object pooling)
  playerLasers = createLaserPool(36, 0x7dfff0);
  enemyLasers = createLaserPool(28, 0xff5a45);

  // Nave do jogador
  const playerFighter = createFighter({ primary: 0x2e5a7a, accent: 0x8fe8ff, glow: 0x7dfff0, scale: 1 });
  player = {
    group: playerFighter.group,
    hardpoints: playerFighter.hardpoints,
    glows: playerFighter.glows,
    flames: playerFighter.flames,
    hardpointToggle: 0,
    speed: CONFIG.PLAYER_BASE_SPEED,
    yaw: 0,
    pitch: 0,
    roll: 0,
    shield: CONFIG.PLAYER_MAX_SHIELD,
    score: 0,
    kills: 0,
    fireCooldown: 0,
  };
  player.group.position.set(0, CONFIG.WORLD_CENTER_Y, 0);
  scene.add(player.group);

  bindInput();
  window.addEventListener('resize', onResize);

  hideLoadingScreen();
}

function createGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function createStarfield() {
  const count = 6000;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 2600 + Math.random() * 1400;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 2 - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 2.1, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.9 });
  const points = new THREE.Points(geo, mat);
  scene.add(points);
  return points;
}

// Névoa colorida distante só para dar atmosfera dramática (alguns sprites grandes e discretos)
function createNebulaHaze() {
  const colors = [0x2255aa, 0x552e77, 0x1a3a55];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.SpriteMaterial({
      map: glowTexture, color: colors[i], transparent: true, opacity: 0.12,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const sprite = new THREE.Sprite(mat);
    const scale = 1800 + Math.random() * 900;
    sprite.scale.set(scale, scale, 1);
    sprite.position.set((Math.random() - 0.5) * 3000, (Math.random() - 0.5) * 1200, (Math.random() - 0.5) * 3000 - 1200);
    scene.add(sprite);
  }
}

// Textura procedural (canvas 2D) para o planeta / megaestrutura tecnológica
function createPlanetTexture() {
  const w = 1024, h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0a121c';
  ctx.fillRect(0, 0, w, h);

  // grade de painéis
  const cell = 26;
  ctx.strokeStyle = 'rgba(100,160,200,0.28)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += cell) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y <= h; y += cell) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  // painéis iluminados aleatórios (janelas / luzes técnicas)
  for (let i = 0; i < 700; i++) {
    const x = Math.floor(Math.random() * (w / cell)) * cell;
    const y = Math.floor(Math.random() * (h / cell)) * cell;
    const r = Math.random();
    if (r > 0.88) {
      ctx.fillStyle = `rgba(130,225,255,${0.18 + Math.random() * 0.35})`;
      ctx.fillRect(x, y, cell * (1 + Math.floor(Math.random() * 2)), cell);
    } else if (r > 0.78) {
      ctx.fillStyle = `rgba(255,190,110,${0.15 + Math.random() * 0.25})`;
      ctx.fillRect(x, y, cell, cell);
    }
  }

  // faixas estruturais escuras (juntas / anéis do casco)
  ctx.fillStyle = 'rgba(3,6,10,0.55)';
  for (let i = 0; i < 7; i++) {
    const y = Math.random() * h;
    ctx.fillRect(0, y, w, 5 + Math.random() * 9);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createPlanet() {
  const geo = new THREE.SphereGeometry(CONFIG.PLANET_RADIUS, 48, 32);
  const mat = new THREE.MeshStandardMaterial({
    map: createPlanetTexture(),
    emissive: 0x1c3a52,
    emissiveIntensity: 0.25,
    roughness: 0.9,
    metalness: 0.1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, CONFIG.PLANET_Y, -300);
  scene.add(mesh);
  return mesh;
}

/* -------------------------------------------------------------------------
   3. NAVES (jogador e inimigos usam a mesma fábrica)
   ------------------------------------------------------------------------- */
function createFighter(opts) {
  const scale = opts.scale || 1;
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: opts.primary, metalness: 0.7, roughness: 0.3 });
  const accentMat = new THREE.MeshStandardMaterial({ color: opts.accent, metalness: 0.5, roughness: 0.4, emissive: opts.accent, emissiveIntensity: 0.2 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, metalness: 0.9, roughness: 0.15, emissive: 0x224466, emissiveIntensity: 0.5 });

  // Fuselagem (cone apontando para frente = -Z)
  const fuselage = new THREE.Mesh(new THREE.ConeGeometry(0.85, 4.4, 8), bodyMat);
  fuselage.rotation.x = -Math.PI / 2;
  group.add(fuselage);

  // Cockpit
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 8), glassMat);
  cockpit.position.set(0, 0.35, -0.4);
  group.add(cockpit);

  // Asas
  const wingGeo = new THREE.BoxGeometry(3.2, 0.12, 1.5);
  const wingL = new THREE.Mesh(wingGeo, accentMat);
  wingL.position.set(-1.85, -0.05, 0.1);
  wingL.rotation.z = 0.16;
  group.add(wingL);
  const wingR = new THREE.Mesh(wingGeo, accentMat);
  wingR.position.set(1.85, -0.05, 0.1);
  wingR.rotation.z = -0.16;
  group.add(wingR);

  // Estabilizador traseiro
  const finGeo = new THREE.BoxGeometry(0.12, 1.1, 1.1);
  const fin = new THREE.Mesh(finGeo, accentMat);
  fin.position.set(0, 0.7, 1.1);
  group.add(fin);

  // Motores + chamas + brilho (nas pontas das asas, na traseira)
  const engineGeo = new THREE.CylinderGeometry(0.3, 0.36, 1.0, 8);
  const flameGeo = new THREE.ConeGeometry(0.26, 1.6, 8);
  const glows = [];
  const flames = [];
  const hardpoints = [];

  [-1.85, 1.85].forEach((x) => {
    const engine = new THREE.Mesh(engineGeo, bodyMat);
    engine.rotation.x = Math.PI / 2;
    engine.position.set(x, -0.05, 1.15);
    group.add(engine);

    const flameMat = new THREE.MeshBasicMaterial({ color: opts.glow, transparent: true, opacity: 0.85, fog: false });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(x, -0.05, 1.9);
    group.add(flame);
    flames.push(flame);

    const glowMat = new THREE.SpriteMaterial({ map: glowTexture, color: opts.glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(1.4, 1.4, 1.4);
    glow.position.set(x, -0.05, 1.8);
    group.add(glow);
    glows.push(glow);

    // ponto de disparo (frente da nave, na ponta da asa correspondente)
    hardpoints.push(new THREE.Vector3(x * 0.94, -0.05, -2.0 * scale));
  });

  group.scale.setScalar(scale);

  return { group, hardpoints, glows, flames };
}

/* -------------------------------------------------------------------------
   4. LASERS (pool de objetos — sem criar/destruir geometria em runtime)
   ------------------------------------------------------------------------- */
function createLaserPool(size, color) {
  const pool = [];
  const geo = new THREE.CylinderGeometry(0.11, 0.11, 4.2, 6);
  geo.rotateX(Math.PI / 2);
  for (let i = 0; i < size; i++) {
    const mat = new THREE.MeshBasicMaterial({ color, fog: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;

    const glowMat = new THREE.SpriteMaterial({ map: glowTexture, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.9 });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(1.1, 1.1, 1.1);
    mesh.add(glow);

    scene.add(mesh);
    pool.push({ mesh, velocity: new THREE.Vector3(), active: false, life: 0 });
  }
  return pool;
}

function fireLaser(ship, isPlayer) {
  const pool = isPlayer ? playerLasers : enemyLasers;
  const slot = pool.find((l) => !l.active);
  if (!slot) return;

  ship.hardpointToggle = 1 - (ship.hardpointToggle || 0);
  const localHP = ship.hardpoints[ship.hardpointToggle];
  const worldPos = localHP.clone().applyQuaternion(ship.group.quaternion).add(ship.group.position);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.group.quaternion);

  slot.active = true;
  slot.mesh.visible = true;
  slot.mesh.position.copy(worldPos);
  slot.mesh.quaternion.copy(ship.group.quaternion);
  slot.velocity.copy(forward).multiplyScalar(isPlayer ? CONFIG.LASER_SPEED : CONFIG.ENEMY_LASER_SPEED);
  slot.life = 2.4;

  playSound(isPlayer ? 'laser' : 'enemyLaser');
}

function updateLasers(delta) {
  [playerLasers, enemyLasers].forEach((pool) => {
    for (const l of pool) {
      if (!l.active) continue;
      l.mesh.position.addScaledVector(l.velocity, delta);
      l.life -= delta;
      if (l.life <= 0 || l.mesh.position.distanceTo(player.group.position) > 2600) {
        l.active = false;
        l.mesh.visible = false;
      }
    }
  });
}

/* -------------------------------------------------------------------------
   5. INIMIGOS
   ------------------------------------------------------------------------- */
function spawnEnemy() {
  if (enemies.length >= CONFIG.MAX_ENEMIES || gameState !== 'playing') return;

  const fighter = createFighter({ primary: 0x7a2e2e, accent: 0xff8855, glow: 0xff6644, scale: 1 });
  scene.add(fighter.group);

  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(player.group.quaternion);
  const dist = CONFIG.ENEMY_SPAWN_DIST_MIN + Math.random() * (CONFIG.ENEMY_SPAWN_DIST_MAX - CONFIG.ENEMY_SPAWN_DIST_MIN);
  const randomAxis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
  const dir = forward.clone().applyAxisAngle(randomAxis, Math.random() * 1.1).normalize();

  const pos = player.group.position.clone().addScaledVector(dir, dist);
  pos.y = Math.max(pos.y, CONFIG.MIN_ALTITUDE + 20);

  fighter.group.position.copy(pos);

  enemies.push({
    group: fighter.group,
    hardpoints: fighter.hardpoints,
    hardpointToggle: 0,
    hp: CONFIG.ENEMY_HP,
    fireCooldown: 0.8 + Math.random() * 1.2,
    ramCooldown: 0,
    orbitPhase: Math.random() * Math.PI * 2,
  });
}

function updateEnemies(delta) {
  const playerPos = player.group.position;

  for (let i = enemies.length - 1; i >= 0; i--) {
    const enemy = enemies[i];
    const toPlayer = playerPos.clone().sub(enemy.group.position);
    const dist = toPlayer.length();

    let targetPoint;
    if (dist > 130) {
      targetPoint = playerPos;
    } else {
      enemy.orbitPhase += delta * 0.65;
      const r = 85;
      targetPoint = playerPos.clone().add(new THREE.Vector3(
        Math.cos(enemy.orbitPhase) * r,
        Math.sin(enemy.orbitPhase * 0.7) * 18,
        Math.sin(enemy.orbitPhase) * r
      ));
    }

    const desiredDir = targetPoint.clone().sub(enemy.group.position).normalize();
    const lookMatrix = new THREE.Matrix4().lookAt(enemy.group.position, enemy.group.position.clone().add(desiredDir), new THREE.Vector3(0, 1, 0));
    const targetQuat = new THREE.Quaternion().setFromRotationMatrix(lookMatrix);
    enemy.group.quaternion.slerp(targetQuat, Math.min(1, delta * 2.4));

    const enemyForward = new THREE.Vector3(0, 0, -1).applyQuaternion(enemy.group.quaternion);
    enemy.group.position.addScaledVector(enemyForward, CONFIG.ENEMY_SPEED * delta);
    enemy.group.position.y = Math.max(enemy.group.position.y, CONFIG.MIN_ALTITUDE);

    // disparo
    enemy.fireCooldown -= delta;
    const facing = enemyForward.dot(toPlayer.clone().normalize());
    if (enemy.fireCooldown <= 0 && dist < CONFIG.ENEMY_FIRE_RANGE && facing > 0.45 && gameState === 'playing') {
      fireLaser(enemy, false);
      enemy.fireCooldown = CONFIG.ENEMY_FIRE_RATE * (0.65 + Math.random() * 0.7);
    }

    // colisão por aproximação (ram)
    enemy.ramCooldown -= delta;
    if (dist < CONFIG.RAM_RADIUS && enemy.ramCooldown <= 0) {
      damagePlayer(CONFIG.RAM_DAMAGE);
      enemy.ramCooldown = 1.4;
    }
  }
}

/* -------------------------------------------------------------------------
   Naves de fundo — puramente decorativas, sem colisão, dão sensação de
   batalha acontecendo ao redor (como na imagem de referência).
   ------------------------------------------------------------------------- */
function spawnBackgroundShip() {
  if (bgShips.length > 3 || gameState === 'gameover') return;
  const tint = Math.random() < 0.5 ? { primary: 0x2e4a6a, accent: 0x8fe8ff, glow: 0x66aaff } : { primary: 0x6a2e2e, accent: 0xff8855, glow: 0xff6644 };
  const fighter = createFighter({ ...tint, scale: 1.3 });
  scene.add(fighter.group);

  const side = Math.random() < 0.5 ? -1 : 1;
  const y = 60 + Math.random() * 320;
  const z = -700 - Math.random() * 700;
  fighter.group.position.set(side * 1300, y, z);
  fighter.group.rotation.y = side > 0 ? Math.PI / 2 + 0.25 : -Math.PI / 2 - 0.25;

  bgShips.push({ group: fighter.group, vx: -side * (35 + Math.random() * 25), life: 0 });
}

function updateBackgroundShips(delta) {
  for (let i = bgShips.length - 1; i >= 0; i--) {
    const s = bgShips[i];
    s.group.position.x += s.vx * delta;
    s.life += delta;
    if (s.life > 45 || Math.abs(s.group.position.x) > 1500) {
      scene.remove(s.group);
      bgShips.splice(i, 1);
    }
  }
}

/* -------------------------------------------------------------------------
   6. COLISÕES / EXPLOSÕES
   ------------------------------------------------------------------------- */
function checkCollisions() {
  // lasers do jogador vs inimigos
  for (const l of playerLasers) {
    if (!l.active) continue;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const enemy = enemies[i];
      if (l.mesh.position.distanceTo(enemy.group.position) < CONFIG.HIT_RADIUS_ENEMY) {
        l.active = false;
        l.mesh.visible = false;
        damageEnemy(enemy, i, CONFIG.PLAYER_LASER_DAMAGE);
        break;
      }
    }
  }

  // lasers inimigos vs jogador
  for (const l of enemyLasers) {
    if (!l.active) continue;
    if (l.mesh.position.distanceTo(player.group.position) < CONFIG.HIT_RADIUS_PLAYER) {
      l.active = false;
      l.mesh.visible = false;
      damagePlayer(CONFIG.ENEMY_LASER_DAMAGE);
    }
  }
}

function damageEnemy(enemy, index, dmg) {
  enemy.hp -= dmg;
  if (enemy.hp <= 0) {
    spawnExplosion(enemy.group.position, 0xff8855);
    scene.remove(enemy.group);
    enemies.splice(index, 1);
    player.score += 100;
    player.kills += 1;
    playSound('explosion');
    updateHUD();
  } else {
    playSound('hit');
  }
}

function damagePlayer(dmg) {
  if (gameState !== 'playing') return;
  player.shield = Math.max(0, player.shield - dmg);
  triggerHitFlash();
  triggerShake(0.35);
  playSound('hit');
  updateHUD();
  if (player.shield <= 0) {
    endGame();
  }
}

function spawnExplosion(position, color) {
  const count = 24;
  const positions = new Float32Array(count * 3);
  const velocities = [];
  for (let i = 0; i < count; i++) {
    positions[i * 3] = position.x;
    positions[i * 3 + 1] = position.y;
    positions[i * 3 + 2] = position.z;
    const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    velocities.push(dir.multiplyScalar(18 + Math.random() * 38));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color, size: 3.4, map: glowTexture, transparent: true, opacity: 1,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, fog: false,
  });
  const points = new THREE.Points(geo, mat);
  scene.add(points);

  const entry = { points, velocities, life: 0, maxLife: 0.85 };

  if (explosions.length < 5) {
    const flash = new THREE.PointLight(color, 7, 140);
    flash.position.copy(position);
    scene.add(flash);
    entry.flash = flash;
  }

  explosions.push(entry);
}

function updateExplosions(delta) {
  for (let i = explosions.length - 1; i >= 0; i--) {
    const ex = explosions[i];
    ex.life += delta;
    const t = ex.life / ex.maxLife;
    const posAttr = ex.points.geometry.getAttribute('position');
    for (let p = 0; p < ex.velocities.length; p++) {
      posAttr.array[p * 3] += ex.velocities[p].x * delta;
      posAttr.array[p * 3 + 1] += ex.velocities[p].y * delta - delta * 6; // leve queda
      posAttr.array[p * 3 + 2] += ex.velocities[p].z * delta;
    }
    posAttr.needsUpdate = true;
    ex.points.material.opacity = Math.max(0, 1 - t);

    if (ex.flash) {
      ex.flash.intensity = Math.max(0, 7 * (1 - t * 2.5));
    }

    if (ex.life >= ex.maxLife) {
      scene.remove(ex.points);
      if (ex.flash) scene.remove(ex.flash);
      explosions.splice(i, 1);
    }
  }
}

/* -------------------------------------------------------------------------
   7. JOGADOR / CÂMERA / ENTRADA / HUD / ÁUDIO
   ------------------------------------------------------------------------- */
function updatePlayer(delta) {
  // Mira com o mouse: posição normalizada da tela vira alvo de yaw/pitch
  player.yaw -= mouseNDC.x * CONFIG.AIM_TURN_RATE * delta;
  player.pitch -= mouseNDC.y * CONFIG.AIM_TURN_RATE * delta * 0.8;
  player.pitch = Math.max(-1.0, Math.min(1.0, player.pitch));

  const keyRoll = (keys['KeyA'] ? 0.55 : 0) + (keys['KeyD'] ? -0.55 : 0);
  const targetRoll = -mouseNDC.x * 0.55 + keyRoll;
  player.roll += (targetRoll - player.roll) * Math.min(1, delta * 4);

  const euler = new THREE.Euler(player.pitch, player.yaw, player.roll, 'YXZ');
  player.group.quaternion.setFromEuler(euler);

  // aceleração (W/S) suavizada
  let targetSpeed = CONFIG.PLAYER_BASE_SPEED;
  if (keys['KeyW']) targetSpeed = CONFIG.PLAYER_BOOST_SPEED;
  else if (keys['KeyS']) targetSpeed = CONFIG.PLAYER_MIN_SPEED;
  player.speed += (targetSpeed - player.speed) * Math.min(1, delta * 2.2);

  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(player.group.quaternion);
  player.group.position.addScaledVector(forward, player.speed * delta);

  // deslocamento lateral (estrafego)
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(player.group.quaternion);
  if (keys['KeyA']) player.group.position.addScaledVector(right, -CONFIG.PLAYER_STRAFE_SPEED * delta);
  if (keys['KeyD']) player.group.position.addScaledVector(right, CONFIG.PLAYER_STRAFE_SPEED * delta);

  // limites do mundo (área de combate contida acima do planeta)
  const center = new THREE.Vector3(0, CONFIG.WORLD_CENTER_Y, 0);
  const offset = player.group.position.clone().sub(center);
  if (offset.length() > CONFIG.WORLD_RADIUS) {
    offset.setLength(CONFIG.WORLD_RADIUS);
    player.group.position.copy(center).add(offset);
  }
  if (player.group.position.y < CONFIG.MIN_ALTITUDE) player.group.position.y = CONFIG.MIN_ALTITUDE;

  // brilho/chama dos motores reage à velocidade (sensação de velocidade)
  const speedT = (player.speed - CONFIG.PLAYER_MIN_SPEED) / (CONFIG.PLAYER_BOOST_SPEED - CONFIG.PLAYER_MIN_SPEED);
  const glowScale = 0.9 + speedT * 1.3;
  player.glows.forEach((g) => g.scale.set(glowScale, glowScale, glowScale));
  player.flames.forEach((f) => f.scale.set(1, 1, 0.5 + speedT * 2.6));

  // disparo contínuo enquanto ESPAÇO ou botão do mouse estiverem pressionados
  player.fireCooldown -= delta;
  if ((keys['Space'] || mouseDown) && player.fireCooldown <= 0) {
    fireLaser(player, true);
    player.fireCooldown = CONFIG.PLAYER_FIRE_RATE;
  }
}

function updateCameraFollow(delta) {
  const localOffset = new THREE.Vector3(0, 6.5, 15.5);
  const desired = localOffset.clone().applyQuaternion(player.group.quaternion).add(player.group.position);
  camera.position.lerp(desired, Math.min(1, delta * 5));

  const lookLocal = new THREE.Vector3(0, 2.2, -40);
  const lookTarget = lookLocal.applyQuaternion(player.group.quaternion).add(player.group.position);
  camera.lookAt(lookTarget);

  if (shake.time > 0) {
    camera.position.x += (Math.random() - 0.5) * shake.intensity;
    camera.position.y += (Math.random() - 0.5) * shake.intensity;
    shake.time -= delta;
  }
}

function updateIdleCamera(delta) {
  idleAngle += delta * 0.045;
  const r = 260;
  camera.position.set(Math.sin(idleAngle) * r, 100 + Math.sin(idleAngle * 0.6) * 22, Math.cos(idleAngle) * r - 30);
  camera.lookAt(0, 50, -220);
}

function triggerShake(intensity) {
  shake.time = Math.max(shake.time, 0.25);
  shake.intensity = Math.max(shake.intensity, intensity);
}

function triggerHitFlash() {
  const flash = document.getElementById('hit-flash');
  flash.style.transition = 'none';
  flash.style.opacity = '1';
  requestAnimationFrame(() => {
    flash.style.transition = 'opacity .35s ease';
    flash.style.opacity = '0';
  });
  const vign = document.getElementById('damage-vignette');
  vign.classList.add('active');
  clearTimeout(vign._t);
  vign._t = setTimeout(() => vign.classList.remove('active'), 350);
}

/* ---- entrada ---- */
function bindInput() {
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'Enter' && gameState === 'start') startGame();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  window.addEventListener('mousemove', (e) => {
    mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNDC.y = (e.clientY / window.innerHeight) * 2 - 1;
  });
  window.addEventListener('mousedown', () => {
    if (gameState === 'start') { startGame(); return; }
    if (gameState === 'playing') mouseDown = true;
  });
  window.addEventListener('mouseup', () => { mouseDown = false; });
  window.addEventListener('touchstart', () => { if (gameState === 'playing') mouseDown = true; }, { passive: true });
  window.addEventListener('touchend', () => { mouseDown = false; }, { passive: true });

  document.getElementById('start-button').addEventListener('click', startGame);
  document.getElementById('restart-button').addEventListener('click', restartGame);
}

/* ---- HUD ---- */
function updateHUD() {
  const shieldPct = Math.max(0, Math.round(player.shield));
  document.getElementById('shield-value').textContent = shieldPct + '%';
  const fill = document.getElementById('shield-bar-fill');
  fill.style.width = shieldPct + '%';
  fill.classList.toggle('low', shieldPct <= 30);

  document.getElementById('score-value').textContent = String(player.score).padStart(4, '0');
  document.getElementById('kills-value').textContent = String(player.kills).padStart(2, '0');

  const speedPct = ((player.speed - CONFIG.PLAYER_MIN_SPEED) / (CONFIG.PLAYER_BOOST_SPEED - CONFIG.PLAYER_MIN_SPEED)) * 100;
  document.getElementById('speed-bar-fill').style.width = Math.max(4, Math.min(100, speedPct)) + '%';
}

function hideLoadingScreen() {
  const el = document.getElementById('loading-screen');
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => { el.style.display = 'none'; }, 500);
  }, 250);
}

/* ---- áudio sintetizado (sem arquivos externos) ---- */
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
  } else if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function playSound(type) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;

  if (type === 'laser' || type === 'enemyLaser') {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain); gain.connect(audioCtx.destination);
    const startFreq = type === 'laser' ? 950 : 620;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.22, now + 0.13);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.start(now); osc.stop(now + 0.15);
  } else if (type === 'hit') {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.type = 'square';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.1);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.start(now); osc.stop(now + 0.12);
  } else if (type === 'explosion') {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.4);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.start(now); osc.stop(now + 0.46);

    const bufferSize = Math.floor(audioCtx.sampleRate * 0.3);
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    const noiseGain = audioCtx.createGain();
    noiseGain.gain.setValueAtTime(0.14, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    noise.connect(noiseGain); noiseGain.connect(audioCtx.destination);
    noise.start(now);
  }
}

/* ---- ciclo de jogo ---- */
function resetGameState() {
  // remove inimigos e naves de fundo
  enemies.forEach((e) => scene.remove(e.group));
  enemies = [];
  bgShips.forEach((s) => scene.remove(s.group));
  bgShips = [];
  explosions.forEach((ex) => { scene.remove(ex.points); if (ex.flash) scene.remove(ex.flash); });
  explosions = [];

  [playerLasers, enemyLasers].forEach((pool) => pool.forEach((l) => { l.active = false; l.mesh.visible = false; }));

  player.group.position.set(0, CONFIG.WORLD_CENTER_Y, 0);
  player.yaw = 0; player.pitch = 0; player.roll = 0;
  player.group.quaternion.identity();
  player.speed = CONFIG.PLAYER_BASE_SPEED;
  player.shield = CONFIG.PLAYER_MAX_SHIELD;
  player.score = 0;
  player.kills = 0;
  player.fireCooldown = 0;

  spawnTimer = 0.6;
  bgSpawnTimer = 1.5;
  shake.time = 0;

  updateHUD();
}

function startGame() {
  ensureAudio();
  if (gameState === 'playing') return;
  resetGameState();
  document.getElementById('start-screen').classList.add('hidden');
  document.getElementById('gameover-screen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  gameState = 'playing';
}

function restartGame() {
  startGame();
}

function endGame() {
  gameState = 'gameover';
  spawnExplosion(player.group.position.clone(), 0x8fe8ff);
  playSound('explosion');
  document.getElementById('final-score').textContent = String(player.score).padStart(4, '0');
  document.getElementById('final-kills').textContent = String(player.kills).padStart(2, '0');
  document.getElementById('hud').classList.add('hidden');
  document.getElementById('gameover-screen').classList.remove('hidden');
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

/* -------------------------------------------------------------------------
   8. LOOP PRINCIPAL
   ------------------------------------------------------------------------- */
function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);

  starfield.rotation.y += delta * 0.002;
  planetMesh.rotation.y += delta * 0.01;

  if (gameState === 'playing') {
    updatePlayer(delta);
    updateEnemies(delta);
    updateLasers(delta);
    checkCollisions();

    spawnTimer -= delta;
    if (spawnTimer <= 0) {
      spawnEnemy();
      spawnTimer = CONFIG.ENEMY_SPAWN_INTERVAL * (0.7 + Math.random() * 0.6);
    }
    bgSpawnTimer -= delta;
    if (bgSpawnTimer <= 0) {
      spawnBackgroundShip();
      bgSpawnTimer = 5 + Math.random() * 6;
    }
    updateBackgroundShips(delta);
    updateExplosions(delta);
    updateCameraFollow(delta);
  } else if (gameState === 'start') {
    updateIdleCamera(delta);
    updateBackgroundShips(delta);
    bgSpawnTimer -= delta;
    if (bgSpawnTimer <= 0) { spawnBackgroundShip(); bgSpawnTimer = 4 + Math.random() * 4; }
    updateExplosions(delta);
  } else if (gameState === 'gameover') {
    updateExplosions(delta);
    updateBackgroundShips(delta);
  }

  renderer.render(scene, camera);
}
