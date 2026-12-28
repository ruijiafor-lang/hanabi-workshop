/**
 * 用途：《花火职人：传统礼花弹手作室》主渲染与物理仿真引擎。
 * 关键业务规则：
 * 1. 四道真实工序闭环：
 *    - 工序壹（CRAFT）：五寸牛皮纸壳横剖面排布三圈矿物星珠（外环親星 24 颗、中环中星 16 颗、内芯芯星 8 颗），支持单指划弧落珠或整圈填入；
 *    - 工序贰（SEAL）：倾撒籾殻（谷壳缓冲层）、合上上半球纸壳、单指滑动缠紧湿牛皮纸封条（紙貼り）并贴上和纸玉名札；
 *    - 工序叁/肆（NIGHT）：寒江零点炮台装入五寸铸铁打上筒，点燃速火线，出膛旋转升空，按 3D 球面坐标绽放，还原 ~0.58s 真实声速差、硝烟受光照亮及江面波光倒影。
 * 2. 所有动画与弹道速度均使用帧间秒数 dt 归一化，保证 60Hz 与 120Hz ProMotion 屏幕轨迹速度完全一致。
 * 非直观处理说明：
 * - 为避免星珠全空时玩家直接合壳导致空包弹，若点击合壳时槽位少于 8 颗，会自动按当前选中矿物补齐外环与内芯，确保每次升空都有饱满的割物几何切面。
 */

import {
  MINERALS,
  MINERAL_MAP,
  RINGS,
  SHELL_PATTERNS,
  MASTER_PRESETS,
} from './pyro-data.js';
import { audio } from './audio.js';

const canvas = document.getElementById('studioCanvas');
const ctx = canvas.getContext('2d');

const dom = {
  stageSubtitle: document.getElementById('stageSubtitle'),
  telemetryLeft: document.getElementById('telemetryLeft'),
  telemetryRight: document.getElementById('telemetryRight'),
  acousticToast: document.getElementById('acousticToast'),
  presetToggleBtn: document.getElementById('presetToggleBtn'),
  soundToggleBtn: document.getElementById('soundToggleBtn'),
  presetSheet: document.getElementById('presetSheet'),
  closePresetBtn: document.getElementById('closePresetBtn'),
  presetGrid: document.getElementById('presetGrid'),
  craftDock: document.getElementById('craftDock'),
  sealDock: document.getElementById('sealDock'),
  launchDock: document.getElementById('launchDock'),
  patternTabs: document.getElementById('patternTabs'),
  coatShiftToggle: document.getElementById('coatShiftToggle'),
  clearShellBtn: document.getElementById('clearShellBtn'),
  mineralTray: document.getElementById('mineralTray'),
  shellTitleInput: document.getElementById('shellTitleInput'),
  toSealStageBtn: document.getElementById('toSealStageBtn'),
  backToCraftBtn: document.getElementById('backToCraftBtn'),
  quickFinishSealBtn: document.getElementById('quickFinishSealBtn'),
  launchGuideText: document.getElementById('launchGuideText'),
  newShellBtn: document.getElementById('newShellBtn'),
  keepsakeBtn: document.getElementById('keepsakeBtn'),
  launchActionBtn: document.getElementById('launchActionBtn'),
  keepsakeModal: document.getElementById('keepsakeModal'),
  keepsakeCanvas: document.getElementById('keepsakeCanvas'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  closeModalBtn2: document.getElementById('closeModalBtn2'),
  downloadKeepsakeBtn: document.getElementById('downloadKeepsakeBtn'),
};

const state = {
  width: 390,
  height: 520,
  dpr: 1,
  stage: 'CRAFT', // 'CRAFT' | 'SEAL' | 'NIGHT'
  selectedMineralId: MINERALS[0].id,
  patternId: SHELL_PATTERNS[0].id,
  coatShift: true,
  // 槽位存储：slots[ringKey] = Array(slotCount).fill(null | { mineralId, coatId, dropAnim })
  slots: {},
  hullParticles: [],
  seal: {
    hullPourProgress: 0,
    lidCloseProgress: 0,
    tapeProgress: 0, // 0..1 缠绕牛皮纸进度
    lastTickStep: 0,
    dragging: false,
    lastX: 0,
  },
  night: {
    phase: 'READY_LOAD', // 'READY_LOAD' | 'LOADED' | 'FUSE_LIT' | 'ASCENDING' | 'BLOOMING'
    shellDragY: 0,
    isDraggingShell: false,
    loadAnim: 0, // 0..1 滑入炮筒
    fuseProgress: 0, // 0..1 导火索燃烧
    fuseSparks: [],
    muzzleFlash: 0,
    ascendingShell: null,
    skyFlash: 0,
    shockwaveRing: null,
    stars: [],
    subShells: [],
    smokePuffs: [],
    embers: [],
    bloomCount: 0,
    peakCaptured: false,
    peakSnapshotCanvas: null,
    toastTimer: 0,
    backgroundStars: [],
    cityWindows: [],
    snowflakes: [],
  },
  pointerDown: false,
  woodPatternCanvas: null,
};

/** 初始化三圈星珠空槽并默认载入第一组名匠配方（让首屏即呈现真实剖面细节，玩家可随时清空或改星） */
function initSlots() {
  for (const ring of RINGS) {
    state.slots[ring.key] = Array.from({ length: ring.slotCount }, () => null);
  }
  applyPreset(MASTER_PRESETS[0], false);
}

function countPlacedStars() {
  let total = 0;
  for (const ring of RINGS) {
    for (const s of state.slots[ring.key]) {
      if (s) total++;
    }
  }
  return total;
}

function getMaxStars() {
  return RINGS.reduce((acc, r) => acc + r.slotCount, 0);
}

/** 生成暗桧木桌面纹理离屏缓存，避免每帧重复计算纹理 */
function buildWoodTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#171514';
  g.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const wave = Math.sin(y * 0.08) * 6 + Math.cos(y * 0.025) * 4;
    g.strokeStyle = y % 6 === 0 ? 'rgba(212, 174, 118, 0.032)' : 'rgba(8, 7, 6, 0.24)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(85, y + wave, 170, y - wave, 256, y);
    g.stroke();
  }
  state.woodPatternCanvas = c;
}

/** 初始化冬夜寒江远景星辰、对岸微光窗格与细雪 */
function initNightScenery() {
  state.night.backgroundStars = Array.from({ length: 58 }, () => ({
    u: Math.random(),
    v: Math.random() * 0.64,
    r: 0.5 + Math.random() * 1.15,
    twinkle: Math.random() * Math.PI * 2,
  }));

  const windows = [];
  for (let i = 0; i < 42; i++) {
    windows.push({
      u: 0.04 + (i / 42) * 0.92 + (Math.random() - 0.5) * 0.012,
      h: 8 + Math.random() * 26,
      w: 7 + Math.random() * 13,
      lit: Math.random() > 0.28,
      warm: Math.random() > 0.35 ? '#f5c77e' : '#9ec5e8',
    });
  }
  state.night.cityWindows = windows;

  state.night.snowflakes = Array.from({ length: 28 }, () => ({
    u: Math.random(),
    v: Math.random(),
    speed: 0.015 + Math.random() * 0.022,
    drift: (Math.random() - 0.5) * 0.018,
    size: 0.8 + Math.random() * 1.4,
  }));
}

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  state.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  state.width = Math.max(300, Math.floor(rect.width));
  state.height = Math.max(260, Math.floor(rect.height));
  canvas.width = Math.floor(state.width * state.dpr);
  canvas.height = Math.floor(state.height * state.dpr);
}

/** 获取工作台礼花弹剖面圆心与半径 */
function getShellGeometry() {
  const cx = state.width * 0.5;
  const cy = state.height * 0.51;
  const outerR = Math.min(state.width * 0.39, state.height * 0.38, 164);
  const cavityR = outerR * 0.84; // 扣除 7 层牛皮纸壁厚后的装药内腔半径
  return { cx, cy, outerR, cavityR };
}

/** 套用名匠预设配方 */
function applyPreset(preset, withSound = true) {
  state.patternId = preset.patternId;
  state.coatShift = preset.coatShift;
  dom.coatShiftToggle.checked = state.coatShift;

  for (const ring of RINGS) {
    const mId = preset.rings[ring.key] || MINERALS[0].id;
    const altCoat = preset.rings.inner || 'ti_silver';
    state.slots[ring.key] = Array.from({ length: ring.slotCount }, (_, idx) => {
      // 千轮或变色配方让外环呈现精致交替或双层包衣
      let chosen = mId;
      if (preset.id === 'midnight_senrin' && ring.key === 'outer') {
        const cycle = ['sr_crimson', 'cu_azure', 'na_amber', 'ba_emerald'];
        chosen = cycle[idx % cycle.length];
      }
      return {
        mineralId: chosen,
        coatId: state.coatShift && chosen !== altCoat ? altCoat : null,
        dropAnim: 1,
      };
    });
  }
  if (withSound) audio.playPelletDrop(1.05);
  syncPatternTabsUI();
  updateTelemetry();
}

