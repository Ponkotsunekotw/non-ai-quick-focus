(() => {
  'use strict';

  // Analysis resolution (fast 30+ FPS pixel processing)
  const ANALYZE_W = 320;
  const ANALYZE_H = 240;
  const ANALYZE_PIXELS = ANALYZE_W * ANALYZE_H;

  // Display resolution
  const DISPLAY_W = 640;
  const DISPLAY_H = 480;

  // DOM Elements
  const sourceVideo = document.getElementById('sourceVideo');
  const outputCanvas = document.getElementById('outputCanvas');
  const diffCanvas = document.getElementById('diffCanvas');
  const maskCanvas = document.getElementById('maskCanvas');

  const outCtx = outputCanvas.getContext('2d');
  const diffCtx = diffCanvas.getContext('2d');
  const maskCtx = maskCanvas.getContext('2d');

  // Offscreen canvases for analysis
  const workCanvas = document.createElement('canvas');
  workCanvas.width = ANALYZE_W;
  workCanvas.height = ANALYZE_H;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

  const simCanvas = document.createElement('canvas');
  simCanvas.width = DISPLAY_W;
  simCanvas.height = DISPLAY_H;
  const simCtx = simCanvas.getContext('2d');

  // Offscreen high-res and low-res canvases for foveated focus & cutout extraction
  const hiResCanvas = document.createElement('canvas');
  hiResCanvas.width = DISPLAY_W;
  hiResCanvas.height = DISPLAY_H;
  const hiResCtx = hiResCanvas.getContext('2d');

  const lowResCanvas = document.createElement('canvas');
  lowResCanvas.width = 64;
  lowResCanvas.height = 48;
  const lowResCtx = lowResCanvas.getContext('2d');

  // Pre-allocated ImageData buffers for diff & mask
  const diffImgCanvas = document.createElement('canvas');
  diffImgCanvas.width = ANALYZE_W;
  diffImgCanvas.height = ANALYZE_H;
  const diffImgCtx = diffImgCanvas.getContext('2d');
  const diffImageData = diffImgCtx.createImageData(ANALYZE_W, ANALYZE_H);

  const maskImgCanvas = document.createElement('canvas');
  maskImgCanvas.width = ANALYZE_W;
  maskImgCanvas.height = ANALYZE_H;
  const maskImgCtx = maskImgCanvas.getContext('2d');
  const maskImageData = maskImgCtx.createImageData(ANALYZE_W, ANALYZE_H);

  // Offscreen canvases for surface-hugging contour mask & foveated compositing
  const hiResMaskedCanvas = document.createElement('canvas');
  hiResMaskedCanvas.width = DISPLAY_W;
  hiResMaskedCanvas.height = DISPLAY_H;
  const hiResMaskedCtx = hiResMaskedCanvas.getContext('2d');

  const alphaMaskCanvas = document.createElement('canvas');
  alphaMaskCanvas.width = ANALYZE_W;
  alphaMaskCanvas.height = ANALYZE_H;
  const alphaMaskCtx = alphaMaskCanvas.getContext('2d');
  const alphaMaskImageData = alphaMaskCtx.createImageData(ANALYZE_W, ANALYZE_H);

  const contourCanvas = document.createElement('canvas');
  contourCanvas.width = ANALYZE_W;
  contourCanvas.height = ANALYZE_H;
  const contourCtx = contourCanvas.getContext('2d');
  const contourImageData = contourCtx.createImageData(ANALYZE_W, ANALYZE_H);

  // Pre-allocated typed arrays for zero-GC CCL, contour attention & long-term average overlay
  const binaryMask = new Uint8Array(ANALYZE_PIXELS);
  const prevRawBinaryMask = new Uint8Array(ANALYZE_PIXELS);
  const currRawBinaryMask = new Uint8Array(ANALYZE_PIXELS);
  const cleanBinaryMask = new Uint8Array(ANALYZE_PIXELS);
  const dilatedMask = new Uint8Array(ANALYZE_PIXELS);
  const horizSum = new Uint8Array(ANALYZE_PIXELS);
  const attentionMap = new Uint8Array(ANALYZE_PIXELS);
  const avgFrame = new Float32Array(ANALYZE_PIXELS * 4);
  const longAvgMotion = new Float32Array(ANALYZE_PIXELS);
  const frameDelta = new Float32Array(ANALYZE_PIXELS);
  const stabCurr = new Uint8ClampedArray(ANALYZE_PIXELS * 4);
  const visited = new Uint8Array(ANALYZE_PIXELS);
  const bfsQueue = new Int32Array(ANALYZE_PIXELS);

  // Pre-allocated 1D projections for ultra-fast global camera pan estimation
  const colPrev = new Float32Array(ANALYZE_W);
  const colCurr = new Float32Array(ANALYZE_W);
  const rowPrev = new Float32Array(ANALYZE_H);
  const rowCurr = new Float32Array(ANALYZE_H);

  // UI Elements
  const statusDot = document.getElementById('statusDot');
  const emptyOverlay = document.getElementById('emptyOverlay');
  const resolutionBadge = document.getElementById('resolutionBadge');
  const fpsValue = document.getElementById('fpsValue');
  const procTimeValue = document.getElementById('procTimeValue');
  const regionCountValue = document.getElementById('regionCountValue');
  const changeRatioValue = document.getElementById('changeRatioValue');

  const btnStartCamera = document.getElementById('btnStartCamera');
  const btnStop = document.getElementById('btnStop');
  const btnSimMode = document.getElementById('btnSimMode');
  const videoFileInput = document.getElementById('videoFileInput');
  const cameraSelect = document.getElementById('cameraSelect');
  const btnPause = document.getElementById('btnPause');
  const btnLockRef = document.getElementById('btnLockRef');
  const btnUnlockRef = document.getElementById('btnUnlockRef');
  const refLockBadge = document.getElementById('refLockBadge');

  const toleranceSlider = document.getElementById('toleranceSlider');
  const toleranceValue = document.getElementById('toleranceValue');
  const minAreaSlider = document.getElementById('minAreaSlider');
  const minAreaValue = document.getElementById('minAreaValue');
  const mergeDistSlider = document.getElementById('mergeDistSlider');
  const mergeDistValue = document.getElementById('mergeDistValue');
  const hullPadSlider = document.getElementById('hullPadSlider');
  const hullPadValue = document.getElementById('hullPadValue');
  const frameGapSlider = document.getElementById('frameGapSlider');
  const frameGapValue = document.getElementById('frameGapValue');
  const chkTemporalMask = document.getElementById('chkTemporalMask');
  const chkEIS = document.getElementById('chkEIS');
  const densityFilterSelect = document.getElementById('densityFilterSelect');
  const densityKernelSlider = document.getElementById('densityKernelSlider');
  const densityKernelValue = document.getElementById('densityKernelValue');
  const chkAutoKernel = document.getElementById('chkAutoKernel');
  const densityThreshSlider = document.getElementById('densityThreshSlider');
  const densityThreshValue = document.getElementById('densityThreshValue');
  const densityCovSlider = document.getElementById('densityCovSlider');
  const densityCovValue = document.getElementById('densityCovValue');

  const viewModeSelect = document.getElementById('viewModeSelect');
  const diffSourceSelect = document.getElementById('diffSourceSelect');
  const circleStyleSelect = document.getElementById('circleStyleSelect');
  const targetFpsSelect = document.getElementById('targetFpsSelect');
  const chkShowHeatmap = document.getElementById('chkShowHeatmap');
  const chkShowCoords = document.getElementById('chkShowCoords');

  // Foveated Focus, Temporal Decay & Cutout UI Elements
  const chkFoveated = document.getElementById('chkFoveated');
  const bgDegradeMode = document.getElementById('bgDegradeMode');
  const degradeStrengthSlider = document.getElementById('degradeStrengthSlider');
  const degradeStrengthValue = document.getElementById('degradeStrengthValue');
  const decayTimeSlider = document.getElementById('decayTimeSlider');
  const decayTimeValue = document.getElementById('decayTimeValue');
  const primaryLockSlider = document.getElementById('primaryLockSlider');
  const primaryLockValue = document.getElementById('primaryLockValue');
  const preemptSlider = document.getElementById('preemptSlider');
  const preemptValue = document.getElementById('preemptValue');
  const fatigueTimeSlider = document.getElementById('fatigueTimeSlider');
  const fatigueTimeValue = document.getElementById('fatigueTimeValue');
  const contrastWeightSlider = document.getElementById('contrastWeightSlider');
  const contrastWeightValue = document.getElementById('contrastWeightValue');
  const priorityList = document.getElementById('priorityList');
  const neighborRangeSlider = document.getElementById('neighborRangeSlider');
  const neighborRangeValue = document.getElementById('neighborRangeValue');
  const chkCircularCutout = document.getElementById('chkCircularCutout');
  const chkAutoInvertBg = document.getElementById('chkAutoInvertBg');
  const bgInvertRatioSlider = document.getElementById('bgInvertRatioSlider');
  const bgInvertRatioValue = document.getElementById('bgInvertRatioValue');
  const stationaryCapSlider = document.getElementById('stationaryCapSlider');
  const stationaryCapValue = document.getElementById('stationaryCapValue');
  const chkPanComp = document.getElementById('chkPanComp');
  const chkPanSalientRescue = document.getElementById('chkPanSalientRescue');
  const chkPanBias = document.getElementById('chkPanBias');
  const sceneModeBadge = document.getElementById('sceneModeBadge');

  const cutoutCountBadge = document.getElementById('cutoutCountBadge');
  const btnCaptureCutouts = document.getElementById('btnCaptureCutouts');
  const btnExportJson = document.getElementById('btnExportJson');
  const btnClearSnapshots = document.getElementById('btnClearSnapshots');
  const liveCutoutsGrid = document.getElementById('liveCutoutsGrid');
  const snapshotGroup = document.getElementById('snapshotGroup');
  const snapshotCutoutsGrid = document.getElementById('snapshotCutoutsGrid');

  const simControls = document.getElementById('simControls');
  const simSceneSelect = document.getElementById('simSceneSelect');
  const simNoiseSlider = document.getElementById('simNoiseSlider');
  const simNoiseValue = document.getElementById('simNoiseValue');
  const simSpeedSlider = document.getElementById('simSpeedSlider');
  const simSpeedValue = document.getElementById('simSpeedValue');

  const canvasGrid = document.getElementById('canvasGrid');
  const primaryPanel = document.getElementById('primaryPanel');
  const overlayPanel = document.getElementById('overlayPanel');
  const maskPanel = document.getElementById('maskPanel');
  const primaryTitle = document.getElementById('primaryTitle');

  // Ring buffer for configurable frame gap (t-1 .. t-6)
  const MAX_FRAME_GAP = 6;
  const frameRing = Array.from({ length: MAX_FRAME_GAP }, () => new Uint8ClampedArray(ANALYZE_PIXELS * 4));
  let frameRingCount = 0;
  let frameRingHead = 0;
  // Application State
  const state = {
    running: false,
    paused: false,
    mode: 'none', // 'camera' | 'sim' | 'video'
    stream: null,
    videoUrl: null,
    rafId: null,
    prevFrame: null, // Uint8ClampedArray of ANALYZE_W * ANALYZE_H * 4
    refLocked: false,
    lastProcessTime: 0,
    lastDecayTime: 0,
    fpsFrames: 0,
    fpsLastUpdate: performance.now(),
    simTick: 0,
    focusTracks: [], // Persistent focus regions with temporal attention decay
    nextTrackId: 1,
    primaryTrackId: null,
    primaryLockedUntil: 0,
    priorityWeights: {
      sizeCenter: 1.50,
      neighbor: 1.20,
      contrast: 0.95,
      novelty: 0.70,
      pan: 0.45,
    },
    panDx: 0,
    panDy: 0,
    panStreak: 0,
    lastPanSign: 0,
    bgInverted: false,
    bgInvertPendingSince: 0,
    bgUninvertPendingSince: 0,
    smoothedNoise: 0,
    adaptiveKernel: 5,
    lastCutoutRender: 0,
    snapshots: [], // Captured cutout snapshots
  };

  // Initialize Canvas Sizes
  function initCanvases() {
    [outputCanvas, diffCanvas, maskCanvas].forEach((c) => {
      c.width = DISPLAY_W;
      c.height = DISPLAY_H;
    });
  }
  initCanvases();

  // Enumerate Cameras
  async function populateCameras() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      const currentVal = cameraSelect.value;
      cameraSelect.innerHTML = '<option value="">預設攝影機</option>';
      videoInputs.forEach((dev, idx) => {
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        opt.textContent = dev.label || `攝影機 ${idx + 1}`;
        cameraSelect.appendChild(opt);
      });
      if (currentVal) cameraSelect.value = currentVal;
    } catch (err) {
      console.warn('列舉攝影機失敗:', err);
    }
  }

  // Stop any active source
  function stopSource() {
    state.running = false;
    state.paused = false;
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.stream) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
    }
    if (state.videoUrl) {
      URL.revokeObjectURL(state.videoUrl);
      state.videoUrl = null;
    }
    sourceVideo.srcObject = null;
    sourceVideo.removeAttribute('src');
    state.prevFrame = null;
    state.avgInitialized = false;
    state.refLocked = false;
    state.mode = 'none';
    state.focusTracks = [];
    state.primaryTrackId = null;
    state.primaryLockedUntil = 0;
    state.panDx = 0;
    state.panDy = 0;
    state.panStreak = 0;
    state.lastPanSign = 0;
    state.bgInverted = false;
    state.bgInvertPendingSince = 0;
    state.bgUninvertPendingSince = 0;
    state.smoothedNoise = 0;
    state.adaptiveKernel = 5;
    state.hasPrevRawMask = false;
    sceneModeBadge.textContent = '標準前景模式';
    sceneModeBadge.classList.remove('badge-alert');
    attentionMap.fill(0);
    prevRawBinaryMask.fill(0);
    cleanBinaryMask.fill(0);
    longAvgMotion.fill(0);

    refLockBadge.classList.add('hidden');
    simControls.classList.add('hidden');
    btnStop.disabled = true;
    btnPause.disabled = true;
    btnPause.textContent = '暫停畫面';
    btnLockRef.disabled = true;
    btnCaptureCutouts.disabled = true;
    btnExportJson.disabled = state.snapshots.length === 0;
    statusDot.classList.remove('active', 'paused');
    emptyOverlay.classList.remove('hidden');
    fpsValue.textContent = '0.0';
    fpsValue.classList.remove('fps-ok', 'fps-warn');
    procTimeValue.textContent = '0.0';
    regionCountValue.textContent = '0';
    changeRatioValue.textContent = '0.0%';
    renderLiveCutouts(0);
  }

  // Start Camera
  async function startCamera() {
    stopSource();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert('目前瀏覽器或環境不支援攝影機存取（請確保透過 localhost 或 HTTPS 開啟）。');
      return;
    }

    const deviceId = cameraSelect.value;
    const targetFps = parseInt(targetFpsSelect.value, 10) || 30;
    const constraints = {
      video: {
        width: { ideal: DISPLAY_W },
        height: { ideal: DISPLAY_H },
        frameRate: { ideal: targetFps, min: 20 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
      audio: false,
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      state.stream = stream;
      sourceVideo.srcObject = stream;
      await sourceVideo.play();
      await populateCameras();

      state.mode = 'camera';
      beginLoop();
    } catch (err) {
      alert(`無法開啟攝影機: ${err.message || err}`);
      stopSource();
    }
  }

  // Start Simulated Test Pattern (30 FPS)
  function startSimulation() {
    stopSource();
    state.mode = 'sim';
    state.simTick = 0;
    simControls.classList.remove('hidden');
    beginLoop();
  }

  // Start Video File
  function startVideoFile(file) {
    if (!file) return;
    stopSource();
    const url = URL.createObjectURL(file);
    state.videoUrl = url;
    sourceVideo.src = url;
    sourceVideo.loop = true;
    sourceVideo.play().then(() => {
      state.mode = 'video';
      beginLoop();
    }).catch((err) => {
      alert(`無法播放影片檔案: ${err.message || err}`);
      stopSource();
    });
  }

  function beginLoop() {
    state.running = true;
    state.paused = false;
    state.prevFrame = null;
    state.avgInitialized = false;
    state.lastProcessTime = 0;
    state.lastDecayTime = performance.now();
    state.fpsFrames = 0;
    state.fpsLastUpdate = performance.now();
    state.focusTracks = [];
    state.primaryTrackId = null;
    state.primaryLockedUntil = 0;
    state.panDx = 0;
    state.panDy = 0;
    state.panStreak = 0;
    state.lastPanSign = 0;
    state.bgInverted = false;
    state.bgInvertPendingSince = 0;
    state.bgUninvertPendingSince = 0;
    state.smoothedNoise = 0;
    state.adaptiveKernel = 5;
    state.hasPrevRawMask = false;
    sceneModeBadge.textContent = '標準前景模式';
    sceneModeBadge.classList.remove('badge-alert');
    attentionMap.fill(0);
    prevRawBinaryMask.fill(0);
    cleanBinaryMask.fill(0);
    longAvgMotion.fill(0);

    emptyOverlay.classList.add('hidden');
    btnStop.disabled = false;
    btnPause.disabled = false;
    btnLockRef.disabled = false;
    btnCaptureCutouts.disabled = false;
    btnExportJson.disabled = false;
    statusDot.classList.add('active');
    statusDot.classList.remove('paused');

    const w = state.mode === 'sim' ? DISPLAY_W : (sourceVideo.videoWidth || DISPLAY_W);
    const h = state.mode === 'sim' ? DISPLAY_H : (sourceVideo.videoHeight || DISPLAY_H);
    resolutionBadge.textContent = `${w} × ${h}`;

    state.rafId = requestAnimationFrame(loop);
  }

  // Render synthetic 30fps test scene with selectable scenarios
  function renderSimFrame() {
    const speed = parseFloat(simSpeedSlider.value);
    const noiseLevel = parseInt(simNoiseSlider.value, 10);
    const scene = simSceneSelect.value;
    state.simTick += 0.045 * speed;
    const t = state.simTick;

    if (scene === 'movingBg') {
      // High-speed scrolling high-frequency textured background + stationary foreground target
      simCtx.fillStyle = '#141e2b';
      simCtx.fillRect(0, 0, DISPLAY_W, DISPLAY_H);

      // Counter-moving multi-layer background so it cannot be cancelled by single-direction pan
      const bgOffsetX = (t * 140) % 48;
      for (let x = -48; x < DISPLAY_W + 48; x += 48) {
        simCtx.fillStyle = '#3f5f82';
        simCtx.fillRect(x + bgOffsetX, 0, 10, DISPLAY_H);
        simCtx.fillStyle = '#263a52';
        simCtx.fillRect(x + bgOffsetX + 16, 0, 10, DISPLAY_H);
        simCtx.fillStyle = '#5278a3';
        simCtx.fillRect(x + bgOffsetX + 32, 0, 10, DISPLAY_H);
      }
      const bgOffsetY = (t * 140) % 48;
      for (let y = -48; y < DISPLAY_H + 48; y += 48) {
        simCtx.fillStyle = 'rgba(42, 66, 94, 0.72)';
        simCtx.fillRect(0, y - bgOffsetY, DISPLAY_W, 12);
        simCtx.fillStyle = 'rgba(72, 106, 145, 0.55)';
        simCtx.fillRect(0, y - bgOffsetY + 24, DISPLAY_W, 12);
      }

      // Stationary Foreground Object (stays still while >70% of background moves rapidly)
      simCtx.fillStyle = '#10b981';
      simCtx.beginPath();
      simCtx.arc(DISPLAY_W * 0.45, DISPLAY_H * 0.48, 48, 0, Math.PI * 2);
      simCtx.fill();
      simCtx.strokeStyle = '#ecfdf5';
      simCtx.lineWidth = 4;
      simCtx.stroke();
      simCtx.fillStyle = '#052e16';
      simCtx.font = 'bold 14px sans-serif';
      simCtx.fillText('靜止前景', DISPLAY_W * 0.45 - 28, DISPLAY_H * 0.48 + 5);
    } else if (scene === 'panLeft') {
      // Camera panning LEFT -> entire world shifts RIGHT, brand-new targets enter from the LEFT
      simCtx.fillStyle = '#161f2b';
      simCtx.fillRect(0, 0, DISPLAY_W, DISPLAY_H);

      const panShift = (t * 180) % 80;
      simCtx.strokeStyle = '#2c3d52';
      simCtx.lineWidth = 2;
      for (let x = -80; x < DISPLAY_W + 80; x += 80) {
        simCtx.beginPath();
        simCtx.moveTo(x + panShift, 0);
        simCtx.lineTo(x + panShift, DISPLAY_H);
        simCtx.stroke();
      }
      // Subtle textured pillars shifting right
      simCtx.fillStyle = '#223042';
      for (let x = -160; x < DISPLAY_W + 160; x += 160) {
        simCtx.fillRect(x + ((t * 180) % 160), 60, 26, DISPLAY_H - 120);
      }

      // Existing foreground box drifting at slightly different speed from panning background
      const oldX = (t * 145) % (DISPLAY_W + 120);
      simCtx.fillStyle = '#64748b';
      simCtx.fillRect(oldX, 320, 50, 50);

      // New salient object entering from the LEFT side (moves slightly faster than background pan so it remains distinct)
      const newX = ((t * 210 + 240) % (DISPLAY_W + 140)) - 60;
      if (newX < DISPLAY_W) {
        simCtx.fillStyle = '#f43f5e';
        simCtx.beginPath();
        simCtx.arc(newX, 170, 32, 0, Math.PI * 2);
        simCtx.fill();
      }
    } else {
      // Standard: static background + moving & blinking targets
      simCtx.fillStyle = '#1d2430';
      simCtx.fillRect(0, 0, DISPLAY_W, DISPLAY_H);

      simCtx.strokeStyle = '#2b3545';
      simCtx.lineWidth = 1;
      for (let x = 0; x < DISPLAY_W; x += 40) {
        simCtx.beginPath();
        simCtx.moveTo(x, 0);
        simCtx.lineTo(x, DISPLAY_H);
        simCtx.stroke();
      }
      for (let y = 0; y < DISPLAY_H; y += 40) {
        simCtx.beginPath();
        simCtx.moveTo(0, y);
        simCtx.lineTo(DISPLAY_W, y);
        simCtx.stroke();
      }

      // Static calibration target (unchanged between frames)
      simCtx.fillStyle = '#3b4a62';
      simCtx.fillRect(40, 40, 90, 90);
      simCtx.fillStyle = '#9aa8bd';
      simCtx.font = '14px sans-serif';
      simCtx.fillText('靜止參考區', 48, 90);

      // Moving Target 1: Orbiting bright circle
      const x1 = DISPLAY_W * 0.52 + Math.cos(t * 1.4) * 140;
      const y1 = DISPLAY_H * 0.48 + Math.sin(t * 1.4) * 95;
      simCtx.fillStyle = '#38bdf8';
      simCtx.beginPath();
      simCtx.arc(x1, y1, 28, 0, Math.PI * 2);
      simCtx.fill();

      // Moving Target 2: Horizontal sliding bar
      const x2 = 160 + ((t * 95) % (DISPLAY_W - 220));
      const y2 = 370;
      simCtx.fillStyle = '#f59e0b';
      simCtx.fillRect(x2, y2, 46, 28);

      // Intermittent Target 3: Blinking/pulsing anomaly
      if (Math.sin(t * 3.0) > 0.3) {
        simCtx.fillStyle = '#f43f5e';
        simCtx.beginPath();
        simCtx.arc(520, 110, 18, 0, Math.PI * 2);
        simCtx.fill();
      }
    }

    // Simulated camera sensor noise
    if (noiseLevel > 0) {
      const count = noiseLevel * 35;
      simCtx.fillStyle = `rgba(255,255,255,${Math.min(0.45, noiseLevel / 45)})`;
      for (let i = 0; i < count; i++) {
        const nx = Math.random() * DISPLAY_W;
        const ny = Math.random() * DISPLAY_H;
        simCtx.fillRect(nx, ny, 2, 2);
      }
    }
  }

  // Ultra-fast 1D projection cross-correlation to estimate global camera pan (dx, dy)
  function estimateGlobalPan(prev, curr) {
    colPrev.fill(0);
    colCurr.fill(0);
    rowPrev.fill(0);
    rowCurr.fill(0);

    for (let y = 0; y < ANALYZE_H; y += 4) {
      const rowOff = y * ANALYZE_W;
      for (let x = 0; x < ANALYZE_W; x += 4) {
        const i = (rowOff + x) * 4;
        const lPrev = prev[i] * 0.3 + prev[i + 1] * 0.59 + prev[i + 2] * 0.11;
        const lCurr = curr[i] * 0.3 + curr[i + 1] * 0.59 + curr[i + 2] * 0.11;
        colPrev[x] += lPrev;
        colCurr[x] += lCurr;
        rowPrev[y] += lPrev;
        rowCurr[y] += lCurr;
      }
    }

    // Find horizontal shift dx in [-28, 28]
    const marginX = 32;
    let zeroSadX = 0;
    for (let x = marginX; x < ANALYZE_W - marginX; x += 4) {
      zeroSadX += Math.abs(colCurr[x] - colPrev[x]);
    }
    let bestDx = 0;
    let bestSadX = zeroSadX;
    for (let dx = -28; dx <= 28; dx += 4) {
      if (dx === 0) continue;
      let sad = 0;
      for (let x = marginX; x < ANALYZE_W - marginX; x += 4) {
        sad += Math.abs(colCurr[x] - colPrev[x - dx]);
      }
      if (sad < bestSadX) {
        bestSadX = sad;
        bestDx = dx;
      }
    }
    if (bestSadX >= zeroSadX * 0.85) bestDx = 0;

    // Fine 1px refinement around bestDx
    if (bestDx !== 0) {
      let fineDx = bestDx;
      let fineSad = bestSadX;
      for (let dx = Math.max(-30, bestDx - 3); dx <= Math.min(30, bestDx + 3); dx++) {
        let sad = 0;
        for (let x = marginX; x < ANALYZE_W - marginX; x += 4) {
          sad += Math.abs(colCurr[x] - colPrev[x - dx]);
        }
        if (sad < fineSad) {
          fineSad = sad;
          fineDx = dx;
        }
      }
      bestDx = fineDx;
    }

    // Find vertical shift dy in [-20, 20]
    const marginY = 24;
    let zeroSadY = 0;
    for (let y = marginY; y < ANALYZE_H - marginY; y += 4) {
      zeroSadY += Math.abs(rowCurr[y] - rowPrev[y]);
    }
    let bestDy = 0;
    let bestSadY = zeroSadY;
    for (let dy = -20; dy <= 20; dy += 4) {
      if (dy === 0) continue;
      let sad = 0;
      for (let y = marginY; y < ANALYZE_H - marginY; y += 4) {
        sad += Math.abs(rowCurr[y] - rowPrev[y - dy]);
      }
      if (sad < bestSadY) {
        bestSadY = sad;
        bestDy = dy;
      }
    }
    if (bestSadY >= zeroSadY * 0.85) bestDy = 0;

    state.panDx = state.panDx * 0.55 + bestDx * 0.45;
    state.panDy = state.panDy * 0.55 + bestDy * 0.45;
    return { dx: bestDx, dy: bestDy };
  }

  // Bottom-level Traditional Electronic Image Stabilization (EIS):
  // 1px-accurate 1D projection SAD in [-6, +6] px to cancel hand-tremor micro-jitter before frame-diff
  function estimateMicroEIS(prev, curr) {
    colPrev.fill(0);
    colCurr.fill(0);
    rowPrev.fill(0);
    rowCurr.fill(0);

    for (let y = 8; y < ANALYZE_H - 8; y += 6) {
      const rowOff = y * ANALYZE_W;
      for (let x = 8; x < ANALYZE_W - 8; x += 2) {
        const i = (rowOff + x) * 4;
        const lp = prev[i] * 0.3 + prev[i + 1] * 0.59 + prev[i + 2] * 0.11;
        const lc = curr[i] * 0.3 + curr[i + 1] * 0.59 + curr[i + 2] * 0.11;
        colPrev[x] += lp;
        colCurr[x] += lc;
        rowPrev[y] += lp;
        rowCurr[y] += lc;
      }
    }

    const margin = 12;
    let zeroSadX = 0;
    for (let x = margin; x < ANALYZE_W - margin; x += 2) {
      zeroSadX += Math.abs(colCurr[x] - colPrev[x]);
    }
    let bestDx = 0;
    let bestSadX = zeroSadX;
    if (zeroSadX > 180) {
      for (let dx = -6; dx <= 6; dx++) {
        if (dx === 0) continue;
        let sad = 0;
        for (let x = margin; x < ANALYZE_W - margin; x += 2) {
          sad += Math.abs(colCurr[x] - colPrev[x - dx]);
        }
        if (sad < bestSadX) {
          bestSadX = sad;
          bestDx = dx;
        }
      }
      if (bestSadX >= zeroSadX * 0.68) bestDx = 0;
    }

    let zeroSadY = 0;
    for (let y = margin; y < ANALYZE_H - margin; y += 6) {
      zeroSadY += Math.abs(rowCurr[y] - rowPrev[y]);
    }
    let bestDy = 0;
    let bestSadY = zeroSadY;
    if (zeroSadY > 180) {
      for (let dy = -6; dy <= 6; dy++) {
        if (dy === 0) continue;
        let sad = 0;
        for (let y = margin; y < ANALYZE_H - margin; y += 6) {
          sad += Math.abs(rowCurr[y] - rowPrev[y - dy]);
        }
        if (sad < bestSadY) {
          bestSadY = sad;
          bestDy = dy;
        }
      }
      if (bestSadY >= zeroSadY * 0.68) bestDy = 0;
    }

    if (bestDx === 0 && bestDy === 0) return { dx: 0, dy: 0 };

    // 2D Pixel-Diff Verification: confirm global pixel difference actually drops by >= 25%
    // (prevents local moving objects or sensor noise from causing EIS self-jitter)
    let zeroPixSad = 0;
    let shiftPixSad = 0;
    for (let y = 16; y < ANALYZE_H - 16; y += 20) {
      const sy = y + bestDy;
      for (let x = 16; x < ANALYZE_W - 16; x += 24) {
        const sx = x + bestDx;
        const pi = (y * ANALYZE_W + x) * 4;
        const si = (sy * ANALYZE_W + sx) * 4;
        zeroPixSad += Math.abs(curr[pi] - prev[pi]) + Math.abs(curr[pi + 1] - prev[pi + 1]) + Math.abs(curr[pi + 2] - prev[pi + 2]);
        shiftPixSad += Math.abs(curr[si] - prev[pi]) + Math.abs(curr[si + 1] - prev[pi + 1]) + Math.abs(curr[si + 2] - prev[pi + 2]);
      }
    }
    if (zeroPixSad < 400 || shiftPixSad >= zeroPixSad * 0.75) {
      return { dx: 0, dy: 0 };
    }

    return { dx: bestDx, dy: bestDy };
  }

  // Main 30 FPS processing loop
  function loop(now) {
    if (!state.running) return;
    state.rafId = requestAnimationFrame(loop);

    if (state.paused) return;

    const targetFps = parseInt(targetFpsSelect.value, 10) || 30;
    const frameInterval = 1000 / targetFps;
    // Allow 4ms tolerance so 60Hz vsync (33.3ms for 2 frames) locks cleanly to 30 FPS
    if (state.lastProcessTime && now - state.lastProcessTime < frameInterval - 4) {
      return;
    }
    state.lastProcessTime = now;

    const t0 = performance.now();

    // 1. Acquire source frame
    let srcElement = sourceVideo;
    if (state.mode === 'sim') {
      renderSimFrame();
      srcElement = simCanvas;
    } else if (sourceVideo.readyState < 2) {
      return;
    }

    // Draw source to analysis canvas (320x240)
    workCtx.drawImage(srcElement, 0, 0, ANALYZE_W, ANALYZE_H);
    const currImageData = workCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H);
    const rawCurr = currImageData.data;

    // First frame initialization
    if (!state.prevFrame) {
      state.prevFrame = new Uint8ClampedArray(rawCurr);
      frameRing[0].set(rawCurr);
      frameRingCount = 1;
      frameRingHead = 1;
      avgFrame.set(rawCurr);
      longAvgMotion.fill(0);
      state.avgInitialized = true;
      outCtx.drawImage(srcElement, 0, 0, DISPLAY_W, DISPLAY_H);
      return;
    }

    const dt = state.lastDecayTime ? Math.min(0.25, (now - state.lastDecayTime) / 1000) : 0.033;
    state.lastDecayTime = now;

    // Pick comparison frame from ring buffer (t - gap) unless Reference Lock is active
    const frameGap = Math.min(frameRingCount, parseInt(frameGapSlider.value, 10) || 1);
    const prev = state.refLocked
      ? state.prevFrame
      : frameRing[(frameRingHead - frameGap + MAX_FRAME_GAP) % MAX_FRAME_GAP];
    const tolerance = parseInt(toleranceSlider.value, 10);
    const fatigueSeconds = parseFloat(fatigueTimeSlider.value) || 0;
    const avgAlpha = fatigueSeconds > 0
      ? Math.min(0.25, dt / Math.max(0.4, fatigueSeconds * 0.55))
      : 0.04;
    const useAvgDiff = diffSourceSelect.value === 'avg';

    const useEIS = chkEIS.checked && !state.refLocked;
    let eisDx = 0;
    let eisDy = 0;
    let curr = rawCurr;

    // Bottom-level Traditional EIS: shift current frame to cancel ±1..6px camera micro-jitter
    if (useEIS && !(state.mode === 'sim' && (simSceneSelect.value === 'movingBg' || simSceneSelect.value === 'panLeft'))) {
      const microShift = estimateMicroEIS(prev, rawCurr);
      if (microShift.dx !== 0 || microShift.dy !== 0) {
        eisDx = microShift.dx;
        eisDy = microShift.dy;
        for (let y = 0; y < ANALYZE_H; y++) {
          const sy = Math.max(0, Math.min(ANALYZE_H - 1, y + eisDy));
          const rowOff = y * ANALYZE_W;
          const sRowOff = sy * ANALYZE_W;
          for (let x = 0; x < ANALYZE_W; x++) {
            const sx = Math.max(0, Math.min(ANALYZE_W - 1, x + eisDx));
            const di = (rowOff + x) * 4;
            const si = (sRowOff + sx) * 4;
            stabCurr[di] = rawCurr[si];
            stabCurr[di + 1] = rawCurr[si + 1];
            stabCurr[di + 2] = rawCurr[si + 2];
            stabCurr[di + 3] = 255;
          }
        }
        curr = stabCurr;
      }
    }

    const diffOut = diffImageData.data;
    const maskOut = maskImageData.data;

    let changedPixelCount = 0;
    let sumDelta = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    // 2. Uncompensated Real-Time Frame-Gap Pass FIRST (so Relative-Stillness Mode has highest priority)
    for (let p = 0, i = 0; p < ANALYZE_PIXELS; p++, i += 4) {
      const rPrev = prev[i];
      const gPrev = prev[i + 1];
      const bPrev = prev[i + 2];

      const rCurr = curr[i];
      const gCurr = curr[i + 1];
      const bCurr = curr[i + 2];
      sumR += rCurr;
      sumG += gCurr;
      sumB += bCurr;

      // Update long-term average frame (EMA over past few frames to past few seconds)
      const rAvg = avgFrame[i] * (1 - avgAlpha) + rCurr * avgAlpha;
      const gAvg = avgFrame[i + 1] * (1 - avgAlpha) + gCurr * avgAlpha;
      const bAvg = avgFrame[i + 2] * (1 - avgAlpha) + bCurr * avgAlpha;
      avgFrame[i] = rAvg;
      avgFrame[i + 1] = gAvg;
      avgFrame[i + 2] = bAvg;
      avgFrame[i + 3] = 255;

      // Render either frame-to-frame overlay or long-term average overlay
      if (useAvgDiff) {
        diffOut[i]     = ((255 - (rAvg | 0)) + rCurr) >> 1;
        diffOut[i + 1] = ((255 - (gAvg | 0)) + gCurr) >> 1;
        diffOut[i + 2] = ((255 - (bAvg | 0)) + bCurr) >> 1;
      } else {
        diffOut[i]     = ((255 - rPrev) + rCurr) >> 1;
        diffOut[i + 1] = ((255 - gPrev) + gCurr) >> 1;
        diffOut[i + 2] = ((255 - bPrev) + bCurr) >> 1;
      }
      diffOut[i + 3] = 255;

      // Delta magnitude: ALWAYS computed from real-time frame-gap (t - gap vs t)
      const dr = rCurr > rPrev ? rCurr - rPrev : rPrev - rCurr;
      const dg = gCurr > gPrev ? gCurr - gPrev : gPrev - gCurr;
      const db = bCurr > bPrev ? bCurr - bPrev : bPrev - bCurr;
      const delta = (dr + dg + db) * 0.333333;
      frameDelta[p] = delta;
      sumDelta += delta;

      if (delta > tolerance) {
        binaryMask[p] = 1;
        changedPixelCount++;
        maskOut[i] = 255;
        maskOut[i + 1] = 80;
        maskOut[i + 2] = 80;
        maskOut[i + 3] = 255;
      } else {
        binaryMask[p] = 0;
        maskOut[i] = 12;
        maskOut[i + 1] = 16;
        maskOut[i + 2] = 22;
        maskOut[i + 3] = 255;
      }
    }

    const rawChangedRatio = changedPixelCount / ANALYZE_PIXELS;
    const effectiveMeanDelta = sumDelta / ANALYZE_PIXELS;
    const meanR = sumR / ANALYZE_PIXELS;
    const meanG = sumG / ANALYZE_PIXELS;
    const meanB = sumB / ANALYZE_PIXELS;

    const minArea = parseInt(minAreaSlider.value, 10);
    const mergeDist = parseInt(mergeDistSlider.value, 10);
    const scaledMergeDist = Math.round(mergeDist * 0.5);
    const normalMinArea = Math.max(2, Math.round(minArea * 0.25));
    const frameArea = DISPLAY_W * DISPLAY_H;

    let regions = null;
    let stationaryValid = false;
    let stationaryRegions = null;
    let usePanComp = false;

    // PRIORITY 1: Relative-Stillness Mode (checked BEFORE Pan Mode, with ~100ms switch debounce)
    const bgInvertRatioThresh = (parseInt(bgInvertRatioSlider.value, 10) || 35) / 100;
    const stationaryCap = parseInt(stationaryCapSlider.value, 10) || 39;

    if (chkAutoInvertBg.checked && !state.refLocked && (rawChangedRatio > bgInvertRatioThresh || effectiveMeanDelta > tolerance * 1.6)) {
      const stationaryThresh = Math.min(
        stationaryCap,
        Math.max(tolerance * 2.2 + 6, effectiveMeanDelta * 0.62)
      );

      dilatedMask.fill(0);
      for (let y = 4; y < ANALYZE_H - 4; y++) {
        const rowOff = y * ANALYZE_W;
        for (let x = 4; x < ANALYZE_W - 4; x++) {
          const p = rowOff + x;
          const i = p * 4;
          const avgD = (
            Math.abs(curr[i] - avgFrame[i]) +
            Math.abs(curr[i + 1] - avgFrame[i + 1]) +
            Math.abs(curr[i + 2] - avgFrame[i + 2])
          ) * 0.333333;
          const stillnessDelta = Math.max(frameDelta[p], avgD);
          dilatedMask[p] = stillnessDelta <= stationaryThresh ? 1 : 0;
        }
      }

      for (let y = 0; y < ANALYZE_H; y++) {
        const rowOff = y * ANALYZE_W;
        const inBoundsY = y >= 4 && y < ANALYZE_H - 4;
        for (let x = 0; x < ANALYZE_W; x++) {
          const p = rowOff + x;
          let keep = 0;
          if (inBoundsY && x >= 4 && x < ANALYZE_W - 4 && dilatedMask[p] === 1) {
            const sum =
              dilatedMask[p - ANALYZE_W - 1] + dilatedMask[p - ANALYZE_W] + dilatedMask[p - ANALYZE_W + 1] +
              dilatedMask[p - 1] + 1 + dilatedMask[p + 1] +
              dilatedMask[p + ANALYZE_W - 1] + dilatedMask[p + ANALYZE_W] + dilatedMask[p + ANALYZE_W + 1];
            if (sum >= 7) keep = 1;
          }
          binaryMask[p] = keep;
        }
      }

      const stationaryMinArea = Math.max(45, Math.round(minArea * 0.25));
      stationaryRegions = findAndMergeRegions(stationaryMinArea, scaledMergeDist, curr, meanR, meanG, meanB);

      let maxStatCov = 0;
      for (const r of stationaryRegions) {
        const cov = (r.w * r.h) / frameArea;
        if (cov > maxStatCov) maxStatCov = cov;
      }

      if (stationaryRegions.length > 0 && maxStatCov < 0.72) {
        stationaryValid = true;
      }
    }

    // 100ms (~0.1s) mode-switch debounce to prevent single-frame mode flicker
    const MODE_DEBOUNCE_MS = 100;
    if (stationaryValid) {
      state.bgUninvertPendingSince = 0;
      if (!state.bgInverted) {
        if (state.bgInvertPendingSince === 0) state.bgInvertPendingSince = now;
        if (now - state.bgInvertPendingSince >= MODE_DEBOUNCE_MS) {
          state.bgInverted = true;
        }
      }
    } else {
      state.bgInvertPendingSince = 0;
      if (state.bgInverted) {
        if (state.bgUninvertPendingSince === 0) state.bgUninvertPendingSince = now;
        if (now - state.bgUninvertPendingSince >= MODE_DEBOUNCE_MS) {
          state.bgInverted = false;
        }
      }
    }

    if (state.bgInverted && stationaryValid) {
      regions = stationaryRegions;
      for (let p = 0, i = 0; p < ANALYZE_PIXELS; p++, i += 4) {
        if (binaryMask[p] === 1) {
          maskOut[i] = 16;
          maskOut[i + 1] = 220;
          maskOut[i + 2] = 150;
        } else {
          maskOut[i] = 12;
          maskOut[i + 1] = 16;
          maskOut[i + 2] = 22;
        }
      }
    } else {
      // Restore normal binaryMask if not in inverted mode
      for (let p = 0; p < ANALYZE_PIXELS; p++) {
        binaryMask[p] = frameDelta[p] > tolerance ? 1 : 0;
      }
    }

    // PRIORITY 2: Global Pan Compensation (only when stationary foreground was NOT locked)
    if (!regions) {
      const panShift = estimateGlobalPan(prev, curr);
      const panMag = Math.hypot(panShift.dx, panShift.dy);
      const panSign = panMag >= 3
        ? (Math.abs(panShift.dx) >= Math.abs(panShift.dy) ? Math.sign(panShift.dx) : Math.sign(panShift.dy) * 2)
        : 0;
      if (panSign !== 0 && panSign === state.lastPanSign) {
        state.panStreak++;
      } else {
        state.panStreak = panSign !== 0 ? 1 : 0;
      }
      state.lastPanSign = panSign;

      usePanComp = chkPanComp.checked && !state.refLocked && state.panStreak >= 2 && panMag >= 3;
      if (usePanComp) {
        const compDx = panShift.dx;
        const compDy = panShift.dy;
        changedPixelCount = 0;

        // Compute frame-wide mean color salience so high-contrast targets moving
        // at the same speed as the panning background can be rescued instead of erased.
        const useSalientRescue = chkPanSalientRescue.checked;
        let salienceRescueThresh = 999;
        if (useSalientRescue) {
          let sumSal = 0;
          let salSamples = 0;
          for (let p = 0; p < ANALYZE_PIXELS; p += 4) {
            const idx = p * 4;
            const sr = curr[idx] > meanR ? curr[idx] - meanR : meanR - curr[idx];
            const sg = curr[idx + 1] > meanG ? curr[idx + 1] - meanG : meanG - curr[idx + 1];
            const sb = curr[idx + 2] > meanB ? curr[idx + 2] - meanB : meanB - curr[idx + 2];
            sumSal += (sr + sg + sb) * 0.333333;
            salSamples++;
          }
          const meanSalience = sumSal / Math.max(1, salSamples);
          salienceRescueThresh = Math.max(26, meanSalience * 2.1 + 14);
        }

        for (let y = 0; y < ANALYZE_H; y++) {
          const sy = compDy !== 0 ? Math.max(0, Math.min(ANALYZE_H - 1, y - compDy)) : y;
          const rowOff = y * ANALYZE_W;
          const sRowOff = sy * ANALYZE_W;
          for (let x = 0; x < ANALYZE_W; x++) {
            const p = rowOff + x;
            const i = p * 4;
            const sx = compDx !== 0 ? Math.max(0, Math.min(ANALYZE_W - 1, x - compDx)) : x;
            const si = (sRowOff + sx) * 4;

            const rPrev = prev[si];
            const gPrev = prev[si + 1];
            const bPrev = prev[si + 2];
            const rCurr = curr[i];
            const gCurr = curr[i + 1];
            const bCurr = curr[i + 2];

            if (!useAvgDiff) {
              diffOut[i]     = ((255 - rPrev) + rCurr) >> 1;
              diffOut[i + 1] = ((255 - gPrev) + gCurr) >> 1;
              diffOut[i + 2] = ((255 - bPrev) + bCurr) >> 1;
            }

            const dr = rCurr > rPrev ? rCurr - rPrev : rPrev - rCurr;
            const dg = gCurr > gPrev ? gCurr - gPrev : gPrev - gCurr;
            const db = bCurr > bPrev ? bCurr - bPrev : bPrev - bCurr;
            const delta = (dr + dg + db) * 0.333333;

            let keepPixel = delta > tolerance;
            if (!keepPixel && useSalientRescue && frameDelta[p] > tolerance) {
              const sr = rCurr > meanR ? rCurr - meanR : meanR - rCurr;
              const sg = gCurr > meanG ? gCurr - meanG : meanG - gCurr;
              const sb = bCurr > meanB ? bCurr - meanB : meanB - bCurr;
              const salience = (sr + sg + sb) * 0.333333;
              if (salience >= salienceRescueThresh) {
                keepPixel = true;
              }
            }

            if (keepPixel) {
              binaryMask[p] = 1;
              changedPixelCount++;
              maskOut[i] = 255;
              maskOut[i + 1] = 80;
              maskOut[i + 2] = 80;
            } else {
              binaryMask[p] = 0;
              maskOut[i] = 12;
              maskOut[i + 1] = 16;
              maskOut[i + 2] = 22;
            }
          }
        }

        // Advect existing focus tracks along with camera pan
        if (state.focusTracks.length > 0) {
          const advX = compDx * (DISPLAY_W / ANALYZE_W);
          const advY = compDy * (DISPLAY_H / ANALYZE_H);
          for (const tr of state.focusTracks) {
            if (tr.isDefaultCenter) continue;
            tr.cx += advX;
            tr.cy += advY;
            tr.x += advX;
            tr.y += advY;
            if (tr.hull) {
              for (const pt of tr.hull) {
                pt.x += advX;
                pt.y += advY;
              }
            }
          }
        }
      }

      // Temporal 2-Frame Persistence Gate (T AND T-1):
      // Only keep binary mask pixels that appear in both current frame and previous frame
      currRawBinaryMask.set(binaryMask);
      if (chkTemporalMask.checked && state.hasPrevRawMask) {
        let keptCount = 0;
        if (usePanComp) {
          const compDx = panShift.dx;
          const compDy = panShift.dy;
          for (let y = 0; y < ANALYZE_H; y++) {
            const py = y - compDy;
            const rowOff = y * ANALYZE_W;
            const pRowOff = py * ANALYZE_W;
            const inY = py >= 0 && py < ANALYZE_H;
            for (let x = 0; x < ANALYZE_W; x++) {
              const p = rowOff + x;
              if (currRawBinaryMask[p] === 0) continue;
              const px = x - compDx;
              const persist = inY && px >= 0 && px < ANALYZE_W && prevRawBinaryMask[pRowOff + px] === 1;
              if (persist) {
                keptCount++;
              } else {
                binaryMask[p] = 0;
                const i = p * 4;
                maskOut[i] = 12;
                maskOut[i + 1] = 16;
                maskOut[i + 2] = 22;
              }
            }
          }
        } else {
          for (let p = 0; p < ANALYZE_PIXELS; p++) {
            if (currRawBinaryMask[p] === 0) continue;
            if (prevRawBinaryMask[p] === 1) {
              keptCount++;
            } else {
              binaryMask[p] = 0;
              const i = p * 4;
              maskOut[i] = 12;
              maskOut[i + 1] = 16;
              maskOut[i + 2] = 22;
            }
          }
        }
        changedPixelCount = keptCount;
      }
      prevRawBinaryMask.set(currRawBinaryMask);
      state.hasPrevRawMask = true;

      // Separable KxK Local Density Filter (supports 3x3, 4x4, 5x5, 6x6...9x9, NO dilation):
      // erases sparse jitter edges while keeping surviving pixels at their exact original positions
      const runAntiJitterDensityFilter = (kernelSize = 5, densityPct = 56) => {
        const K = Math.max(3, Math.min(9, kernelSize | 0));
        const halfBack = Math.floor((K - 1) / 2);
        const halfFwd = K - 1 - halfBack;
        const minPixels = Math.max(1, Math.round(K * K * (densityPct / 100)));

        horizSum.fill(0);

        // 1. Horizontal K-tap sum
        for (let y = 0; y < ANALYZE_H; y++) {
          const rowOff = y * ANALYZE_W;
          for (let x = halfBack; x < ANALYZE_W - halfFwd; x++) {
            const p = rowOff + x;
            let s = 0;
            for (let dx = -halfBack; dx <= halfFwd; dx++) {
              s += binaryMask[p + dx];
            }
            horizSum[p] = s;
          }
        }

        // 2. Vertical K-tap sum -> keep pixel only if KxK neighborhood has >= minPixels active pixels
        changedPixelCount = 0;
        for (let y = 0; y < ANALYZE_H; y++) {
          const rowOff = y * ANALYZE_W;
          const inBoundsY = y >= halfBack && y < ANALYZE_H - halfFwd;
          for (let x = 0; x < ANALYZE_W; x++) {
            const p = rowOff + x;
            const i = p * 4;
            let keep = 0;
            if (inBoundsY && x >= halfBack && x < ANALYZE_W - halfFwd && binaryMask[p] === 1) {
              let sumKxK = 0;
              for (let dy = -halfBack; dy <= halfFwd; dy++) {
                sumKxK += horizSum[p + dy * ANALYZE_W];
              }
              if (sumKxK >= minPixels) keep = 1;
            }
            binaryMask[p] = keep;
            if (keep) {
              changedPixelCount++;
              maskOut[i] = 255;
              maskOut[i + 1] = 80;
              maskOut[i + 2] = 80;
            } else {
              maskOut[i] = 12;
              maskOut[i + 1] = 16;
              maskOut[i + 2] = 22;
            }
          }
        }
      };

      // Estimate real-time mask noise (sparse 1-2px specks) to dynamically scale kernel size 3x3 <-> 9x9
      let sparseSpecks = 0;
      for (let y = 2; y < ANALYZE_H - 2; y += 2) {
        const rowOff = y * ANALYZE_W;
        for (let x = 2; x < ANALYZE_W - 2; x += 2) {
          const p = rowOff + x;
          if (binaryMask[p] === 0) continue;
          const n4 = binaryMask[p - 1] + binaryMask[p + 1] + binaryMask[p - ANALYZE_W] + binaryMask[p + ANALYZE_W];
          if (n4 <= 1) sparseSpecks++;
        }
      }
      const rawNoiseScore = Math.min(1.0, sparseSpecks / 140);
      state.smoothedNoise = state.smoothedNoise * 0.85 + rawNoiseScore * 0.15;
      state.adaptiveKernel = Math.max(3, Math.min(9, Math.round(3 + state.smoothedNoise * 6)));

      const densityMode = densityFilterSelect.value;
      const densityKernel = chkAutoKernel.checked
        ? state.adaptiveKernel
        : (parseInt(densityKernelSlider.value, 10) || 5);
      const densityPct = parseInt(densityThreshSlider.value, 10) || 56;
      const densityCovThresh = (parseInt(densityCovSlider.value, 10) || 50) / 100;

      if (chkAutoKernel.checked && parseInt(densityKernelSlider.value, 10) !== densityKernel) {
        densityKernelSlider.value = densityKernel;
        syncDensityLabels();
      }

      if (densityMode === 'always') {
        runAntiJitterDensityFilter(densityKernel, densityPct);
      }

      // PRIORITY 3: Normal / Pan-Compensated Region Extraction
      regions = findAndMergeRegions(normalMinArea, scaledMergeDist, curr, meanR, meanG, meanB);

      // Dynamic KxK Density Filter: trigger based on coverage, thin-edge outline, scatter, or high sensor noise
      if (densityMode === 'auto' && regions.length > 0) {
        let maxCov = 0;
        let totalCov = 0;
        let hasThinEdgeOutline = false;
        for (const r of regions) {
          const boxArea = r.w * r.h;
          const cov = boxArea / frameArea;
          totalCov += cov;
          if (cov > maxCov) maxCov = cov;
          const fillRatio = (r.pixelCount * 4) / Math.max(1, boxArea);
          if (cov >= 0.04 && fillRatio < 0.24) {
            hasThinEdgeOutline = true;
          }
        }
        const manyScattered = regions.length >= 5 && rawChangedRatio < 0.16;
        const highNoise = state.smoothedNoise >= 0.45;
        if (maxCov >= densityCovThresh || totalCov >= densityCovThresh + 0.05 || hasThinEdgeOutline || manyScattered || highNoise) {
          runAntiJitterDensityFilter(densityKernel, densityPct);
          regions = findAndMergeRegions(normalMinArea, scaledMergeDist, curr, meanR, meanG, meanB);
        }
      }
    }

    // Update live scene mode badge
    const smoothedPanMag = Math.hypot(state.panDx, state.panDy);
    if (state.bgInverted) {
      sceneModeBadge.textContent = '⚡ 背景高速運動 · 反選靜止前景';
      sceneModeBadge.classList.add('badge-alert');
    } else if (chkPanComp.checked && smoothedPanMag > 2.0) {
      const dirLabel = Math.abs(state.panDx) >= Math.abs(state.panDy)
        ? (state.panDx > 0 ? '⬅️ 鏡頭左轉 · 左側新畫面優先' : '➡️ 鏡頭右轉 · 右側新畫面優先')
        : (state.panDy > 0 ? '⬆️ 鏡頭上仰 · 上方新畫面優先' : '⬇️ 鏡頭下俯 · 下方新畫面優先');
      sceneModeBadge.textContent = dirLabel;
      sceneModeBadge.classList.add('badge-alert');
    } else {
      sceneModeBadge.textContent = '標準前景模式';
      sceneModeBadge.classList.remove('badge-alert');
    }

    // Update long-term average motion overlay (EMA of cleanBinaryMask)
    for (let p = 0; p < ANALYZE_PIXELS; p++) {
      longAvgMotion[p] = longAvgMotion[p] * (1 - avgAlpha) + cleanBinaryMask[p] * avgAlpha;
    }

    // 3.5 Update Time-based Focus Tracks (Gradual Decay) & Pixel-Accurate Contour Attention Map
    updateFocusTracks(regions, now, dt);
    updateAttentionMap(dt);

    // 4. Render outputs
    diffImgCtx.putImageData(diffImageData, 0, 0);
    maskImgCtx.putImageData(maskImageData, 0, 0);

    const viewMode = viewModeSelect.value;

    // Copy current source to hiResCanvas (640x480) once per frame, applying EIS shift if active
    if (eisDx !== 0 || eisDy !== 0) {
      hiResCtx.fillStyle = '#070a0f';
      hiResCtx.fillRect(0, 0, DISPLAY_W, DISPLAY_H);
      hiResCtx.drawImage(srcElement, -eisDx * 2, -eisDy * 2, DISPLAY_W, DISPLAY_H);
    } else {
      hiResCtx.drawImage(srcElement, 0, 0, DISPLAY_W, DISPLAY_H);
    }

    // Draw Diff Canvas
    diffCtx.imageSmoothingEnabled = false;
    diffCtx.drawImage(diffImgCanvas, 0, 0, DISPLAY_W, DISPLAY_H);

    // Draw Mask Canvas
    maskCtx.imageSmoothingEnabled = false;
    maskCtx.drawImage(maskImgCanvas, 0, 0, DISPLAY_W, DISPLAY_H);

    // Draw Primary Canvas (either Overlay-only, Foveated Focus, or Standard Live Feed)
    if (viewMode === 'overlayOnly') {
      outCtx.imageSmoothingEnabled = false;
      outCtx.drawImage(diffImgCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
    } else {
      if (chkFoveated.checked) {
        renderFoveatedFrame(outCtx, state.focusTracks);
      } else {
        outCtx.imageSmoothingEnabled = true;
        outCtx.drawImage(hiResCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
      }
      if (chkShowHeatmap.checked && changedPixelCount > 0) {
        outCtx.save();
        outCtx.globalAlpha = 0.25;
        outCtx.imageSmoothingEnabled = false;
        outCtx.drawImage(maskImgCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
        outCtx.restore();
      }
    }

    // Draw circles/boxes using persistent focusTracks (with attention decay opacity)
    drawAnnotations(outCtx, state.focusTracks);
    if (viewMode === 'dual' || viewMode === 'triple') {
      drawAnnotations(diffCtx, state.focusTracks);
    }

    // Update live cutout thumbnails (~8 Hz to preserve 30 FPS)
    if (now - state.lastCutoutRender >= 120) {
      state.lastCutoutRender = now;
      renderLiveCutouts(now);
    }

    // 5. Update ring buffer & previous frame with UNSHIFTED rawCurr so EIS never creates a feedback loop
    if (!state.refLocked) {
      state.prevFrame.set(rawCurr);
      frameRing[frameRingHead].set(rawCurr);
      frameRingHead = (frameRingHead + 1) % MAX_FRAME_GAP;
      if (frameRingCount < MAX_FRAME_GAP) frameRingCount++;
    }

    // 6. Telemetry
    const procMs = performance.now() - t0;
    procTimeValue.textContent = procMs.toFixed(1);
    regionCountValue.textContent = state.focusTracks.length;
    changeRatioValue.textContent = ((changedPixelCount / ANALYZE_PIXELS) * 100).toFixed(1) + '%';

    state.fpsFrames++;
    if (now - state.fpsLastUpdate >= 500) {
      const actualFps = (state.fpsFrames * 1000) / (now - state.fpsLastUpdate);
      fpsValue.textContent = actualFps.toFixed(1);
      fpsValue.classList.toggle('fps-ok', actualFps >= targetFps - 3);
      fpsValue.classList.toggle('fps-warn', actualFps < targetFps - 3);
      state.fpsFrames = 0;
      state.fpsLastUpdate = now;
    }
  }

  // Fast iterative BFS connected-component extraction + proximity box merging
  function findAndMergeRegions(minArea, mergeDist, currData, meanR, meanG, meanB) {
    visited.fill(0);
    cleanBinaryMask.fill(0);
    const rawBoxes = [];

    for (let y = 0; y < ANALYZE_H; y++) {
      const rowOffset = y * ANALYZE_W;
      for (let x = 0; x < ANALYZE_W; x++) {
        const startIdx = rowOffset + x;
        if (binaryMask[startIdx] === 0 || visited[startIdx] === 1) continue;

        let head = 0;
        let tail = 0;
        bfsQueue[tail++] = startIdx;
        visited[startIdx] = 1;

        let minX = x, maxX = x;
        let minY = y, maxY = y;
        let count = 0;

        while (head < tail) {
          const idx = bfsQueue[head++];
          const cx = idx % ANALYZE_W;
          const cy = (idx - cx) / ANALYZE_W;
          count++;

          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          // 4-connected neighbors
          if (cx > 0) {
            const left = idx - 1;
            if (binaryMask[left] === 1 && visited[left] === 0) {
              visited[left] = 1;
              bfsQueue[tail++] = left;
            }
          }
          if (cx < ANALYZE_W - 1) {
            const right = idx + 1;
            if (binaryMask[right] === 1 && visited[right] === 0) {
              visited[right] = 1;
              bfsQueue[tail++] = right;
            }
          }
          if (cy > 0) {
            const up = idx - ANALYZE_W;
            if (binaryMask[up] === 1 && visited[up] === 0) {
              visited[up] = 1;
              bfsQueue[tail++] = up;
            }
          }
          if (cy < ANALYZE_H - 1) {
            const down = idx + ANALYZE_W;
            if (binaryMask[down] === 1 && visited[down] === 0) {
              visited[down] = 1;
              bfsQueue[tail++] = down;
            }
          }
        }

        if (count >= minArea) {
          let motionSum = 0;
          let rSum = 0, gSum = 0, bSum = 0;
          for (let k = 0; k < tail; k++) {
            const px = bfsQueue[k];
            cleanBinaryMask[px] = 1;
            motionSum += longAvgMotion[px];
            const pi = px * 4;
            rSum += currData[pi];
            gSum += currData[pi + 1];
            bSum += currData[pi + 2];
          }
          const regR = rSum / count;
          const regG = gSum / count;
          const regB = bSum / count;

          // Also sample bounding-box center pixel so hollow-edge detections still read true object interior color
          const midX = (minX + maxX) >> 1;
          const midY = (minY + maxY) >> 1;
          const midI = (midY * ANALYZE_W + midX) * 4;
          const cR = currData[midI], cG = currData[midI + 1], cB = currData[midI + 2];

          const meanL = 0.2126 * meanR + 0.7152 * meanG + 0.0722 * meanB;
          const meanRG = meanR - meanG;
          const meanBY = meanB - 0.5 * (meanR + meanG);

          const calcPerceptual = (r, g, b) => {
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            const rg = r - g;
            const by = b - 0.5 * (r + g);
            const lumDiff = Math.abs(lum - meanL) / 255;
            const oppDiff = (Math.abs(rg - meanRG) + Math.abs(by - meanBY)) / 510;
            return Math.min(1.0, 0.35 * lumDiff + 1.45 * oppDiff);
          };

          const contrastScore = Math.max(
            calcPerceptual(regR, regG, regB),
            calcPerceptual(cR, cG, cB)
          );

          const hull = buildComponentHull(bfsQueue, tail, minY, maxY, DISPLAY_W / ANALYZE_W, DISPLAY_H / ANALYZE_H);
          rawBoxes.push({ minX, minY, maxX, maxY, count, hull, avgMotionHistory: motionSum / count, contrastScore });
        }
      }
    }

    // Merge nearby boxes
    if (mergeDist > 0 && rawBoxes.length > 1) {
      let merged = true;
      while (merged) {
        merged = false;
        for (let i = 0; i < rawBoxes.length; i++) {
          const a = rawBoxes[i];
          if (!a) continue;
          for (let j = i + 1; j < rawBoxes.length; j++) {
            const b = rawBoxes[j];
            if (!b) continue;
            const overlapX = a.minX - mergeDist <= b.maxX && a.maxX + mergeDist >= b.minX;
            const overlapY = a.minY - mergeDist <= b.maxY && a.maxY + mergeDist >= b.minY;
            if (overlapX && overlapY) {
              a.minX = Math.min(a.minX, b.minX);
              a.minY = Math.min(a.minY, b.minY);
              a.maxX = Math.max(a.maxX, b.maxX);
              a.maxY = Math.max(a.maxY, b.maxY);
              a.avgMotionHistory = ((a.avgMotionHistory || 0) * a.count + (b.avgMotionHistory || 0) * b.count) / (a.count + b.count);
              a.contrastScore = Math.max(a.contrastScore || 0, b.contrastScore || 0);
              a.count += b.count;
              if (a.hull && b.hull) {
                a.hull = computeConvexHull(a.hull.concat(b.hull));
              }
              rawBoxes[j] = null;
              merged = true;
            }
          }
        }
      }
    }

    const scaleX = DISPLAY_W / ANALYZE_W;
    const scaleY = DISPLAY_H / ANALYZE_H;

    return rawBoxes
      .filter(Boolean)
      .sort((a, b) => b.count - a.count)
      .slice(0, 25)
      .map((b) => {
        const x = b.minX * scaleX;
        const y = b.minY * scaleY;
        const w = (b.maxX - b.minX + 1) * scaleX;
        const h = (b.maxY - b.minY + 1) * scaleY;
        return {
          x,
          y,
          w,
          h,
          cx: x + w * 0.5,
          cy: y + h * 0.5,
          radius: Math.max(16, Math.hypot(w, h) * 0.5 + 6),
          pixelCount: b.count,
          avgMotionHistory: b.avgMotionHistory || 0,
          contrastScore: b.contrastScore || 0,
          hull: b.hull,
        };
      });
  }

  // Default center 5% area focus region when no changes exist in the frame
  function createDefaultCenterTrack() {
    const area5Pct = DISPLAY_W * DISPLAY_H * 0.05;
    const r = Math.round(Math.sqrt(area5Pct / Math.PI)); // ~70 px
    const w = Math.round(DISPLAY_W * Math.sqrt(0.05));    // ~143 px
    const h = Math.round(DISPLAY_H * Math.sqrt(0.05));    // ~107 px
    const cx = DISPLAY_W * 0.5;
    const cy = DISPLAY_H * 0.5;
    return {
      id: 0,
      isDefaultCenter: true,
      isPrimary: true,
      cx,
      cy,
      radius: r,
      x: cx - w * 0.5,
      y: cy - h * 0.5,
      w,
      h,
      attention: 1.0,
      priority: 1.0,
      pixelCount: 0,
      createdAt: performance.now(),
      lastActiveAt: performance.now(),
    };
  }

  // Compute attention priority score & per-factor breakdown (separated for inverted-background mode vs normal/pan mode)
  function computeRegionPriority(reg, existingTracks) {
    const maxCenterDist = Math.hypot(DISPLAY_W * 0.5, DISPLAY_H * 0.5);
    const distToCenter = Math.hypot(reg.cx - DISPLAY_W * 0.5, reg.cy - DISPLAY_H * 0.5);
    const centerScore = Math.max(0, 1.0 - distToCenter / maxCenterDist);
    const sizeScore = Math.min(1.0, (reg.pixelCount || 10) / 1600);

    // Separate scoring for moving-background / stationary-foreground inversion mode
    if (state.bgInverted) {
      const total = 0.55 * sizeScore + 0.45 * centerScore;
      return {
        total,
        breakdown: { contrast: 0, pan: 0, neighbor: 0, sizeCenter: total, isInverted: true, sizeScore, centerScore },
      };
    }

    const w = state.priorityWeights;
    const neighborPad = parseInt(neighborRangeSlider.value, 10) || 90;

    // Neighbor bonus: regions near an existing active focus zone gain focus more easily
    let neighborBonus = 0;
    for (const tr of existingTracks) {
      if (tr.isDefaultCenter) continue;
      const dist = Math.hypot(reg.cx - tr.cx, reg.cy - tr.cy);
      const neighborRange = tr.radius + reg.radius + neighborPad;
      if (dist <= neighborRange) {
        const proximity = 1.0 - dist / neighborRange;
        const bonus = proximity * (0.25 + 0.15 * tr.attention);
        if (bonus > neighborBonus) neighborBonus = bonus;
      }
    }

    // Incoming-edge bias during rapid camera pan: new content entering from the pan direction gets priority
    let incomingEdgeBonus = 0;
    if (chkPanBias.checked) {
      const panMag = Math.hypot(state.panDx, state.panDy);
      if (panMag > 2.0) {
        const panStrength = Math.min(1.0, (panMag - 2.0) / 8.0);
        const wx = Math.abs(state.panDx) / panMag;
        const wy = Math.abs(state.panDy) / panMag;
        const scoreX = state.panDx >= 0 ? (1.0 - reg.cx / DISPLAY_W) : (reg.cx / DISPLAY_W);
        const scoreY = state.panDy >= 0 ? (1.0 - reg.cy / DISPLAY_H) : (reg.cy / DISPLAY_H);
        const incomingScore = wx * scoreX + wy * scoreY;
        incomingEdgeBonus = 0.65 * panStrength * incomingScore;
      }
    }

    const contrastWeight = parseFloat(contrastWeightSlider.value) || 0;
    const contrastVal = contrastWeight * 0.85 * (reg.contrastScore || 0) * w.contrast;
    const panVal = incomingEdgeBonus * w.pan;
    const neighborVal = neighborBonus * w.neighbor;
    const sizeCenterVal = (0.30 * sizeScore + 0.25 * centerScore) * w.sizeCenter;

    const total = Math.min(2.6, contrastVal + panVal + neighborVal + sizeCenterVal);
    return {
      total,
      breakdown: { contrast: contrastVal, pan: panVal, neighbor: neighborVal, sizeCenter: sizeCenterVal, isInverted: false, sizeScore, centerScore },
    };
  }

  // Merge adjacent focus tracks so nearby regions are combined into one cutout
  function mergeNearbyTracks(tracks, mergeDistPx) {
    if (tracks.length < 2) return;
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < tracks.length; i++) {
        const a = tracks[i];
        if (!a || a.isDefaultCenter) continue;
        for (let j = i + 1; j < tracks.length; j++) {
          const b = tracks[j];
          if (!b || b.isDefaultCenter) continue;
          const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
          const touchThreshold = a.radius + b.radius + mergeDistPx * 0.55;
          if (dist <= touchThreshold) {
            // Keep the older/established track (or current primary) so IDs & fatigue never reset on split-merge
            const keepA = a.id === state.primaryTrackId
              ? true
              : (b.id === state.primaryTrackId ? false : a.createdAt <= b.createdAt);
            const primary = keepA ? a : b;
            const secondary = keepA ? b : a;

            const minX = Math.min(a.x, b.x);
            const minY = Math.min(a.y, b.y);
            const maxX = Math.max(a.x + a.w, b.x + b.w);
            const maxY = Math.max(a.y + a.h, b.y + b.h);
            const w = maxX - minX;
            const h = maxY - minY;

            primary.x = minX;
            primary.y = minY;
            primary.w = w;
            primary.h = h;
            primary.cx = minX + w * 0.5;
            primary.cy = minY + h * 0.5;
            primary.radius = Math.max(18, Math.hypot(w, h) * 0.5 + 6);
            primary.attention = Math.max(a.attention, b.attention);
            primary.priority = Math.max(a.priority || 0, b.priority || 0);
            primary.fatigue = Math.max(a.fatigue || 0, b.fatigue || 0);
            primary.predictability = Math.max(a.predictability || 0, b.predictability || 0);
            primary.pixelCount = (a.pixelCount || 0) + (b.pixelCount || 0);
            primary.lastActiveAt = Math.max(a.lastActiveAt, b.lastActiveAt);
            if (a.hull && b.hull) {
              primary.hull = computeConvexHull(a.hull.concat(b.hull));
            } else {
              primary.hull = a.hull || b.hull || null;
            }

            if (secondary.id === state.primaryTrackId) {
              state.primaryTrackId = primary.id;
            }
            tracks.splice(tracks.indexOf(secondary), 1);
            merged = true;
            break;
          }
        }
        if (merged) break;
      }
    }
  }

  // Time-based Focus Region Tracking, Sudden-Onset Salience, Fatigue & Primary Lock Hysteresis
  function updateFocusTracks(detectedRegions, now, dt) {
    const decaySeconds = parseFloat(decayTimeSlider.value) || 2.5;
    const mergeDistPx = parseInt(mergeDistSlider.value, 10) || 24;
    const primaryLockMs = (parseFloat(primaryLockSlider.value) || 0) * 1000;
    const preemptMult = parseFloat(preemptSlider.value) || 1.8;
    const fatigueSeconds = parseFloat(fatigueTimeSlider.value) || 0;

    let tracks = state.focusTracks.filter((tr) => !tr.isDefaultCenter);
    const matchedTrackIndices = new Set();

    // Pre-compute priority & breakdown for each detected region
    const scoredRegions = detectedRegions.map((reg) => {
      const res = computeRegionPriority(reg, tracks);
      return { reg, priority: res.total, breakdown: res.breakdown };
    });
    const maxPriority = scoredRegions.reduce((m, item) => Math.max(m, item.priority), 0.01);

    // Match new detections to existing tracks
    for (const { reg, priority, breakdown } of scoredRegions) {
      let bestIdx = -1;
      let bestDist = Infinity;

      for (let i = 0; i < tracks.length; i++) {
        if (matchedTrackIndices.has(i)) continue;
        const tr = tracks[i];
        const dist = Math.hypot(reg.cx - tr.cx, reg.cy - tr.cy);
        const threshold = Math.max(reg.radius, tr.radius) * 1.45 + 16;
        if (dist <= threshold && dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      const relRatio = priority / maxPriority;
      const baseTarget = scoredRegions.length <= 1 ? 1.0 : Math.min(1.0, 0.58 + 0.42 * relRatio);

      if (bestIdx !== -1) {
        matchedTrackIndices.add(bestIdx);
        const tr = tracks[bestIdx];
        const prevCx = tr.cx;
        const prevCy = tr.cy;

        // Shrink buffer: if new region is inside the old focus region and significantly smaller,
        // damp the contraction smoothly (alpha = 0.12) instead of snapping down abruptly
        const distToOld = Math.hypot(reg.cx - tr.cx, reg.cy - tr.cy);
        const isInsideOld = distToOld + reg.radius <= tr.radius * 1.15;
        const isMuchSmaller = reg.radius < tr.radius * 0.78 || (reg.w * reg.h) < (tr.w * tr.h) * 0.60;
        const useShrinkBuffer = isInsideOld && isMuchSmaller;
        const alpha = useShrinkBuffer ? 0.12 : 0.55;
        const oldRadius = tr.radius || 1;

        tr.cx = tr.cx * (1 - alpha) + reg.cx * alpha;
        tr.cy = tr.cy * (1 - alpha) + reg.cy * alpha;
        tr.radius = tr.radius * (1 - alpha) + reg.radius * alpha;
        tr.x = tr.x * (1 - alpha) + reg.x * alpha;
        tr.y = tr.y * (1 - alpha) + reg.y * alpha;
        tr.w = tr.w * (1 - alpha) + reg.w * alpha;
        tr.h = tr.h * (1 - alpha) + reg.h * alpha;
        tr.priority = priority;
        tr.breakdown = breakdown;
        tr.pixelCount = reg.pixelCount;

        if (useShrinkBuffer && tr.hull && tr.hull.length >= 3) {
          const shrinkRatio = Math.max(0.5, tr.radius / oldRadius);
          tr.hull = tr.hull.map((pt) => ({
            x: reg.cx + (pt.x - reg.cx) * shrinkRatio,
            y: reg.cy + (pt.y - reg.cy) * shrinkRatio,
          }));
        } else {
          tr.hull = reg.hull || tr.hull;
        }

        // Motion Predictability: compare current displacement with EMA velocity vector
        const dx = tr.cx - prevCx;
        const dy = tr.cy - prevCy;
        const speed = Math.hypot(dx, dy);
        const emaSpeed = Math.hypot(tr.vx || 0, tr.vy || 0);

        if (speed > 0.35 && emaSpeed > 0.35) {
          const dirCos = Math.max(0, (dx * tr.vx + dy * tr.vy) / (speed * emaSpeed));
          const speedRatio = Math.min(speed, emaSpeed) / Math.max(speed, emaSpeed);
          // Straight constant-velocity motion stays ~0.95-1.0; curving/orbiting drops to ~0.20-0.45
          const instPred = Math.pow(dirCos, 6) * speedRatio;
          tr.predictability = (tr.predictability || 0) * 0.85 + instPred * 0.15;
        } else if (speed <= 0.35) {
          tr.predictability = (tr.predictability || 0) * 0.9 + 0.08;
        }

        const vEma = 0.08;
        tr.vx = (tr.vx || 0) * (1 - vEma) + dx * vEma;
        tr.vy = (tr.vy || 0) * (1 - vEma) + dy * vEma;

        // If this track was genuinely inactive (>250ms gap) and suddenly pops back, treat as sudden onset!
        const gapMs = now - (tr.lastActiveAt || now);
        if (gapMs > 250) {
          tr.fatigue = 0;
          tr.predictability = 0;
          tr.onsetBoost = 0.85;
          tr.createdAt = now;
          tr.attention = Math.max(tr.attention, 0.96);
        } else {
          // Real-time predictability fatigue (avgFrame is purely for visual overlay, never alters circling)
          if (fatigueSeconds > 0 && !state.bgInverted) {
            const pred = Math.max(0, Math.min(1, tr.predictability || 0));
            const maxFatigue = 0.72 * pred;
            const targetFatigue = Math.min(maxFatigue, (tr.fatigue || 0) + (dt / fatigueSeconds) * (0.25 + 0.95 * pred));
            tr.fatigue = tr.fatigue > maxFatigue ? tr.fatigue * 0.96 + maxFatigue * 0.04 : targetFatigue;
          } else {
            tr.fatigue = 0;
          }

          // Decay sudden-onset boost over ~0.8s
          const ageSec = (now - tr.createdAt) / 1000;
          tr.onsetBoost = Math.max(0, 0.85 * (1 - ageSec / 0.8));

          const fatiguedTarget = baseTarget * (1 - tr.fatigue * 0.52);
          tr.attention = tr.attention * 0.5 + fatiguedTarget * 0.5;
        }
        tr.lastActiveAt = now;
      } else {
        // Check if this new detection is just a fragment of an already-fatigued nearby track
        let inheritedFatigue = 0;
        let inheritedPred = 0;
        for (const existing of tracks) {
          if (Math.hypot(reg.cx - existing.cx, reg.cy - existing.cy) <= existing.radius + reg.radius + 70) {
            inheritedFatigue = Math.max(inheritedFatigue, (existing.fatigue || 0) * 0.85);
            inheritedPred = Math.max(inheritedPred, existing.predictability || 0);
          }
        }
        const isTrueSudden = inheritedFatigue < 0.12;
        const onsetBoost = isTrueSudden ? 0.85 : 0;

        tracks.push({
          id: state.nextTrackId++,
          isDefaultCenter: false,
          isPrimary: false,
          cx: reg.cx,
          cy: reg.cy,
          vx: 0,
          vy: 0,
          predictability: inheritedPred,
          radius: reg.radius,
          x: reg.x,
          y: reg.y,
          w: reg.w,
          h: reg.h,
          attention: isTrueSudden ? 1.0 : Math.max(0.65, 1.0 - inheritedFatigue * 0.52),
          priority,
          breakdown,
          fatigue: inheritedFatigue,
          onsetBoost,
          salience: priority * (1 - inheritedFatigue * 0.65) + onsetBoost,
          pixelCount: reg.pixelCount,
          hull: reg.hull,
          createdAt: now,
          lastActiveAt: now,
        });
      }
    }

    // Apply time-based gradual decay to unmatched tracks
    for (let i = tracks.length - 1; i >= 0; i--) {
      if (!matchedTrackIndices.has(i)) {
        const tr = tracks[i];
        tr.attention -= dt / decaySeconds;
        tr.onsetBoost = Math.max(0, (tr.onsetBoost || 0) - dt * 0.7);
        if (tr.attention <= 0.02) {
          tracks.splice(i, 1);
        }
      }
    }

    // Merge nearby focus tracks so adjacent regions become one combined cutout
    mergeNearbyTracks(tracks, mergeDistPx);

    // If no changes remain in the scene, fall back to default center 5% focus region
    if (tracks.length === 0) {
      state.primaryTrackId = null;
      state.primaryLockedUntil = 0;
      tracks = [createDefaultCenterTrack()];
    } else {
      // Compute effective salience & primary reason for each track
      const wNovelty = state.priorityWeights.novelty || 1.0;
      tracks.forEach((tr) => {
        const fatigueFactor = 1 - (tr.fatigue || 0) * 0.65;
        const onset = (tr.onsetBoost || 0) * wNovelty;
        tr.salience = ((tr.priority || 0.2) * fatigueFactor + onset) * Math.max(0.25, tr.attention);

        if (tr.isDefaultCenter) {
          tr.primaryReason = '無變化預設中心 5%';
        } else if (state.bgInverted) {
          tr.primaryReason = '相對靜止前景';
        } else if (now - (tr.lastActiveAt || now) > 120 && tr.id === state.primaryTrackId && now < state.primaryLockedUntil) {
          tr.primaryReason = '主專注鎖定停留';
        } else {
          const bd = tr.breakdown || {};
          const candidates = [
            { key: '突發新目標', val: onset },
            { key: '高對比顯著', val: bd.contrast || 0 },
            { key: '鏡頭轉向新側', val: bd.pan || 0 },
            { key: '鄰近延續加成', val: bd.neighbor || 0 },
            { key: (bd.sizeScore || 0) >= (bd.centerScore || 0) ? '大面積變動' : '中心位置優先', val: bd.sizeCenter || 0 },
          ];
          candidates.sort((a, b) => b.val - a.val);
          tr.primaryReason = candidates[0].val > 0.02 ? candidates[0].key : '顯著性綜合最高';
        }
      });

      // Find best challenger by salience
      let bestChallenger = tracks[0];
      for (let i = 1; i < tracks.length; i++) {
        if (tracks[i].salience > bestChallenger.salience) {
          bestChallenger = tracks[i];
        }
      }

      // Primary Focus Lock / Hysteresis (主专注缓降锁定)
      const currentPrimary = tracks.find((t) => t.id === state.primaryTrackId);
      if (!currentPrimary || currentPrimary.attention <= 0.12) {
        state.primaryTrackId = bestChallenger.id;
        state.primaryLockedUntil = now + primaryLockMs;
      } else if (now < state.primaryLockedUntil) {
        // Locked: only yield if a challenger exceeds the extreme preemption threshold
        if (
          bestChallenger.id !== currentPrimary.id &&
          bestChallenger.salience > currentPrimary.salience * preemptMult
        ) {
          state.primaryTrackId = bestChallenger.id;
          state.primaryLockedUntil = now + primaryLockMs;
        }
      } else {
        // Lock expired: switch if challenger is noticeably more salient
        if (
          bestChallenger.id !== currentPrimary.id &&
          bestChallenger.salience > currentPrimary.salience * 1.08
        ) {
          state.primaryTrackId = bestChallenger.id;
          state.primaryLockedUntil = now + primaryLockMs;
        }
      }

      // Sort: keep current primary first, then by salience/attention
      tracks.sort((a, b) => {
        if (a.id === state.primaryTrackId) return -1;
        if (b.id === state.primaryTrackId) return 1;
        return (b.salience - a.salience) || (b.attention - a.attention);
      });

      if (tracks.length > 12) tracks.length = 12;
      tracks.forEach((tr) => {
        tr.isPrimary = tr.id === state.primaryTrackId;
      });
    }

    state.focusTracks = tracks;
  }

  // Update per-pixel surface-hugging contour attention map with 2px dilation & temporal decay
  function updateAttentionMap(dt) {
    const decaySeconds = parseFloat(decayTimeSlider.value) || 2.5;
    const decayStep = Math.max(1, Math.round((255 * dt) / decaySeconds));

    // Fast 5x5 (radius 2) dilation on cleanBinaryMask so object surfaces & boundaries are smoothly wrapped
    dilatedMask.fill(0);
    for (let y = 0; y < ANALYZE_H; y++) {
      const yMin = y >= 2 ? y - 2 : 0;
      const yMax = y + 2 < ANALYZE_H ? y + 2 : ANALYZE_H - 1;
      const rowOff = y * ANALYZE_W;
      for (let x = 0; x < ANALYZE_W; x++) {
        if (cleanBinaryMask[rowOff + x] === 0) continue;
        const xMin = x >= 2 ? x - 2 : 0;
        const xMax = x + 2 < ANALYZE_W ? x + 2 : ANALYZE_W - 1;
        for (let ny = yMin; ny <= yMax; ny++) {
          const nOff = ny * ANALYZE_W;
          for (let nx = xMin; nx <= xMax; nx++) {
            dilatedMask[nOff + nx] = 1;
          }
        }
      }
    }

    const alphaData = alphaMaskImageData.data;
    for (let p = 0, i = 0; p < ANALYZE_PIXELS; p++, i += 4) {
      let val;
      if (dilatedMask[p] === 1) {
        val = 255;
      } else {
        val = attentionMap[p] - decayStep;
        if (val < 0) val = 0;
      }
      attentionMap[p] = val;
      alphaData[i] = 255;
      alphaData[i + 1] = 255;
      alphaData[i + 2] = 255;
      alphaData[i + 3] = val;
    }
    alphaMaskCtx.putImageData(alphaMaskImageData, 0, 0);
  }

  // Andrew's Monotone Chain 2D Convex Hull (rubber-band envelope)
  function computeConvexHull(pts) {
    if (!pts || pts.length <= 3) return pts ? pts.slice() : [];
    const sorted = pts.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

    const lower = [];
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }

    const upper = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }

    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  // Extract a rubber-band convex hull from a component's pixels in display coordinates
  function buildComponentHull(queue, tail, minY, maxY, scaleX, scaleY) {
    const height = maxY - minY + 1;
    const rowMin = new Int16Array(height).fill(32767);
    const rowMax = new Int16Array(height).fill(-1);

    for (let k = 0; k < tail; k++) {
      const idx = queue[k];
      const x = idx % ANALYZE_W;
      const y = (idx - x) / ANALYZE_W - minY;
      if (x < rowMin[y]) rowMin[y] = x;
      if (x > rowMax[y]) rowMax[y] = x;
    }

    const pts = [];
    for (let r = 0; r < height; r++) {
      if (rowMax[r] < 0) continue;
      const dy = (minY + r + 0.5) * scaleY;
      pts.push({ x: rowMin[r] * scaleX, y: dy });
      if (rowMax[r] !== rowMin[r]) {
        pts.push({ x: (rowMax[r] + 1) * scaleX, y: dy });
      }
    }

    const hull = computeConvexHull(pts);
    if (hull.length < 3) return hull;

    // Configurable soft outward padding from centroid so the rubber band cleanly wraps the surface
    const hullPad = parseInt(hullPadSlider.value, 10) || 0;
    let cx = 0, cy = 0;
    for (const p of hull) {
      cx += p.x;
      cy += p.y;
    }
    cx /= hull.length;
    cy /= hull.length;

    return hull.map((p) => {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const len = Math.hypot(dx, dy) || 1;
      return {
        x: Math.max(0, Math.min(DISPLAY_W, p.x + (dx / len) * hullPad)),
        y: Math.max(0, Math.min(DISPLAY_H, p.y + (dy / len) * hullPad)),
      };
    });
  }

  // Trace a smooth closed rubber-band polygon path on a 2D context
  function traceSmoothHull(ctx, hull, offsetX = 0, offsetY = 0) {
    const n = hull.length;
    if (n < 3) return false;
    ctx.beginPath();
    const firstMidX = (hull[n - 1].x + hull[0].x) * 0.5 - offsetX;
    const firstMidY = (hull[n - 1].y + hull[0].y) * 0.5 - offsetY;
    ctx.moveTo(firstMidX, firstMidY);
    for (let i = 0; i < n; i++) {
      const curr = hull[i];
      const next = hull[(i + 1) % n];
      const midX = (curr.x + next.x) * 0.5 - offsetX;
      const midY = (curr.y + next.y) * 0.5 - offsetY;
      ctx.quadraticCurveTo(curr.x - offsetX, curr.y - offsetY, midX, midY);
    }
    ctx.closePath();
    return true;
  }

  // Foveated Rendering: High-res inside focus regions, low-res/blurred outside
  function renderFoveatedFrame(ctx, tracks) {
    const mode = bgDegradeMode.value;
    const strength = parseInt(degradeStrengthSlider.value, 10) || 10;

    // 1. Render degraded background onto lowResCanvas
    const divisor = mode === 'blur' ? Math.max(2, strength * 0.85) : strength;
    const lowW = Math.max(20, Math.round(DISPLAY_W / divisor));
    const lowH = Math.max(15, Math.round(DISPLAY_H / divisor));

    if (lowResCanvas.width !== lowW || lowResCanvas.height !== lowH) {
      lowResCanvas.width = lowW;
      lowResCanvas.height = lowH;
    }

    lowResCtx.imageSmoothingEnabled = true;
    lowResCtx.drawImage(hiResCanvas, 0, 0, lowW, lowH);

    // Draw degraded background onto output canvas
    ctx.save();
    if (mode === 'pixelate') {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(lowResCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
    } else if (mode === 'blur') {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(lowResCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
    } else {
      // 'both': pixelated + slight blur
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(lowResCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
      ctx.globalAlpha = 0.45;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(lowResCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
    }
    ctx.restore();

    // 2. Composite high-resolution focus regions with attention-based alpha fade
    const style = circleStyleSelect.value;
    for (const tr of tracks) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, tr.attention * 1.35);
      if (style === 'contour' && !tr.isDefaultCenter && tr.hull && tr.hull.length >= 3) {
        traceSmoothHull(ctx, tr.hull);
      } else {
        ctx.beginPath();
        if (style === 'box') {
          ctx.rect(tr.x - 4, tr.y - 4, tr.w + 8, tr.h + 8);
        } else {
          ctx.arc(tr.cx, tr.cy, tr.radius, 0, Math.PI * 2);
        }
      }
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(hiResCanvas, 0, 0, DISPLAY_W, DISPLAY_H);
      ctx.restore();
    }
  }

  // Draw rubber-band hull or circles / boxes around detected regions (with attention decay opacity)
  function drawAnnotations(ctx, regions) {
    const style = circleStyleSelect.value;
    const showCoords = chkShowCoords.checked;

    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.font = 'bold 12px monospace';

    regions.forEach((reg, idx) => {
      const att = reg.attention !== undefined ? reg.attention : 1.0;
      const alpha = Math.max(0.15, Math.min(1, att));
      const isPrimary = Boolean(reg.isPrimary);

      const color = isPrimary
        ? `rgba(255, 214, 10, ${alpha.toFixed(2)})`
        : `rgba(0, 245, 212, ${alpha.toFixed(2)})`;
      const glow = isPrimary
        ? `rgba(255, 200, 0, ${(0.75 * alpha).toFixed(2)})`
        : `rgba(0, 245, 212, ${(0.35 * alpha).toFixed(2)})`;

      ctx.strokeStyle = color;
      ctx.lineWidth = isPrimary ? 3.5 : 2.2;
      ctx.shadowColor = glow;
      ctx.shadowBlur = isPrimary ? 16 * alpha : 8 * alpha;

      const useHull = style === 'contour' && !reg.isDefaultCenter && reg.hull && reg.hull.length >= 3;

      if (useHull) {
        traceSmoothHull(ctx, reg.hull);
        ctx.stroke();

        if (isPrimary) {
          ctx.save();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = `rgba(255, 245, 170, ${(0.6 * alpha).toFixed(2)})`;
          ctx.stroke();
          ctx.restore();
        }
      } else if (style === 'circle' || style === 'both' || (style === 'contour' && reg.isDefaultCenter)) {
        ctx.beginPath();
        ctx.arc(reg.cx, reg.cy, reg.radius, 0, Math.PI * 2);
        ctx.stroke();

        if (isPrimary) {
          ctx.save();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = `rgba(255, 245, 170, ${(0.65 * alpha).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(reg.cx, reg.cy, reg.radius + 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (style === 'box' || style === 'both') {
        ctx.strokeRect(reg.x - 3, reg.y - 3, reg.w + 6, reg.h + 6);
      }

      if (style === 'both') {
        ctx.beginPath();
        ctx.moveTo(reg.cx - 7, reg.cy);
        ctx.lineTo(reg.cx + 7, reg.cy);
        ctx.moveTo(reg.cx, reg.cy - 7);
        ctx.lineTo(reg.cx, reg.cy + 7);
        ctx.stroke();
      }

      if (showCoords) {
        ctx.shadowBlur = 0;
        const pct = Math.round(att * 100);
        const label = reg.isDefaultCenter
          ? `★ 預設中心 5% (${Math.round(reg.cx)},${Math.round(reg.cy)})`
          : `${isPrimary ? '★ ' : ''}#${reg.id || idx + 1} (${Math.round(reg.cx)},${Math.round(reg.cy)}) ${pct}%`;
        const lx = Math.max(4, Math.min(DISPLAY_W - 165, reg.cx - 56));
        const ly = Math.max(16, (style === 'box' || useHull ? reg.y - 8 : reg.cy - reg.radius - 8));

        const tw = ctx.measureText(label).width;
        ctx.fillStyle = isPrimary
          ? `rgba(38, 28, 6, ${(0.88 * alpha).toFixed(2)})`
          : `rgba(13, 17, 23, ${(0.82 * alpha).toFixed(2)})`;
        ctx.fillRect(lx - 4, ly - 12, tw + 8, 16);

        ctx.fillStyle = color;
        ctx.fillText(label, lx, ly);
      }
    });

    ctx.restore();
  }

  // Extract a high-resolution, hole-free cutout canvas for a focus track (rubber-band hull, circle, or box)
  function createCutoutCanvas(track) {
    const useMask = chkCircularCutout.checked;
    const style = circleStyleSelect.value;
    const useHullMask = useMask && style === 'contour' && !track.isDefaultCenter && track.hull && track.hull.length >= 3;
    const useCircleMask = useMask && !useHullMask;

    const r = Math.ceil(track.radius);
    const sx = useCircleMask ? Math.max(0, Math.floor(track.cx - r)) : Math.max(0, Math.floor(track.x - 6));
    const sy = useCircleMask ? Math.max(0, Math.floor(track.cy - r)) : Math.max(0, Math.floor(track.y - 6));
    const ex = useCircleMask ? Math.min(DISPLAY_W, Math.ceil(track.cx + r)) : Math.min(DISPLAY_W, Math.ceil(track.x + track.w + 6));
    const ey = useCircleMask ? Math.min(DISPLAY_H, Math.ceil(track.cy + r)) : Math.min(DISPLAY_H, Math.ceil(track.y + track.h + 6));
    const cw = Math.max(16, ex - sx);
    const ch = Math.max(16, ey - sy);

    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const cctx = c.getContext('2d');

    if (useHullMask) {
      traceSmoothHull(cctx, track.hull, sx, sy);
      cctx.clip();
    } else if (useCircleMask) {
      cctx.beginPath();
      cctx.arc(track.cx - sx, track.cy - sy, r, 0, Math.PI * 2);
      cctx.clip();
    }
    cctx.drawImage(hiResCanvas, sx, sy, cw, ch, 0, 0, cw, ch);

    return { canvas: c, sx, sy, cw, ch };
  }

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Render live cutout cards
  function renderLiveCutouts() {
    const tracks = state.focusTracks;
    cutoutCountBadge.textContent = `${tracks.length} 個活躍扣圖`;

    if (tracks.length === 0) {
      liveCutoutsGrid.innerHTML = '<div class="cutouts-empty">尚無活躍專注區，畫面出現變化後將自動扣出高解析度區域</div>';
      return;
    }

    liveCutoutsGrid.innerHTML = '';
    tracks.slice(0, 8).forEach((tr) => {
      const { canvas: cutCanvas, cw, ch } = createCutoutCanvas(tr);
      const pct = Math.round(tr.attention * 100);

      const card = document.createElement('div');
      card.className = tr.isPrimary ? 'cutout-card primary-cutout' : 'cutout-card';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'cutout-thumb-wrap';
      thumbWrap.appendChild(cutCanvas);

      const titleText = tr.isDefaultCenter
        ? '★ 預設中心 5%'
        : `${tr.isPrimary ? '★ 主專注 ' : ''}區域 #${tr.id}`;

      const reasonHtml = tr.isPrimary
        ? `<div class="primary-reason-tag">主因：${tr.primaryReason || (tr.isDefaultCenter ? '無變化預設中心 5%' : '綜合顯著最高')}</div>`
        : '';

      const meta = document.createElement('div');
      meta.className = 'cutout-meta';
      meta.innerHTML = `
        <div class="cutout-meta-top">
          <span>${titleText}</span>
          <span>專注度 ${pct}%</span>
        </div>
        <div>中心: (${Math.round(tr.cx)}, ${Math.round(tr.cy)}) · ${cw}×${ch}px</div>
        ${reasonHtml}
        <div class="attention-bar">
          <div class="attention-bar-fill${tr.isPrimary ? ' primary-fill' : ''}" style="width:${pct}%"></div>
        </div>
      `;

      const saveBtn = document.createElement('button');
      saveBtn.className = 'btn btn-sm btn-secondary';
      saveBtn.textContent = '保存此扣圖 (PNG)';
      saveBtn.addEventListener('click', () => {
        downloadDataUrl(cutCanvas.toDataURL('image/png'), `cutout_${tr.id}_${Date.now()}.png`);
      });

      card.appendChild(thumbWrap);
      card.appendChild(meta);
      card.appendChild(saveBtn);
      liveCutoutsGrid.appendChild(card);
    });
  }

  // Capture current cutouts into persistent snapshot gallery
  function captureSnapshots() {
    if (state.focusTracks.length === 0) return;
    const timestamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });

    state.focusTracks.forEach((tr) => {
      const { canvas: cutCanvas, sx, sy, cw, ch } = createCutoutCanvas(tr);
      const dataUrl = cutCanvas.toDataURL('image/png');
      state.snapshots.unshift({
        id: tr.id,
        cx: Math.round(tr.cx),
        cy: Math.round(tr.cy),
        radius: Math.round(tr.radius),
        bbox: { x: sx, y: sy, w: cw, h: ch },
        attention: Number(tr.attention.toFixed(2)),
        timestamp,
        dataUrl,
      });
    });

    if (state.snapshots.length > 24) {
      state.snapshots.length = 24;
    }

    renderSnapshots();
  }

  function renderSnapshots() {
    if (state.snapshots.length === 0) {
      snapshotGroup.classList.add('hidden');
      snapshotCutoutsGrid.innerHTML = '';
      btnExportJson.disabled = !state.running;
      return;
    }

    snapshotGroup.classList.remove('hidden');
    btnExportJson.disabled = false;
    snapshotCutoutsGrid.innerHTML = '';

    state.snapshots.forEach((snap, idx) => {
      const card = document.createElement('div');
      card.className = 'cutout-card';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'cutout-thumb-wrap';
      const img = document.createElement('img');
      img.src = snap.dataUrl;
      img.alt = `快照 #${snap.id}`;
      thumbWrap.appendChild(img);

      const meta = document.createElement('div');
      meta.className = 'cutout-meta';
      meta.innerHTML = `
        <div class="cutout-meta-top">
          <span>快照 #${snap.id}</span>
          <span>${snap.timestamp}</span>
        </div>
        <div>(${snap.cx}, ${snap.cy}) · ${snap.bbox.w}×${snap.bbox.h}px</div>
      `;

      const saveBtn = document.createElement('button');
      saveBtn.className = 'btn btn-sm btn-primary';
      saveBtn.textContent = '下載 PNG';
      saveBtn.addEventListener('click', () => {
        downloadDataUrl(snap.dataUrl, `snapshot_${snap.id}_${idx + 1}.png`);
      });

      card.appendChild(thumbWrap);
      card.appendChild(meta);
      card.appendChild(saveBtn);
      snapshotCutoutsGrid.appendChild(card);
    });
  }

  function exportCutoutsJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      tolerance: parseInt(toleranceSlider.value, 10),
      decaySeconds: parseFloat(decayTimeSlider.value),
      activeFocusRegions: state.focusTracks.map((tr) => ({
        id: tr.id,
        center: { x: Math.round(tr.cx), y: Math.round(tr.cy) },
        radius: Math.round(tr.radius),
        bbox: { x: Math.round(tr.x), y: Math.round(tr.y), w: Math.round(tr.w), h: Math.round(tr.h) },
        attention: Number(tr.attention.toFixed(3)),
      })),
      capturedSnapshots: state.snapshots.map(({ dataUrl, ...rest }) => rest),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    downloadDataUrl(url, `focus_regions_${Date.now()}.json`);
    URL.revokeObjectURL(url);
  }

  // Update View Layout
  function updateViewMode() {
    const mode = viewModeSelect.value;
    canvasGrid.classList.remove('single', 'triple');

    if (mode === 'dual') {
      primaryPanel.classList.remove('hidden');
      overlayPanel.classList.remove('hidden');
      maskPanel.classList.add('hidden');
      primaryTitle.textContent = '即時畫面 + 變化圈選';
    } else if (mode === 'triple') {
      canvasGrid.classList.add('triple');
      primaryPanel.classList.remove('hidden');
      overlayPanel.classList.remove('hidden');
      maskPanel.classList.remove('hidden');
      primaryTitle.textContent = '即時畫面 + 變化圈選';
    } else if (mode === 'overlayOnly') {
      canvasGrid.classList.add('single');
      primaryPanel.classList.remove('hidden');
      overlayPanel.classList.add('hidden');
      maskPanel.classList.add('hidden');
      primaryTitle.textContent = '前幀反向與後幀疊圖 + 變化圈選';
    } else if (mode === 'liveOnly') {
      canvasGrid.classList.add('single');
      primaryPanel.classList.remove('hidden');
      overlayPanel.classList.add('hidden');
      maskPanel.classList.add('hidden');
      primaryTitle.textContent = '即時畫面 + 變化圈選';
    }
  }

  // Event Listeners
  btnStartCamera.addEventListener('click', startCamera);
  btnStop.addEventListener('click', stopSource);
  btnSimMode.addEventListener('click', startSimulation);

  videoFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) startVideoFile(file);
    e.target.value = '';
  });

  cameraSelect.addEventListener('change', () => {
    if (state.mode === 'camera') startCamera();
  });

  btnPause.addEventListener('click', () => {
    if (!state.running) return;
    state.paused = !state.paused;
    btnPause.textContent = state.paused ? '繼續畫面' : '暫停畫面';
    statusDot.classList.toggle('paused', state.paused);
    statusDot.classList.toggle('active', !state.paused);
    if (state.mode === 'video') {
      if (state.paused) sourceVideo.pause();
      else sourceVideo.play();
    }
  });

  btnLockRef.addEventListener('click', () => {
    if (!state.running) return;
    state.refLocked = true;
    refLockBadge.classList.remove('hidden');
  });

  btnUnlockRef.addEventListener('click', () => {
    state.refLocked = false;
    refLockBadge.classList.add('hidden');
  });

  toleranceSlider.addEventListener('input', () => {
    toleranceValue.textContent = toleranceSlider.value;
  });

  minAreaSlider.addEventListener('input', () => {
    minAreaValue.textContent = `${minAreaSlider.value} px`;
  });

  mergeDistSlider.addEventListener('input', () => {
    mergeDistValue.textContent = `${mergeDistSlider.value} px`;
  });

  frameGapSlider.addEventListener('input', () => {
    const gap = parseInt(frameGapSlider.value, 10) || 1;
    frameGapValue.textContent = `${gap} 幀 (t-${gap})`;
  });

  hullPadSlider.addEventListener('input', () => {
    hullPadValue.textContent = `${hullPadSlider.value} px`;
  });

  function syncDensityLabels() {
    const k = parseInt(densityKernelSlider.value, 10) || 5;
    const pct = parseInt(densityThreshSlider.value, 10) || 56;
    const minPx = Math.max(1, Math.round(k * k * (pct / 100)));
    const prefix = chkAutoKernel.checked ? '動態 ' : '';
    densityKernelValue.textContent = `${prefix}${k} × ${k} (${k * k} px)`;
    densityThreshValue.textContent = `${pct}% (${minPx}/${k * k})`;
  }

  densityKernelSlider.addEventListener('input', () => {
    chkAutoKernel.checked = false;
    syncDensityLabels();
  });
  chkAutoKernel.addEventListener('change', syncDensityLabels);
  densityThreshSlider.addEventListener('input', syncDensityLabels);
  syncDensityLabels();

  densityCovSlider.addEventListener('input', () => {
    densityCovValue.textContent = `${densityCovSlider.value}%`;
  });

  simNoiseSlider.addEventListener('input', () => {
    simNoiseValue.textContent = simNoiseSlider.value;
  });

  simSpeedSlider.addEventListener('input', () => {
    simSpeedValue.textContent = `${parseFloat(simSpeedSlider.value).toFixed(1)}x`;
  });

  degradeStrengthSlider.addEventListener('input', () => {
    degradeStrengthValue.textContent = degradeStrengthSlider.value;
  });

  decayTimeSlider.addEventListener('input', () => {
    decayTimeValue.textContent = `${parseFloat(decayTimeSlider.value).toFixed(1)} s`;
  });

  primaryLockSlider.addEventListener('input', () => {
    primaryLockValue.textContent = `${parseFloat(primaryLockSlider.value).toFixed(1)} s`;
  });

  preemptSlider.addEventListener('input', () => {
    preemptValue.textContent = `${parseFloat(preemptSlider.value).toFixed(1)}x`;
  });

  fatigueTimeSlider.addEventListener('input', () => {
    const val = parseFloat(fatigueTimeSlider.value);
    fatigueTimeValue.textContent = val === 0 ? '關閉' : `${val.toFixed(1)} s`;
  });

  contrastWeightSlider.addEventListener('input', () => {
    contrastWeightValue.textContent = `${parseFloat(contrastWeightSlider.value).toFixed(1)}x`;
  });

  bgInvertRatioSlider.addEventListener('input', () => {
    bgInvertRatioValue.textContent = `${bgInvertRatioSlider.value}%`;
  });

  stationaryCapSlider.addEventListener('input', () => {
    stationaryCapValue.textContent = stationaryCapSlider.value;
  });

  neighborRangeSlider.addEventListener('input', () => {
    neighborRangeValue.textContent = `${neighborRangeSlider.value} px`;
  });

  // Priority List reordering (top = highest weight)
  const RANK_WEIGHTS = [1.50, 1.20, 0.95, 0.70, 0.45];
  function syncPriorityWeights() {
    const items = Array.from(priorityList.querySelectorAll('.priority-item'));
    items.forEach((item, idx) => {
      const factor = item.dataset.factor;
      const weight = RANK_WEIGHTS[idx] || 0.45;
      state.priorityWeights[factor] = weight;
      const rankEl = item.querySelector('.priority-rank');
      const weightEl = item.querySelector('.priority-weight');
      if (rankEl) rankEl.textContent = String(idx + 1);
      if (weightEl) weightEl.textContent = `${weight.toFixed(2)}x`;
    });
  }

  priorityList.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-move');
    if (!btn) return;
    const item = btn.closest('.priority-item');
    if (!item) return;
    if (btn.dataset.dir === 'up' && item.previousElementSibling) {
      priorityList.insertBefore(item, item.previousElementSibling);
      syncPriorityWeights();
    } else if (btn.dataset.dir === 'down' && item.nextElementSibling) {
      priorityList.insertBefore(item.nextElementSibling, item);
      syncPriorityWeights();
    }
  });
  syncPriorityWeights();

  btnCaptureCutouts.addEventListener('click', captureSnapshots);
  btnExportJson.addEventListener('click', exportCutoutsJson);
  btnClearSnapshots.addEventListener('click', () => {
    state.snapshots = [];
    renderSnapshots();
  });

  viewModeSelect.addEventListener('change', updateViewMode);

  // Initial setup
  updateViewMode();
  populateCameras();
})();