/** 在指定圈层的某个槽位放入星珠 */
function placeStarInSlot(ringKey, slotIndex, mineralId, playSfx = true) {
  const ringSlots = state.slots[ringKey];
  if (!ringSlots || slotIndex < 0 || slotIndex >= ringSlots.length) return false;

  const existing = ringSlots[slotIndex];
  // 变色包衣逻辑：开启掛け星且之前放的是另一种矿物时，形成外层引色包衣；否则用琥珀金/钛闪作引光层
  let coatId = null;
  if (state.coatShift) {
    if (existing && existing.mineralId !== mineralId) {
      coatId = existing.mineralId;
    } else {
      coatId = mineralId === 'kamuro_gold' ? 'ti_silver' : 'kamuro_gold';
    }
  }

  const changed = !existing || existing.mineralId !== mineralId || existing.coatId !== coatId;
  if (!changed) return false;

  ringSlots[slotIndex] = {
    mineralId,
    coatId,
    dropAnim: 0,
  };
  if (playSfx) {
    const pitch = ringKey === 'inner' ? 1.24 : ringKey === 'middle' ? 1.08 : 0.96;
    audio.playPelletDrop(pitch);
  }
  updateTelemetry();
  return true;
}

/** 整圈填入当前选中矿物 */
function fillEntireRing(ringKey) {
  const ring = RINGS.find((r) => r.key === ringKey);
  if (!ring) return;
  for (let i = 0; i < ring.slotCount; i++) {
    placeStarInSlot(ringKey, i, state.selectedMineralId, false);
  }
  audio.playPelletDrop(ringKey === 'inner' ? 1.2 : 1.0);
  updateTelemetry();
}

/** 根据手指在纸壳剖面内的坐标定位最近的同心圈槽位并嵌入星珠 */
function handleCraftPointerAt(x, y) {
  const { cx, cy, cavityR } = getShellGeometry();
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > cavityR * 0.96 || dist < cavityR * 0.16) return;

  const ratio = dist / cavityR;
  let nearestRing = RINGS[0];
  let bestDiff = Infinity;
  for (const r of RINGS) {
    const d = Math.abs(ratio - r.radiusRatio);
    if (d < bestDiff) {
      bestDiff = d;
      nearestRing = r;
    }
  }
  if (bestDiff > 0.17) return;

  let angle = Math.atan2(dy, dx);
  if (angle < 0) angle += Math.PI * 2;
  const step = (Math.PI * 2) / nearestRing.slotCount;
  const idx = Math.round(angle / step) % nearestRing.slotCount;
  placeStarInSlot(nearestRing.key, idx, state.selectedMineralId, true);
}

/** 进入工序贰：撒入籾殻缓冲并准备缠绕牛皮纸封条 */
function enterSealStage() {
  if (countPlacedStars() < 8) {
    fillEntireRing('outer');
    fillEntireRing('inner');
  }
  state.stage = 'SEAL';
  state.seal.hullPourProgress = 0;
  state.seal.lidCloseProgress = 0;
  state.seal.tapeProgress = 0;
  state.seal.lastTickStep = 0;

  // 生成籾殻（金黄谷壳颗粒）填充视觉点阵
  state.hullParticles = Array.from({ length: 130 }, () => {
    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * 0.9;
    return {
      a,
      rr,
      rot: Math.random() * Math.PI,
      delay: Math.random() * 0.45,
    };
  });

  audio.playRiceHullPour();
  syncStagePanels();
}

/** 进入工序叁：寒江跨年炮台 */
function enterNightStage() {
  state.stage = 'NIGHT';
  state.night.phase = 'READY_LOAD';
  state.night.shellDragY = 0;
  state.night.isDraggingShell = false;
  state.night.loadAnim = 0;
  state.night.fuseProgress = 0;
  state.night.ascendingShell = null;
  state.night.stars = [];
  state.night.subShells = [];
  state.night.smokePuffs = [];
  state.night.embers = [];
  state.night.peakCaptured = false;
  dom.keepsakeBtn.hidden = true;
  dom.launchActionBtn.disabled = false;
  dom.launchActionBtn.textContent = '装筒 · 点燃速火线';
  dom.launchGuideText.innerHTML =
    '单指将五寸玉<strong>向下滑入铸铁打上筒</strong>，或直接点右侧按钮装填点火。';
  syncStagePanels();
}

/** 装入迫击炮筒并点燃速火线 */
function triggerLoadAndIgnite() {
  const n = state.night;
  if (n.phase === 'READY_LOAD') {
    n.phase = 'LOADED';
    n.loadAnim = 0;
    audio.playMortarLoad();
    dom.launchActionBtn.textContent = '速火线引燃中…';
    dom.launchActionBtn.disabled = true;
    dom.launchGuideText.innerHTML =
      '五寸玉已落座筒底黑火药室，<strong>速火线引燃中</strong>，升至天顶可轻点屏幕卡点开花。';
  } else if (n.phase === 'BLOOMING' && n.stars.length < 25 && n.subShells.length === 0) {
    // 允许在同一片跨年夜空连续复刻试放当前礼花弹
    n.phase = 'LOADED';
    n.loadAnim = 0;
    audio.playMortarLoad();
    dom.launchActionBtn.textContent = '再放一发 · 引燃中…';
    dom.launchActionBtn.disabled = true;
  }
}

/** 迫击炮出膛升空 */
function fireMortarShell() {
  const n = state.night;
  n.phase = 'ASCENDING';
  n.muzzleFlash = 1;
  audio.playMortarLaunch();

  const mortarX = state.width * 0.5;
  const mortarTopY = getHorizonY() + 18;
  const targetY = state.height * 0.235;
  const flightDist = Math.max(150, mortarTopY - targetY);
  const gravity = 155; // px/s²
  // v0² = 2 * g * h，到达天顶恰好速度趋零
  const vy0 = -Math.sqrt(2 * gravity * flightDist);

  n.ascendingShell = {
    x: mortarX,
    y: mortarTopY,
    vx: (Math.random() - 0.5) * 14,
    vy: vy0,
    gravity,
    targetY,
    age: 0,
    trail: [],
  };

  // 筒口出膛白烟
  for (let i = 0; i < 10; i++) {
    n.smokePuffs.push({
      x: mortarX + (Math.random() - 0.5) * 18,
      y: mortarTopY - Math.random() * 10,
      vx: (Math.random() - 0.5) * 26,
      vy: -18 - Math.random() * 34,
      r: 8 + Math.random() * 10,
      grow: 14,
      alpha: 0.34,
      life: 0,
      maxLife: 2.1 + Math.random() * 0.8,
    });
  }

  dom.launchActionBtn.disabled = false;
  dom.launchActionBtn.textContent = '天顶卡点开花';
}

function getHorizonY() {
  return state.height * 0.72;
}

/**
 * 3D 球面割物开花核心解算：
 * 将工序壹中玩家排布在 2D 纸壳横剖面上的每一颗星珠映射到真实 3D 球壳坐标，赋予风阻、引光变色与声速延迟。
 */
function detonateShellAt(bx, by, manualPerfect = false) {
  const n = state.night;
  n.phase = 'BLOOMING';
  n.ascendingShell = null;
  n.bloomCount += 1;
  n.peakCaptured = false;

  const patternId = state.patternId;
  const isSenrin = patternId === 'senrin_bouquet';
  const isKamuro = patternId === 'kamuro_willow';
  const isSaturn = patternId === 'dosei_ring';

  // 模拟爆炸高度 185~205m，冬夜 0°C 声速 331.5m/s -> 声光延迟约 0.56~0.61s
  const altitudeMeters = Math.round(186 + (1 - by / Math.max(1, getHorizonY())) * 24);
  const acousticDelay = Number((altitudeMeters / 331.5).toFixed(2));

  n.skyFlash = isSenrin ? 0.42 : 1.0;
  n.shockwaveRing = {
    x: bx,
    y: by,
    r: 6,
    maxR: Math.min(state.width, state.height) * (manualPerfect ? 0.48 : 0.42),
    alpha: 0.55,
  };

  showAcousticToast(
    `${manualPerfect ? '天顶绝佳开花 · ' : ''}高度 ${altitudeMeters}m · 强光先至（声波 +${acousticDelay}s 抵达）`,
    acousticDelay
  );

  // 检查是否含有海绵钛粉以决定尾段爆闪噼啪声
  let hasCrackle = false;
  for (const r of RINGS) {
    for (const s of state.slots[r.key]) {
      if (s && MINERAL_MAP[s.mineralId]?.crackle) hasCrackle = true;
    }
  }
  audio.scheduleSkyBoom(acousticDelay, { hasCrackle, isSenrin });

  // 母壳中心硝烟团（会被周围燃烧的星珠动态照亮）
  for (let i = 0; i < 16; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 8 + Math.random() * 34;
    n.smokePuffs.push({
      x: bx + (Math.random() - 0.5) * 14,
      y: by + (Math.random() - 0.5) * 14,
      vx: Math.cos(ang) * spd + 6, // 微弱江风右吹
      vy: Math.sin(ang) * spd * 0.7 - 4,
      r: 16 + Math.random() * 20,
      grow: 16 + Math.random() * 10,
      alpha: 0.24 + Math.random() * 0.12,
      life: 0,
      maxLife: 4.2 + Math.random() * 1.8,
    });
  }

  const baseBurstSpeed = Math.min(state.width, state.height) * (manualPerfect ? 0.54 : 0.49);

  if (isSenrin) {
    // 千轮小花：母壳暗裂抛出 9 枚迟发小割玉，0.32~0.68s 后各自绽放成精致小菊花
    const chosenMinerals = [];
    for (const r of RINGS) {
      for (const s of state.slots[r.key]) {
        if (s) chosenMinerals.push(s.mineralId);
      }
    }
    const pool = chosenMinerals.length ? chosenMinerals : ['sr_crimson', 'cu_azure', 'na_amber'];

    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const radSpd = baseBurstSpeed * (0.32 + (k % 3) * 0.16);
      n.subShells.push({
        x: bx,
        y: by,
        vx: Math.cos(a) * radSpd,
        vy: Math.sin(a) * radSpd * 0.85 - 12,
        fuseLeft: 0.34 + (k % 4) * 0.09 + Math.random() * 0.05,
        mineralId: pool[k % pool.length],
      });
    }
  } else {
    // 球壳 3D 投射：保留用户在 2D 剖面排布的极角 θ，并搭配多层球面纬度角 φ 形成饱满立体割物球
    const tiltX = 0.52; // 土星环 3D 俯仰倾角
    const tiltZ = -0.26;

    for (const ring of RINGS) {
      const ringSlots = state.slots[ring.key];
      // 外环铺 3 层球面纬度、中环铺 2 层（土星模式则收束为单层赤道环）、内芯铺 2 层
      const elevationLayers =
        isSaturn && ring.key === 'middle'
          ? [0]
          : ring.key === 'outer'
          ? [-0.62, 0, 0.62]
          : [-0.46, 0.46];

      ringSlots.forEach((slot, idx) => {
        if (!slot) return;
        const mineral = MINERAL_MAP[slot.mineralId] || MINERALS[0];
        const coatMineral = slot.coatId ? MINERAL_MAP[slot.coatId] : null;
        const thetaBase = (idx / ring.slotCount) * Math.PI * 2;

        elevationLayers.forEach((phi, layerIdx) => {
          const theta = thetaBase + (layerIdx % 2 === 1 ? Math.PI / ring.slotCount : 0);
          let dx3 = Math.cos(phi) * Math.cos(theta);
          let dy3 = Math.sin(phi);
          let dz3 = Math.cos(phi) * Math.sin(theta);

          if (isSaturn && ring.key === 'middle') {
            // 赤道环位于 XZ 平面，绕 X 与 Z 轴做 3D 旋转呈现真实透视椭圆环
            const rx = Math.cos(theta) * 1.18;
            const ry = 0;
            const rz = Math.sin(theta) * 1.18;
            const y1 = ry * Math.cos(tiltX) - rz * Math.sin(tiltX);
            const z1 = ry * Math.sin(tiltX) + rz * Math.cos(tiltX);
            dx3 = rx * Math.cos(tiltZ) - y1 * Math.sin(tiltZ);
            dy3 = rx * Math.sin(tiltZ) + y1 * Math.cos(tiltZ);
            dz3 = z1;
          }

          const speedJitter = 0.965 + Math.random() * 0.07;
          const speed = baseBurstSpeed * ring.burstSpeedScale * speedJitter;

          spawnStarParticle({
            x: bx,
            y: by,
            vx: dx3 * speed,
            vy: dy3 * speed,
            depth: dz3,
            mineral,
            coatMineral,
            isKamuro,
          });
        });
      });
    }
  }

  dom.keepsakeBtn.hidden = false;
  dom.launchActionBtn.disabled = false;
  dom.launchActionBtn.textContent = '再放一发';
  dom.launchGuideText.innerHTML =
    '零点花火已升空绽放。可点<strong>「花火手帖」</strong>保存剖面与夜空合影，或回工坊改配新星珠。';
}

function spawnStarParticle({ x, y, vx, vy, depth = 0, mineral, coatMineral, isKamuro, scale = 1 }) {
  const burnDur =
    mineral.burnDuration * (isKamuro ? 1.28 : 1.0) * (0.9 + Math.random() * 0.22) * scale;
  state.night.stars.push({
    x,
    y,
    vx,
    vy,
    depth,
    mineral,
    coatMineral,
    age: 0,
    maxAge: burnDur,
    drag: isKamuro ? Math.min(mineral.drag, 1.55) : mineral.drag,
    gravity: 66 * mineral.gravityScale * (isKamuro ? 1.2 : 1.0),
    trail: [],
    maxTrail: isKamuro ? Math.max(24, mineral.trailLength) : mineral.trailLength,
    phaseOffset: Math.random() * Math.PI * 2,
    size: (1.85 + (depth + 1) * 0.48) * scale,
  });
}

function showAcousticToast(msg, delaySec) {
  dom.acousticToast.hidden = false;
  dom.acousticToast.textContent = msg;
  clearTimeout(state.night.toastTimer);
  state.night.toastTimer = setTimeout(() => {
    dom.acousticToast.textContent = `声波抵达 · 远空胸腔共鸣回响（+${delaySec}s 真实声速差）`;
    state.night.toastTimer = setTimeout(() => {
      dom.acousticToast.hidden = true;
    }, 2400);
  }, Math.max(120, delaySec * 1000));
}

/** 每帧物理状态更新（dt 单位：秒） */
function updatePhysics(dt) {
  // 工序壹星珠落槽回弹动画
  if (state.stage === 'CRAFT') {
    for (const r of RINGS) {
      for (const s of state.slots[r.key]) {
        if (s && s.dropAnim < 1) {
          s.dropAnim = Math.min(1, s.dropAnim + dt * 5.5);
        }
      }
    }
    return;
  }

  // 工序贰撒入谷壳与上盖合拢动画
  if (state.stage === 'SEAL') {
    if (state.seal.hullPourProgress < 1) {
      state.seal.hullPourProgress = Math.min(1, state.seal.hullPourProgress + dt * 1.45);
    } else if (state.seal.lidCloseProgress < 1) {
      state.seal.lidCloseProgress = Math.min(1, state.seal.lidCloseProgress + dt * 1.65);
    }
    return;
  }

  // 工序叁/肆：寒江跨年夜空物理更新
  const n = state.night;
  for (const flake of n.snowflakes) {
    flake.v = (flake.v + flake.speed * dt) % 1;
    flake.u = (flake.u + flake.drift * dt + 1) % 1;
  }

  if (n.phase === 'LOADED') {
    n.loadAnim = Math.min(1, n.loadAnim + dt * 2.3);
    if (n.loadAnim >= 1) {
      n.phase = 'FUSE_LIT';
      n.fuseProgress = 0;
      audio.startFuseHiss(1.1);
    }
  } else if (n.phase === 'FUSE_LIT') {
    n.fuseProgress = Math.min(1, n.fuseProgress + dt * 0.92);
    // 速火线喷溅火星粒子
    const tip = getFuseTipPosition(n.fuseProgress);
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 2.2;
      const spd = 35 + Math.random() * 65;
      n.fuseSparks.push({
        x: tip.x,
        y: tip.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.18 + Math.random() * 0.16,
      });
    }
    if (n.fuseProgress >= 1) {
      fireMortarShell();
    }
  } else if (n.phase === 'ASCENDING' && n.ascendingShell) {
    const sh = n.ascendingShell;
    sh.age += dt;
    sh.trail.unshift({ x: sh.x, y: sh.y });
    if (sh.trail.length > 18) sh.trail.pop();

    sh.x += sh.vx * dt;
    sh.y += sh.vy * dt;
    sh.vy += sh.gravity * dt;

    // 升空尾星掉落细碎炭火余烬
    if (Math.random() < 0.75) {
      n.embers.push({
        x: sh.x + (Math.random() - 0.5) * 3,
        y: sh.y + 4,
        vx: (Math.random() - 0.5) * 18,
        vy: 15 + Math.random() * 28,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.3,
      });
    }

    // 抵达天顶（垂直速度转正或抵达目标高度）由时限信管自动引爆
    if (sh.vy >= -6 || sh.y <= sh.targetY) {
      detonateShellAt(sh.x, sh.y, false);
    }
  }

  n.muzzleFlash = Math.max(0, n.muzzleFlash - dt * 5.2);
  n.skyFlash = Math.max(0, n.skyFlash - dt * 2.6);

  if (n.shockwaveRing) {
    n.shockwaveRing.r += (n.shockwaveRing.maxR - n.shockwaveRing.r) * Math.min(1, dt * 6.5);
    n.shockwaveRing.alpha -= dt * 0.95;
    if (n.shockwaveRing.alpha <= 0.01) n.shockwaveRing = null;
  }

  // 更新导火索火星
  for (let i = n.fuseSparks.length - 1; i >= 0; i--) {
    const p = n.fuseSparks[i];
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 180 * dt;
    if (p.life >= p.maxLife) n.fuseSparks.splice(i, 1);
  }

  // 更新千轮迟发小割玉
  for (let i = n.subShells.length - 1; i >= 0; i--) {
    const sub = n.subShells[i];
    sub.fuseLeft -= dt;
    sub.vx *= Math.exp(-1.5 * dt);
    sub.vy = sub.vy * Math.exp(-1.5 * dt) + 42 * dt;
    sub.x += sub.vx * dt;
    sub.y += sub.vy * dt;
    if (sub.fuseLeft <= 0) {
      const m = MINERAL_MAP[sub.mineralId] || MINERALS[0];
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2 + Math.random() * 0.15;
        const elev = (Math.random() - 0.5) * 1.1;
        const spd = (52 + Math.random() * 24) * Math.cos(elev);
        spawnStarParticle({
          x: sub.x,
          y: sub.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd + Math.sin(elev) * 28,
          depth: Math.sin(elev),
          mineral: m,
          coatMineral: null,
          isKamuro: false,
          scale: 0.72,
        });
      }
      n.subShells.splice(i, 1);
    }
  }

  // 更新主星珠弹道（指数风阻衰减 + 重力下垂 + 炭火拖尾）
  let peakReady = false;
  for (let i = n.stars.length - 1; i >= 0; i--) {
    const st = n.stars[i];
    st.age += dt;
    if (st.age >= st.maxAge) {
      n.stars.splice(i, 1);
      continue;
    }
    if (st.age > 0.58 && st.age < 0.85) peakReady = true;

    st.trail.unshift({ x: st.x, y: st.y });
    if (st.trail.length > st.maxTrail) st.trail.pop();

    const damp = Math.exp(-st.drag * dt);
    st.vx = st.vx * damp + 3.5 * dt; // 高空微风
    st.vy = st.vy * damp + st.gravity * dt;
    st.x += st.vx * dt;
    st.y += st.vy * dt;

    // 锦冠松炭偶发飘落细微金烬
    if (st.mineral.id === 'kamuro_gold' && Math.random() < 0.14) {
      n.embers.push({
        x: st.x,
        y: st.y,
        vx: (Math.random() - 0.5) * 10 + 4,
        vy: 14 + Math.random() * 22,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.4,
      });
    }
  }

  // 在绽放最饱满的一瞬抓拍夜空帧，用于生成《花火职人手帖》纪念卡
  if (peakReady && !n.peakCaptured && n.stars.length > 16) {
    captureNightPeakSnapshot();
    n.peakCaptured = true;
  }

  // 更新余烬与高空硝烟
  for (let i = n.embers.length - 1; i >= 0; i--) {
    const e = n.embers[i];
    e.life += dt;
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    if (e.life >= e.maxLife) n.embers.splice(i, 1);
  }

  for (let i = n.smokePuffs.length - 1; i >= 0; i--) {
    const sm = n.smokePuffs[i];
    sm.life += dt;
    sm.x += sm.vx * dt;
    sm.y += sm.vy * dt;
    sm.vx *= Math.exp(-0.7 * dt);
    sm.vy *= Math.exp(-0.9 * dt);
    sm.r += sm.grow * dt;
    if (sm.life >= sm.maxLife) n.smokePuffs.splice(i, 1);
  }
}

function captureNightPeakSnapshot() {
  if (!state.night.peakSnapshotCanvas) {
    state.night.peakSnapshotCanvas = document.createElement('canvas');
  }
  const snap = state.night.peakSnapshotCanvas;
  snap.width = canvas.width;
  snap.height = canvas.height;
  const sctx = snap.getContext('2d');
  sctx.drawImage(canvas, 0, 0);
}

/** 计算星珠在生命周期 tRatio (0..1) 时的真实燃烧颜色：引光炭火 -> 包衣引色 -> 矿物主焰色 -> 暗红熄灭 */
function computeStarRgb(star, tRatio) {
  const m = star.mineral;
  let r;
  let g;
  let b;

  if (tRatio < 0.12) {
    // 口薬（黑火药引光层）初燃暖白金光
    const k = tRatio / 0.12;
    const target = star.coatMineral ? star.coatMineral.primaryRgb : m.primaryRgb;
    r = 255 + (target[0] - 255) * k;
    g = 232 + (target[1] - 232) * k;
    b = 188 + (target[2] - 188) * k;
  } else if (star.coatMineral && tRatio < 0.44) {
    // 掛け星双色包衣过渡层
    const k = Math.max(0, (tRatio - 0.24) / 0.2);
    const c1 = star.coatMineral.primaryRgb;
    const c2 = m.primaryRgb;
    r = c1[0] + (c2[0] - c1[0]) * k;
    g = c1[1] + (c2[1] - c1[1]) * k;
    b = c1[2] + (c2[2] - c1[2]) * k;
  } else {
    const k = Math.min(1, (tRatio - 0.44) / 0.56);
    const c1 = m.primaryRgb;
    const c2 = m.secondaryRgb;
    r = c1[0] + (c2[0] - c1[0]) * k;
    g = c1[1] + (c2[1] - c1[1]) * k;
    b = c1[2] + (c2[2] - c1[2]) * k;
  }
  return [Math.round(r), Math.round(g), Math.round(b)];
}

/** 主渲染入口 */
function render() {
  ctx.save();
  ctx.scale(state.dpr, state.dpr);

  if (state.stage === 'CRAFT') {
    renderWorkbenchBackdrop();
    const { cx, cy, outerR, cavityR } = getShellGeometry();
    drawShellCrossSection(ctx, cx, cy, outerR, cavityR, true);
  } else if (state.stage === 'SEAL') {
    renderWorkbenchBackdrop();
    renderSealStage();
  } else {
    renderNightStage();
  }

  ctx.restore();
}

/** 绘制暗房桧木工作台、青石垫板与顶光暗角 */
function renderWorkbenchBackdrop() {
  const { width: w, height: h } = state;
  if (state.woodPatternCanvas) {
    const pat = ctx.createPattern(state.woodPatternCanvas, 'repeat');
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.fillStyle = '#161413';
    ctx.fillRect(0, 0, w, h);
  }

  // 青石板手作垫与黄铜标尺刻线
  const padMargin = 16;
  const padX = padMargin;
  const padY = 38;
  const padW = w - padMargin * 2;
  const padH = h - 52;

  ctx.fillStyle = 'rgba(20, 22, 27, 0.86)';
  roundRect(ctx, padX, padY, padW, padH, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(210, 174, 116, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 四角黄铜标尺微刻线
  ctx.strokeStyle = 'rgba(210, 174, 116, 0.35)';
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(210, 174, 116, 0.55)';
  ctx.fillText('五寸割物玉 · 断面図 (1:1)', padX + 12, padY + 18);

  for (let i = 0; i <= 10; i++) {
    const tx = padX + 14 + i * 12;
    const len = i % 5 === 0 ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(tx, padY + padH - 8);
    ctx.lineTo(tx, padY + padH - 8 - len);
    ctx.stroke();
  }

  // 钨丝台灯暖光聚光与四周暗角
  const lamp = ctx.createRadialGradient(w * 0.44, h * 0.42, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  lamp.addColorStop(0, 'rgba(255, 218, 162, 0.08)');
  lamp.addColorStop(0.65, 'rgba(0, 0, 0, 0)');
  lamp.addColorStop(1, 'rgba(0, 0, 0, 0.58)');
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, w, h);
}

/**
 * 绘制真实五寸礼花弹横剖面（既用于主工作台，也复用于纪念手帖蓝图）
 */
function drawShellCrossSection(targetCtx, cx, cy, outerR, cavityR, showLabels = true) {
  targetCtx.save();

  // 底部木质玉台托圈（玉台）与立体投影
  targetCtx.beginPath();
  targetCtx.arc(cx + 6, cy + 12, outerR * 1.03, 0, Math.PI * 2);
  targetCtx.fillStyle = 'rgba(0, 0, 0, 0.56)';
  targetCtx.fill();

  // 七层牛皮纸叠糊外壳（玉皮）截面纹理
  const kraftGrad = targetCtx.createRadialGradient(
    cx - outerR * 0.25,
    cy - outerR * 0.25,
    cavityR * 0.9,
    cx,
    cy,
    outerR
  );
  kraftGrad.addColorStop(0, '#c8a372');
  kraftGrad.addColorStop(0.55, '#a88253');
  kraftGrad.addColorStop(1, '#755633');

  targetCtx.beginPath();
  targetCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
  targetCtx.fillStyle = kraftGrad;
  targetCtx.fill();

  // 绘制 6 道同心牛皮纸层叠切口细纹
  for (let i = 1; i <= 6; i++) {
    const r = cavityR + ((outerR - cavityR) * i) / 7;
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, r, 0, Math.PI * 2);
    targetCtx.strokeStyle = i % 2 === 0 ? 'rgba(65, 43, 22, 0.45)' : 'rgba(235, 206, 165, 0.22)';
    targetCtx.lineWidth = 0.9;
    targetCtx.stroke();
  }

  // 内腔黑火药割药与谷壳混合底床（割薬 · 籾殻）
  const cavityGrad = targetCtx.createRadialGradient(cx, cy, 4, cx, cy, cavityR);
  cavityGrad.addColorStop(0, '#272629');
  cavityGrad.addColorStop(0.7, '#1d1c1f');
  cavityGrad.addColorStop(1, '#141316');

  targetCtx.beginPath();
  targetCtx.arc(cx, cy, cavityR, 0, Math.PI * 2);
  targetCtx.fillStyle = cavityGrad;
  targetCtx.fill();

  // 内腔火药细颗粒与微量谷壳肌理（确定性伪随机点，不闪烁）
  for (let i = 0; i < 160; i++) {
    const a = i * 2.39996; // 黄金角螺旋均匀分布
    const rr = Math.sqrt((i + 0.5) / 160) * cavityR * 0.94;
    const px = cx + Math.cos(a) * rr;
    targetCtx.fillStyle = i % 7 === 0 ? 'rgba(196, 158, 96, 0.28)' : 'rgba(255, 255, 255, 0.05)';
    const py = cy + Math.sin(a) * rr;
    targetCtx.fillRect(px, py, 1.5, 1.5);
  }

  // 底部延入球心的时限导火管（親導 / 時限信管）截面
  targetCtx.save();
  targetCtx.strokeStyle = '#b9935b';
  targetCtx.lineWidth = 6;
  targetCtx.beginPath();
  targetCtx.moveTo(cx, cy + outerR + 10);
  targetCtx.lineTo(cx, cy + cavityR * 0.14);
  targetCtx.stroke();

  targetCtx.strokeStyle = '#3a2c1c';
  targetCtx.lineWidth = 2.4;
  targetCtx.beginPath();
  targetCtx.moveTo(cx, cy + outerR + 10);
  targetCtx.lineTo(cx, cy + cavityR * 0.14);
  targetCtx.stroke();
  targetCtx.restore();

  // 三圈同心和纸隔圈（星込め定位槽）与星珠
  for (const ring of RINGS) {
    const ringR = cavityR * ring.radiusRatio;
    const pelletR = Math.max(4.4, cavityR * ring.pelletRadiusRatio);

    // 和纸分圈细线
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, ringR, 0, Math.PI * 2);
    targetCtx.strokeStyle = 'rgba(218, 188, 140, 0.18)';
    targetCtx.setLineDash([3, 4]);
    targetCtx.lineWidth = 1;
    targetCtx.stroke();
    targetCtx.setLineDash([]);

    const slots = state.slots[ring.key];
    for (let i = 0; i < ring.slotCount; i++) {
      const a = (i / ring.slotCount) * Math.PI * 2;
      const sx = cx + Math.cos(a) * ringR;
      const sy = cy + Math.sin(a) * ringR;
      const slot = slots[i];

      if (!slot) {
        // 空凹槽
        targetCtx.beginPath();
        targetCtx.arc(sx, sy, pelletR * 0.78, 0, Math.PI * 2);
        targetCtx.fillStyle = 'rgba(8, 8, 10, 0.52)';
        targetCtx.fill();
        targetCtx.strokeStyle = 'rgba(210, 174, 116, 0.18)';
        targetCtx.lineWidth = 0.8;
        targetCtx.stroke();
        continue;
      }

      const mineral = MINERAL_MAP[slot.mineralId] || MINERALS[0];
      const coat = slot.coatId ? MINERAL_MAP[slot.coatId] : null;
      const scale = 0.75 + 0.25 * Math.sin(slot.dropAnim * Math.PI * 0.5);
      const r = pelletR * scale;

      // 星珠投影
      targetCtx.beginPath();
      targetCtx.arc(sx + 1.2, sy + 1.6, r, 0, Math.PI * 2);
      targetCtx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      targetCtx.fill();

      // 外层黑火药口薬包裹的深色球体 + 内部矿物盐结晶微光核
      const pGrad = targetCtx.createRadialGradient(
        sx - r * 0.3,
        sy - r * 0.3,
        r * 0.1,
        sx,
        sy,
        r
      );
      pGrad.addColorStop(0, mineral.coreFleck);
      pGrad.addColorStop(0.46, mineral.pelletColor);
      pGrad.addColorStop(1, '#19181b');

      targetCtx.beginPath();
      targetCtx.arc(sx, sy, r, 0, Math.PI * 2);
      targetCtx.fillStyle = pGrad;
      targetCtx.fill();

      // 若开启双层包衣（掛け星），绘制真实的包衣剖面细环
      if (coat) {
        targetCtx.beginPath();
        targetCtx.arc(sx, sy, r * 0.86, 0, Math.PI * 2);
        targetCtx.strokeStyle = coat.coreFleck;
        targetCtx.globalAlpha = 0.65;
        targetCtx.lineWidth = 1.2;
        targetCtx.stroke();
        targetCtx.globalAlpha = 1;
      } else {
        targetCtx.beginPath();
        targetCtx.arc(sx, sy, r, 0, Math.PI * 2);
        targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        targetCtx.lineWidth = 0.7;
        targetCtx.stroke();
      }
    }
  }

  // 中心点火芯（芯割薬）
  targetCtx.beginPath();
  targetCtx.arc(cx, cy, cavityR * 0.14, 0, Math.PI * 2);
  targetCtx.fillStyle = '#2d2520';
  targetCtx.fill();
  targetCtx.strokeStyle = 'rgba(210, 174, 116, 0.48)';
  targetCtx.lineWidth = 1.1;
  targetCtx.stroke();

  if (showLabels) {
    // 传统工艺引线标注
    targetCtx.font = '10.5px "Songti SC", serif';
    targetCtx.fillStyle = 'rgba(235, 218, 188, 0.76)';
    targetCtx.strokeStyle = 'rgba(210, 174, 116, 0.36)';
    targetCtx.lineWidth = 0.9;

    const lx = cx + outerR * 0.72;
    const ly = cy - outerR * 0.72;
    targetCtx.beginPath();
    targetCtx.moveTo(lx, ly);
    targetCtx.lineTo(cx + outerR + 12, cy - outerR * 0.92);
    targetCtx.stroke();
    targetCtx.fillText('七层牛皮玉皮', Math.min(state.width - 82, cx + outerR * 0.55), cy - outerR * 0.96);

    const pat = SHELL_PATTERNS.find((p) => p.id === state.patternId);
    if (pat) {
      targetCtx.fillStyle = 'rgba(210, 174, 116, 0.85)';
      targetCtx.font = '11px "Songti SC", serif';
      targetCtx.textAlign = 'center';
      targetCtx.fillText(`${pat.name} · ${pat.jpTag}`, cx, cy + outerR + 28);
      targetCtx.textAlign = 'left';
    }
  }

  targetCtx.restore();
}

/** 工序贰渲染：撒籾殻缓冲、上半球合玉、湿牛皮纸胶带缠绕 + 和纸玉名札 */
function renderSealStage() {
  const { cx, cy, outerR, cavityR } = getShellGeometry();
  const { hullPourProgress, lidCloseProgress, tapeProgress } = state.seal;

  // 底层先画已排好的剖面
  drawShellCrossSection(ctx, cx, cy, outerR, cavityR, false);

  // 1. 籾殻（谷壳颗粒）缓冲层覆盖
  if (hullPourProgress > 0) {
    ctx.save();
    for (const h of state.hullParticles) {
      const localP = Math.max(0, Math.min(1, (hullPourProgress - h.delay) / 0.55));
      if (localP <= 0) continue;
      const r = h.rr * cavityR;
      const hx = cx + Math.cos(h.a) * r;
      const hy = cy + Math.sin(h.a) * r - (1 - localP) * 26;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(h.rot);
      ctx.fillStyle = `rgba(208, 172, 104, ${0.72 * localP})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.3, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // 2. 上半球牛皮纸壳合拢为完整立体球形礼花弹
  if (lidCloseProgress > 0) {
    ctx.save();
    const offsetY = (1 - lidCloseProgress) * -90;
    ctx.globalAlpha = Math.min(1, lidCloseProgress * 1.15);

    const sphereY = cy + offsetY;
    const sphereGrad = ctx.createRadialGradient(
      cx - outerR * 0.34,
      sphereY - outerR * 0.36,
      outerR * 0.1,
      cx,
      sphereY,
      outerR
    );
    sphereGrad.addColorStop(0, '#d8b483');
    sphereGrad.addColorStop(0.55, '#ad8656');
    sphereGrad.addColorStop(1, '#5e4427');

    ctx.beginPath();
    ctx.arc(cx, sphereY, outerR, 0, Math.PI * 2);
    ctx.fillStyle = sphereGrad;
    ctx.fill();

    // 赤道合缝线
    ctx.beginPath();
    ctx.ellipse(cx, sphereY, outerR * 0.99, outerR * 0.16, 0, 0, Math.PI);
    ctx.strokeStyle = 'rgba(48, 30, 14, 0.72)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 3. 湿牛皮纸封条（紙貼り）随玩家左右滑动一圈圈裹紧球体
    const strips = Math.floor(tapeProgress * 14);
    for (let i = 0; i < strips; i++) {
      const ang = ((i - 6.5) / 14) * 1.15;
      ctx.save();
      ctx.translate(cx, sphereY);
      ctx.rotate(ang * 0.25);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(182, 138, 86, 0.74)' : 'rgba(156, 114, 65, 0.68)';
      roundRect(ctx, -outerR * 0.94, -13 + (i % 3) * 4, outerR * 1.88, 22, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(84, 56, 28, 0.35)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    }

    // 顶部提绳环与速火线导管 + 竖排和纸玉名札
    if (lidCloseProgress >= 0.98) {
      // 顶部麻绳提环
      ctx.beginPath();
      ctx.arc(cx, sphereY - outerR - 6, 12, Math.PI * 0.9, Math.PI * 2.1);
      ctx.strokeStyle = '#c9a66b';
      ctx.lineWidth = 3;
      ctx.stroke();

      // 和纸玉名札（传统竖版白麻纸黑字朱印标签）
      const tagW = 46;
      const tagH = 114;
      const tagX = cx - tagW / 2;
      const tagY = sphereY - tagH / 2 + 4;
      ctx.fillStyle = '#efe6d5';
      roundRect(ctx, tagX, tagY, tagW, tagH, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(110, 82, 48, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // 朱红小方印
      ctx.strokeStyle = '#b93b2d';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 9, tagY + tagH - 24, 18, 16);
      ctx.fillStyle = '#b93b2d';
      ctx.font = 'bold 9px "Songti SC", serif';
      ctx.textAlign = 'center';
      ctx.fillText('五寸', cx, tagY + tagH - 12);

      // 竖排题字
      const title = (dom.shellTitleInput.value || '二零二七').replace(/\s+/g, '').slice(0, 6);
      ctx.fillStyle = '#1d1a17';
      ctx.font = '600 13px "Songti SC", serif';
      for (let c = 0; c < title.length; c++) {
        ctx.fillText(title[c], cx, tagY + 20 + c * 15);
      }
      ctx.textAlign = 'left';
    }

    ctx.restore();
  }

  // 封条气密进度指示条
  const pct = Math.round(tapeProgress * 100);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '12px "Songti SC", serif';
  ctx.fillStyle = '#e7d8be';
  ctx.fillText(
    pct >= 100
      ? '紙貼り完固（气密 100% · 开花真圆度极佳）'
      : `单指在球面左右滑动缠紧封条 · 气密度 ${pct}%`,
    cx,
    cy + outerR + 36
  );
  ctx.restore();
}

/** 获取速火线燃烧端实时坐标 */
function getFuseTipPosition(progress) {
  const mortarX = state.width * 0.5;
  const mortarTopY = getHorizonY() + 18;
  // 导火索从筒外侧 (mortarX + 34, mortarTopY + 24) 弯过筒口入内
  const p0 = { x: mortarX + 36, y: mortarTopY + 26 };
  const p1 = { x: mortarX + 24, y: mortarTopY - 12 };
  const p2 = { x: mortarX + 2, y: mortarTopY + 4 };
  const t = Math.max(0, Math.min(1, progress));
  const inv = 1 - t;
  return {
    x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
    y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
  };
}

/** 工序叁/肆渲染：寒江零点夜空、远岸灯火、五寸铸铁打上筒、立体星珠光谱、受光硝烟与江面波光倒影 */
function renderNightStage() {
  const { width: w, height: h } = state;
  const n = state.night;
  const horizonY = getHorizonY();

  // 1. 冬夜深蓝天幕 + 开花瞬间大气环境补光
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  const flashLift = Math.round(n.skyFlash * 38);
  skyGrad.addColorStop(0, `rgb(${7 + flashLift}, ${11 + flashLift}, ${22 + flashLift})`);
  skyGrad.addColorStop(0.65, `rgb(${12 + flashLift}, ${18 + flashLift}, ${33 + flashLift})`);
  skyGrad.addColorStop(1, `rgb(${20 + flashLift}, ${27 + flashLift}, ${44 + flashLift})`);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, horizonY);

  // 星辰微光
  const nowSec = performance.now() * 0.001;
  for (const bs of n.backgroundStars) {
    const a = 0.25 + 0.35 * Math.sin(nowSec * 1.4 + bs.twinkle);
    ctx.fillStyle = `rgba(226, 234, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(bs.u * w, bs.v * horizonY, bs.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 右上角跨年时刻水印
  ctx.save();
  ctx.textAlign = 'right';
  ctx.font = '11px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(210, 174, 116, 0.72)';
  ctx.fillText(n.bloomCount > 0 ? '2027.01.01 · 00:00' : '2026.12.31 · 23:59', w - 14, 22);
  ctx.restore();

  // 2. 高空硝烟云团（动态吸收当前存活星珠的平均焰色辉光，呈现极真实的烟雾透光感）
  let avgR = 160;
  let avgG = 150;
  let avgB = 140;
  let lightStrength = n.skyFlash * 0.65;
  if (n.stars.length > 0) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    const sampleStep = Math.max(1, Math.floor(n.stars.length / 24));
    let count = 0;
    for (let i = 0; i < n.stars.length; i += sampleStep) {
      const st = n.stars[i];
      const rgb = computeStarRgb(st, st.age / st.maxAge);
      sr += rgb[0];
      sg += rgb[1];
      sb += rgb[2];
      count++;
    }
    if (count > 0) {
      avgR = Math.round(sr / count);
      avgG = Math.round(sg / count);
      avgB = Math.round(sb / count);
      lightStrength = Math.max(lightStrength, Math.min(0.55, n.stars.length / 95));
    }
  }

  for (const sm of n.smokePuffs) {
    const lifeRatio = sm.life / sm.maxLife;
    const fade = Math.sin(Math.min(1, lifeRatio * 4) * Math.PI * 0.5) * (1 - lifeRatio);
    const alpha = sm.alpha * fade;
    if (alpha <= 0.004) continue;
    const rCol = Math.round(52 + (avgR - 52) * lightStrength);
    const gCol = Math.round(56 + (avgG - 56) * lightStrength);
    const bCol = Math.round(68 + (avgB - 68) * lightStrength);

    const g = ctx.createRadialGradient(sm.x, sm.y, 1, sm.x, sm.y, sm.r);
    g.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha})`);
    g.addColorStop(1, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. 冲击波微弱空气折射环
  if (n.shockwaveRing) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(n.shockwaveRing.x, n.shockwaveRing.y, n.shockwaveRing.r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 240, 210, ${n.shockwaveRing.alpha * 0.45})`;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  // 4. 升空尾星轨迹（昇り尾）
  if (n.ascendingShell) {
    const sh = n.ascendingShell;
    if (sh.trail.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sh.x, sh.y);
      for (const pt of sh.trail) ctx.lineTo(pt.x, pt.y);
      ctx.strokeStyle = 'rgba(255, 196, 112, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#ffe5b4';
    ctx.beginPath();
    ctx.arc(sh.x, sh.y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // 天顶最佳引爆刻度圈提示
    const distToTop = Math.abs(sh.y - sh.targetY);
    if (distToTop < 75) {
      const pulse = 1 - distToTop / 75;
      ctx.beginPath();
      ctx.arc(sh.x, sh.targetY, 18 - pulse * 6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(210, 174, 116, ${0.25 + pulse * 0.5})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // 5. 主星珠与千轮余烬（使用 additive 叠加混合还原真实火光高动态范围）
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (const e of n.embers) {
    const a = 1 - e.life / e.maxLife;
    ctx.fillStyle = `rgba(245, 165, 72, ${a * 0.65})`;
    ctx.fillRect(e.x, e.y, 1.6, 1.6);
  }

  for (const st of n.stars) {
    const tRatio = st.age / st.maxAge;
    // 海绵钛粉尾段高频爆闪（チカチカ）
    if (st.mineral.strobeRate > 4 && tRatio > 0.34) {
      const blink = Math.sin(st.age * st.mineral.strobeRate * Math.PI * 2 + st.phaseOffset);
      if (blink < -0.15) continue;
    }

    const [r, g, b] = computeStarRgb(st, tRatio);
    const fade = tRatio < 0.8 ? 1 : 1 - (tRatio - 0.8) / 0.2;

    // 炭火长拖尾
    if (st.trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(st.x, st.y);
      for (let k = 0; k < st.trail.length; k++) {
        ctx.lineTo(st.trail[k].x, st.trail[k].y);
      }
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${st.mineral.trailAlpha * fade * 0.62})`;
      ctx.lineWidth = Math.max(0.9, st.size * 0.72);
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 星珠外层柔和光晕
    const halo = ctx.createRadialGradient(st.x, st.y, 0.4, st.x, st.y, st.size * 4.2);
    halo.addColorStop(0, `rgba(255, 252, 245, ${0.95 * fade})`);
    halo.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, ${0.82 * fade})`);
    halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.size * 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 6. 远岸低矮城市天际剪影与冬夜江面波光倒影
  ctx.fillStyle = '#0a0e17';
  ctx.fillRect(0, horizonY - 4, w, 6);
  for (const win of n.cityWindows) {
    const bx = win.u * w;
    ctx.fillStyle = '#0c101a';
    ctx.fillRect(bx, horizonY - win.h, win.w, win.h);
    if (win.lit) {
      ctx.fillStyle = win.warm;
      ctx.globalAlpha = 0.42;
      ctx.fillRect(bx + 2, horizonY - win.h + 4, 2, 2.5);
      if (win.h > 18) ctx.fillRect(bx + 2, horizonY - win.h + 10, 2, 2.5);
      ctx.globalAlpha = 1;
    }
  }

  // 江面底色
  const riverGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  riverGrad.addColorStop(0, '#090d16');
  riverGrad.addColorStop(1, '#05070c');
  ctx.fillStyle = riverGrad;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // 实时烟花江面涟漪倒影（镜像压缩 + 横向水波拉丝）
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, horizonY, w, h - horizonY);
  ctx.clip();
  ctx.globalCompositeOperation = 'lighter';

  const sampleLimit = Math.max(1, Math.floor(n.stars.length / 70));
  for (let i = 0; i < n.stars.length; i += sampleLimit) {
    const st = n.stars[i];
    if (st.y > horizonY) continue;
    const tRatio = st.age / st.maxAge;
    const [r, g, b] = computeStarRgb(st, tRatio);
    const fade = (1 - tRatio) * 0.26;
    const distAbove = horizonY - st.y;
    const ry = horizonY + distAbove * 0.36;
    const rippleW = 5 + (distAbove * 0.05) + Math.sin(nowSec * 5 + st.phaseOffset) * 3;
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${fade})`;
    ctx.fillRect(st.x - rippleW * 0.5, ry, rippleW, 1.8);
  }
  ctx.restore();

  // 7. 近景堤岸木栈台与五寸铸铁迫击打上筒（五寸筒）
  const mortarX = w * 0.5;
  const mortarTopY = horizonY + 18;
  const mortarW = 36;
  const mortarH = 78;

  // 堤岸护木与固定沙袋
  ctx.fillStyle = '#121318';
  ctx.fillRect(0, mortarTopY + mortarH - 12, w, h - (mortarTopY + mortarH - 12));

  // 出膛瞬间筒口暖橙火光
  if (n.muzzleFlash > 0) {
    const mg = ctx.createRadialGradient(
      mortarX,
      mortarTopY - 6,
      2,
      mortarX,
      mortarTopY - 6,
      68
    );
    mg.addColorStop(0, `rgba(255, 214, 138, ${n.muzzleFlash * 0.9})`);
    mg.addColorStop(1, 'rgba(255, 130, 40, 0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(mortarX, mortarTopY - 6, 68, 0, Math.PI * 2);
    ctx.fill();
  }

  // 待装填阶段：悬在炮筒上方等待滑入的五寸礼花弹实物
  if (n.phase === 'READY_LOAD' || n.phase === 'LOADED') {
    const shellR = 14.5;
    const startY = mortarTopY - 46 + n.shellDragY;
    const curY =
      n.phase === 'LOADED'
        ? startY + (mortarTopY + 26 - startY) * n.loadAnim
        : startY;
    const alpha = n.phase === 'LOADED' ? Math.max(0, 1 - n.loadAnim * 1.15) : 1;

    if (alpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = alpha;
      const sg = ctx.createRadialGradient(mortarX - 4, curY - 4, 2, mortarX, curY, shellR);
      sg.addColorStop(0, '#dbb888');
      sg.addColorStop(1, '#7a5934');
      ctx.beginPath();
      ctx.arc(mortarX, curY, shellR, 0, Math.PI * 2);
      ctx.fillStyle = sg;
      ctx.fill();

      // 迷你和纸名札
      ctx.fillStyle = '#efe6d5';
      ctx.fillRect(mortarX - 3, curY - 7, 6, 14);

      if (n.phase === 'READY_LOAD') {
        ctx.strokeStyle = 'rgba(210, 174, 116, 0.55)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(mortarX, curY + shellR + 4);
        ctx.lineTo(mortarX, mortarTopY - 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  // 五寸铸铁炮筒本体与加强箍筋
  const tubeGrad = ctx.createLinearGradient(mortarX - mortarW / 2, 0, mortarX + mortarW / 2, 0);
  tubeGrad.addColorStop(0, '#181b22');
  tubeGrad.addColorStop(0.35, '#353b47');
  tubeGrad.addColorStop(0.75, '#1d2129');
  tubeGrad.addColorStop(1, '#101218');

  ctx.fillStyle = tubeGrad;
  roundRect(ctx, mortarX - mortarW / 2, mortarTopY, mortarW, mortarH, 3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(210, 174, 116, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 三道铸铁抱箍
  for (const ry of [mortarTopY + 6, mortarTopY + 34, mortarTopY + 62]) {
    ctx.fillStyle = '#474e5c';
    ctx.fillRect(mortarX - mortarW / 2 - 2, ry, mortarW + 4, 4);
  }

  // 两侧固定沙袋
  for (const dir of [-1, 1]) {
    ctx.fillStyle = '#2a2621';
    ctx.beginPath();
    ctx.ellipse(mortarX + dir * 27, mortarTopY + mortarH - 8, 18, 10, dir * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 筒外垂落的速火线与燃烧火星
  if (n.phase === 'LOADED' || n.phase === 'FUSE_LIT') {
    const startT = n.phase === 'FUSE_LIT' ? n.fuseProgress : 0;
    ctx.save();
    ctx.strokeStyle = '#c8a875';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let s = 0; s <= 16; s++) {
      const t = startT + ((1 - startT) * s) / 16;
      const pt = getFuseTipPosition(t);
      if (s === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  for (const sp of n.fuseSparks) {
    const a = 1 - sp.life / sp.maxLife;
    ctx.fillStyle = `rgba(255, 212, 120, ${a})`;
    ctx.fillRect(sp.x, sp.y, 2, 2);
  }

  // 冬夜微雪飘落
  ctx.fillStyle = 'rgba(235, 242, 255, 0.35)';
  for (const flake of n.snowflakes) {
    ctx.beginPath();
    ctx.arc(flake.u * w, flake.v * h, flake.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundRect(targetCtx, x, y, w, h, r) {
  targetCtx.beginPath();
  targetCtx.moveTo(x + r, y);
  targetCtx.arcTo(x + w, y, x + w, y + h, r);
  targetCtx.arcTo(x + w, y + h, x, y + h, r);
  targetCtx.arcTo(x, y + h, x, y, r);
  targetCtx.arcTo(x, y, x + w, y, r);
  targetCtx.closePath();
}

/** 生成 720x1040 高清《2027 花火职人手帖》纪念卡（上半部夜空绽放摄影，下半部五寸玉真实剖面蓝图与矿物铭文） */
function renderKeepsakeCard() {
  const kc = dom.keepsakeCanvas;
  const kctx = kc.getContext('2d');
  const W = kc.width;
  const H = kc.height;

  // 和纸深墨底框
  kctx.fillStyle = '#111319';
  kctx.fillRect(0, 0, W, H);

  kctx.strokeStyle = '#c9a66b';
  kctx.lineWidth = 2;
  kctx.strokeRect(18, 18, W - 36, H - 36);
  kctx.strokeStyle = 'rgba(201, 166, 107, 0.32)';
  kctx.lineWidth = 1;
  kctx.strokeRect(26, 26, W - 52, H - 52);

  // 上半幅：夜空绽放实景帧
  const photoX = 42;
  const photoY = 44;
  const photoW = W - 84;
  const photoH = 540;
  kctx.fillStyle = '#090d16';
  kctx.fillRect(photoX, photoY, photoW, photoH);

  const srcCanvas = state.night.peakSnapshotCanvas || canvas;
  // 等比居中裁切绘制
  const srcRatio = srcCanvas.width / srcCanvas.height;
  const dstRatio = photoW / photoH;
  let sx = 0;
  let sy = 0;
  let sw = srcCanvas.width;
  let sh = srcCanvas.height;
  if (srcRatio > dstRatio) {
    sw = srcCanvas.height * dstRatio;
    sx = (srcCanvas.width - sw) * 0.5;
  } else {
    sh = srcCanvas.width / dstRatio;
    sy = (srcCanvas.height - sh) * 0.35;
  }
  kctx.drawImage(srcCanvas, sx, sy, sw, sh, photoX, photoY, photoW, photoH);
  kctx.strokeStyle = 'rgba(210, 174, 116, 0.45)';
  kctx.strokeRect(photoX, photoY, photoW, photoH);

  // 下半幅左侧：1:1 缩小版礼花弹剖面蓝图
  const shellCx = 184;
  const shellCy = 795;
  drawShellCrossSection(kctx, shellCx, shellCy, 120, 101, false);

  // 下半幅右侧：玉名、割物构型、所用矿物光谱配比与落款朱印
  const infoX = 336;
  const shellName = (dom.shellTitleInput.value || '二零二七 · 初绽').trim();
  const pat = SHELL_PATTERNS.find((p) => p.id === state.patternId) || SHELL_PATTERNS[0];

  kctx.fillStyle = '#d2ae74';
  kctx.font = '13px "JetBrains Mono", monospace';
  kctx.fillText('2027 NEW YEAR HANABI SPECIMEN', infoX, 642);

  kctx.fillStyle = '#f3ead9';
  kctx.font = '600 30px "Songti SC", serif';
  kctx.fillText(shellName, infoX, 686);

  kctx.fillStyle = '#cbb082';
  kctx.font = '17px "Songti SC", serif';
  kctx.fillText(`五寸割物玉 · ${pat.name}`, infoX, 720);
  kctx.fillStyle = '#a38d68';
  kctx.font = '13.5px "Songti SC", serif';
  kctx.fillText(pat.jpTag, infoX, 744);

  // 统计用到的矿物化学式
  const usedIds = new Set();
  for (const r of RINGS) {
    for (const s of state.slots[r.key]) {
      if (s) usedIds.add(s.mineralId);
    }
  }
  const usedList = [...usedIds].map((id) => MINERAL_MAP[id]).filter(Boolean);

  kctx.fillStyle = '#9e9689';
  kctx.font = '14.5px "Songti SC", serif';
  kctx.fillText('星珠矿物焰色配方：', infoX, 782);

  usedList.slice(0, 4).forEach((m, i) => {
    const yy = 814 + i * 31;
    kctx.fillStyle = m.coreFleck;
    kctx.beginPath();
    kctx.arc(infoX + 8, yy - 5, 5.5, 0, Math.PI * 2);
    kctx.fill();

    kctx.fillStyle = '#e7decb';
    kctx.font = '15.5px "Songti SC", serif';
    kctx.fillText(m.name, infoX + 22, yy);
    const nameWidth = kctx.measureText(m.name).width;

    kctx.fillStyle = '#a79e90';
    kctx.font = '12.5px "JetBrains Mono", monospace';
    kctx.fillText(m.chem, infoX + 22 + nameWidth + 12, yy);
  });

  // 职人朱印落款
  const stampX = W - 122;
  const stampY = H - 118;
  kctx.strokeStyle = '#c44536';
  kctx.lineWidth = 2.4;
  kctx.strokeRect(stampX, stampY, 64, 64);
  kctx.fillStyle = 'rgba(196, 69, 54, 0.12)';
  kctx.fillRect(stampX, stampY, 64, 64);
  kctx.fillStyle = '#dc5646';
  kctx.font = 'bold 20px "Songti SC", serif';
  kctx.textAlign = 'center';
  kctx.fillText('花火', stampX + 32, stampY + 28);
  kctx.fillText('职人', stampX + 32, stampY + 53);
  kctx.textAlign = 'left';

  kctx.fillStyle = '#7e776c';
  kctx.font = '13px "Songti SC", serif';
  kctx.fillText('五寸玉手作工坊 · 二零二七元旦谨制', infoX, H - 62);
}

/** UI 绑定与工序面板同步 */
function buildUIControls() {
  // 1. 割物构型页签
  dom.patternTabs.innerHTML = '';
  for (const pat of SHELL_PATTERNS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pattern-tab';
    btn.dataset.patternId = pat.id;
    btn.textContent = pat.name;
    btn.title = `${pat.jpTag}：${pat.desc}`;
    btn.addEventListener('click', () => {
      state.patternId = pat.id;
      audio.playPelletDrop(1.12);
      syncPatternTabsUI();
    });
    dom.patternTabs.appendChild(btn);
  }
  syncPatternTabsUI();

  // 2. 六皿矿物星珠托盘
  dom.mineralTray.innerHTML = '';
  for (const m of MINERALS) {
    const dish = document.createElement('button');
    dish.type = 'button';
    dish.className = 'mineral-dish';
    dish.dataset.mineralId = m.id;
    dish.style.setProperty('--pellet', m.pelletColor);
    dish.style.setProperty('--fleck', m.coreFleck);
    dish.innerHTML = `
      <span class="pellet-swatch"></span>
      <span class="mineral-meta">
        <span class="mineral-name">${m.name}</span>
        <span class="mineral-chem">${m.chem}</span>
      </span>
    `;
    dish.addEventListener('click', () => {
      state.selectedMineralId = m.id;
      audio.playPelletDrop(1.0);
      syncMineralTrayUI();
    });
    dom.mineralTray.appendChild(dish);
  }
  syncMineralTrayUI();

  // 3. 名匠经典配方抽屉
  dom.presetGrid.innerHTML = '';
  for (const pre of MASTER_PRESETS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'preset-card';
    card.innerHTML = `<strong>${pre.title}</strong><small>${pre.seal}</small>`;
    card.addEventListener('click', () => {
      if (state.stage !== 'CRAFT') {
        state.stage = 'CRAFT';
        syncStagePanels();
      }
      applyPreset(pre, true);
      dom.presetSheet.hidden = true;
    });
    dom.presetGrid.appendChild(card);
  }

  // 圈层整圈排入与清空
  document.querySelectorAll('[data-fill-ring]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fillEntireRing(btn.dataset.fillRing);
    });
  });

  dom.clearShellBtn.addEventListener('click', () => {
    for (const r of RINGS) {
      state.slots[r.key] = Array.from({ length: r.slotCount }, () => null);
    }
    audio.playPelletDrop(0.8);
    updateTelemetry();
  });

  dom.coatShiftToggle.addEventListener('change', (e) => {
    state.coatShift = e.target.checked;
  });

  dom.presetToggleBtn.addEventListener('click', () => {
    dom.presetSheet.hidden = !dom.presetSheet.hidden;
  });
  dom.closePresetBtn.addEventListener('click', () => {
    dom.presetSheet.hidden = true;
  });

  dom.soundToggleBtn.addEventListener('click', () => {
    const nextMuted = !audio.muted;
    audio.setMuted(nextMuted);
    dom.soundToggleBtn.classList.toggle('is-muted', nextMuted);
    dom.soundToggleBtn.textContent = nextMuted ? '静音' : '原声';
  });

  // 工序流转按钮
  dom.toSealStageBtn.addEventListener('click', enterSealStage);
  dom.backToCraftBtn.addEventListener('click', () => {
    state.stage = 'CRAFT';
    syncStagePanels();
  });
  dom.quickFinishSealBtn.addEventListener('click', () => {
    state.seal.tapeProgress = 1;
    audio.playKraftWrapTick(1);
    enterNightStage();
  });

  dom.newShellBtn.addEventListener('click', () => {
    state.stage = 'CRAFT';
    syncStagePanels();
  });

  dom.launchActionBtn.addEventListener('click', () => {
    const n = state.night;
    if (n.phase === 'ASCENDING' && n.ascendingShell) {
      const sh = n.ascendingShell;
      const isNearTop = Math.abs(sh.y - sh.targetY) < 62;
      detonateShellAt(sh.x, sh.y, isNearTop);
    } else {
      triggerLoadAndIgnite();
    }
  });

  // 纪念手帖生成与下载
  dom.keepsakeBtn.addEventListener('click', () => {
    renderKeepsakeCard();
    dom.keepsakeModal.hidden = false;
  });
  const closeKeepsake = () => {
    dom.keepsakeModal.hidden = true;
  };
  dom.closeModalBtn.addEventListener('click', closeKeepsake);
  dom.closeModalBtn2.addEventListener('click', closeKeepsake);

  dom.downloadKeepsakeBtn.addEventListener('click', () => {
    const link = document.createElement('a');
    const cleanName = (dom.shellTitleInput.value || '2027花火手帖').trim().replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
    link.download = `${cleanName}_五寸玉手帖.png`;
    link.href = dom.keepsakeCanvas.toDataURL('image/png');
    link.click();
  });
}

function syncPatternTabsUI() {
  dom.patternTabs.querySelectorAll('.pattern-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.patternId === state.patternId);
  });
}

function syncMineralTrayUI() {
  dom.mineralTray.querySelectorAll('.mineral-dish').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.mineralId === state.selectedMineralId);
  });
}

function syncStagePanels() {
  dom.craftDock.hidden = state.stage !== 'CRAFT';
  dom.sealDock.hidden = state.stage !== 'SEAL';
  dom.launchDock.hidden = state.stage !== 'NIGHT';
  dom.acousticToast.hidden = true;

  if (state.stage === 'CRAFT') {
    dom.stageSubtitle.textContent = '工序壹 · 玉込め（五寸牛皮纸壳同心排星）';
  } else if (state.stage === 'SEAL') {
    dom.stageSubtitle.textContent = '工序贰 · 合玉紙貼り（籾殻填充与牛皮封条）';
  } else {
    dom.stageSubtitle.textContent = '工序叁 · 寒江零点打上（真实弹道与声速延迟）';
  }
  updateTelemetry();
}

function updateTelemetry() {
  if (state.stage === 'CRAFT') {
    dom.telemetryLeft.textContent = '五寸玉 · ⌀150mm';
    dom.telemetryRight.textContent = `已嵌星珠 ${countPlacedStars()} / ${getMaxStars()}`;
  } else if (state.stage === 'SEAL') {
    dom.telemetryLeft.textContent = '割薬 KClO₄ · 籾殻缓冲';
    dom.telemetryRight.textContent = `封条气密 ${Math.round(state.seal.tapeProgress * 100)}%`;
  } else {
    const pat = SHELL_PATTERNS.find((p) => p.id === state.patternId);
    dom.telemetryLeft.textContent = `${pat ? pat.name : '割物玉'} · 五寸筒`;
    dom.telemetryRight.textContent = '声速 331.5m/s (0°C)';
  }
}

/** Canvas 统一单指触控/指针交互 */
function bindCanvasPointer() {
  const getLocalPos = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: e.clientX - r.left,
      y: e.clientY - r.top,
    };
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    state.pointerDown = true;
    const pos = getLocalPos(e);

    if (state.stage === 'CRAFT') {
      handleCraftPointerAt(pos.x, pos.y);
    } else if (state.stage === 'SEAL') {
      state.seal.dragging = true;
      state.seal.lastX = pos.x;
    } else if (state.stage === 'NIGHT') {
      const n = state.night;
      if (n.phase === 'READY_LOAD') {
        n.isDraggingShell = true;
        n.dragStartY = pos.y;
      } else if (n.phase === 'ASCENDING' && n.ascendingShell) {
        const sh = n.ascendingShell;
        const isNearTop = Math.abs(sh.y - sh.targetY) < 65;
        detonateShellAt(sh.x, sh.y, isNearTop);
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!state.pointerDown) return;
    const pos = getLocalPos(e);

    if (state.stage === 'CRAFT') {
      handleCraftPointerAt(pos.x, pos.y);
    } else if (state.stage === 'SEAL' && state.seal.dragging) {
      const dx = Math.abs(pos.x - state.seal.lastX);
      state.seal.lastX = pos.x;
      if (state.seal.lidCloseProgress > 0.7) {
        state.seal.tapeProgress = Math.min(1, state.seal.tapeProgress + dx / 220);
        const step = Math.floor(state.seal.tapeProgress * 10);
        if (step > state.seal.lastTickStep) {
          state.seal.lastTickStep = step;
          audio.playKraftWrapTick(state.seal.tapeProgress);
        }
        updateTelemetry();
        if (state.seal.tapeProgress >= 1) {
          state.seal.dragging = false;
          setTimeout(() => {
            if (state.stage === 'SEAL') enterNightStage();
          }, 320);
        }
      }
    } else if (state.stage === 'NIGHT' && state.night.isDraggingShell) {
      const dy = Math.max(0, pos.y - state.night.dragStartY);
      state.night.shellDragY = Math.min(44, dy);
      if (state.night.shellDragY >= 34) {
        state.night.isDraggingShell = false;
        triggerLoadAndIgnite();
      }
    }
  });

  const endPointer = () => {
    state.pointerDown = false;
    state.seal.dragging = false;
    if (state.night.isDraggingShell) {
      state.night.isDraggingShell = false;
      state.night.shellDragY = 0;
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
}

/** 启动主循环 */
function boot() {
  buildWoodTexture();
  initNightScenery();
  initSlots();
  buildUIControls();
  bindCanvasPointer();
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    updatePhysics(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot();
