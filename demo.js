// Interactive 3D demo for the Rubik's Cube solver. Shares solver.js with
// the make.fun entry (main.ts) — the same two-phase search, in the browser.
import {
  solvedCube, applyMove, applyMoves, toFacelets, fromFacelets,
  solve, parseMoves, moveName, moveFace,
} from './solver.js';

// ---------------------------------------------------------------------------
// 3D helpers. A cubie has a position (x,y,z in {-1,0,1}) and a 3x3 rotation
// matrix. A face turn is a -90-degree rotation about the face's outward
// normal for a clockwise move (as seen from outside that face).
// ---------------------------------------------------------------------------

const PITCH = 56; // pixels between neighbouring cubie centres
const FACE_NORMAL = [
  [0, 1, 0],   // U
  [1, 0, 0],   // R
  [0, 0, 1],   // F
  [0, -1, 0],  // D
  [-1, 0, 0],  // L
  [0, 0, -1],  // B
];
const FACE_CLASS = ['u', 'r', 'f', 'd', 'l', 'b'];
const FACE_LETTER = ['U', 'R', 'F', 'D', 'L', 'B'];

/** Rotation matrix for angle (radians) about a unit axis. */
function rotMatrix(axis, angle) {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

function matMul(A, B) {
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    }
  }
  return out;
}

function matVec(A, v) {
  return [
    A[0][0] * v[0] + A[0][1] * v[1] + A[0][2] * v[2],
    A[1][0] * v[0] + A[1][1] * v[1] + A[1][2] * v[2],
    A[2][0] * v[0] + A[2][1] * v[1] + A[2][2] * v[2],
  ];
}

/** Round a rotation matrix to exact -1/0/1 entries (undoes float drift). */
function snapMatrix(A) {
  return A.map((row) => row.map((v) => Math.round(v)));
}

/** CSS matrix3d for rotation R and translation t, both in solver coords
 *  (y up). CSS uses y down, so the rotation is conjugated by diag(1,-1,1)
 *  and the y translation is negated. */
function cssMatrix(R, t) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      C[i][j] = R[i][j] * (i === 1 ? -1 : 1) * (j === 1 ? -1 : 1);
    }
  }
  const m = [
    C[0][0], C[1][0], C[2][0], 0,
    C[0][1], C[1][1], C[2][1], 0,
    C[0][2], C[1][2], C[2][2], 0,
    t[0], -t[1], t[2], 1,
  ];
  return 'matrix3d(' + m.map((v) => v.toFixed(4)).join(',') + ')';
}

// ---------------------------------------------------------------------------
// The cube. 26 visual cubies; each keeps its home stickers (colours never
// change on a cubie — only its position and orientation do).
// ---------------------------------------------------------------------------

const cubeEl = document.getElementById('cube3d');
const cubies = []; // { el, pos:[x,y,z], rot:3x3, home:[x,y,z] }

function buildCube() {
  cubeEl.innerHTML = '';
  cubies.length = 0;
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && y === 0 && z === 0) continue;
        const el = document.createElement('div');
        el.className = 'cubie';
        for (let f = 0; f < 6; f++) {
          const n = FACE_NORMAL[f];
          const dot = n[0] * x + n[1] * y + n[2] * z;
          if (dot !== 1) continue; // only outward faces get a sticker
          const face = document.createElement('div');
          face.className = 'face ' + FACE_CLASS[f];
          el.appendChild(face);
        }
        cubeEl.appendChild(el);
        cubies.push({ el, pos: [x, y, z], rot: IDENTITY.map((r) => r.slice()), home: [x, y, z] });
      }
    }
  }
  renderCubies();
}

function renderCubies() {
  for (const c of cubies) {
    const t = [c.pos[0] * PITCH, c.pos[1] * PITCH, c.pos[2] * PITCH];
    c.el.style.transform = cssMatrix(c.rot, t);
  }
}

// View orbit (drag the scene).
let viewRX = -20;
let viewRY = 32;
function applyView() {
  cubeEl.style.transform = `rotateX(${viewRX}deg) rotateY(${viewRY}deg)`;
}
applyView();

// ---------------------------------------------------------------------------
// Moves. The logical state is the solver's cubie model; the visual cubies
// mirror it. A move rotates one layer by -90 deg about the face's outward
// normal (clockwise as seen from outside that face), +90 for prime, 180
// for a half turn. The angle is interpolated for the animation, then the
// visual state is snapped to exact integers.
// ---------------------------------------------------------------------------

let logical = solvedCube();
let animating = false;
let solution = []; // move numbers from solve()
let stepIndex = 0; // how many solution moves have been applied
let playing = false;
let playTimer = null;

const statusEl = document.getElementById('status');
const movesEl = document.getElementById('moves');
const btnPrev = document.getElementById('btnPrev');
const btnNext = document.getElementById('btnNext');
const btnPlay = document.getElementById('btnPlay');
const btnSolve = document.getElementById('btnSolve');
const btnScramble = document.getElementById('btnScramble');

function setStatus(html) {
  statusEl.innerHTML = html;
}

function faceOfMove(m) {
  return moveFace(m);
}

/** Animate one move; resolves when the animation finishes. */
function animateMove(m) {
  return new Promise((resolve) => {
    const face = faceOfMove(m);
    const axis = FACE_NORMAL[face];
    const axisIndex = [1, 0, 2, 1, 0, 2][face]; // U/D->y, R/L->x, F/B->z
    const layerValue = face === 0 || face === 1 || face === 2 ? 1 : -1;
    const power = m % 3;
    const targetAngle = power === 0 ? -Math.PI / 2 : power === 1 ? Math.PI : Math.PI / 2;
    const layer = cubies.filter((c) => Math.round(c.pos[axisIndex]) === layerValue);
    const startPos = layer.map((c) => c.pos.slice());
    const startRot = layer.map((c) => c.rot.map((r) => r.slice()));
    const duration = power === 1 ? 320 : 240;
    const t0 = performance.now();
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / duration);
      const eased = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const angle = targetAngle * eased;
      const R = rotMatrix(axis, angle);
      layer.forEach((c, i) => {
        c.pos = matVec(R, startPos[i]);
        c.rot = matMul(R, startRot[i]);
      });
      renderCubies();
      if (k < 1) {
        requestAnimationFrame(tick);
      } else {
        // Snap to exact integers and commit the logical move.
        layer.forEach((c) => {
          c.pos = c.pos.map((v) => Math.round(v));
          c.rot = snapMatrix(c.rot);
        });
        renderCubies();
        applyMove(logical, m);
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });
}

/** Apply a move instantly (no animation): used to rebuild the visual state. */
function applyMoveInstant(m) {
  const face = faceOfMove(m);
  const axis = FACE_NORMAL[face];
  const axisIndex = [1, 0, 2, 1, 0, 2][face];
  const layerValue = face === 0 || face === 1 || face === 2 ? 1 : -1;
  const power = m % 3;
  const angle = power === 0 ? -Math.PI / 2 : power === 1 ? Math.PI : Math.PI / 2;
  const R = rotMatrix(axis, angle);
  for (const c of cubies) {
    if (Math.round(c.pos[axisIndex]) !== layerValue) continue;
    c.pos = matVec(R, c.pos).map((v) => Math.round(v));
    c.rot = snapMatrix(matMul(R, c.rot));
  }
  applyMove(logical, m);
  renderCubies();
}

/** Rebuild the visual cubies from the logical state (used after loading a
 *  facelet string, where the visual state cannot be reached by moves). */
function rebuildVisualFromLogical() {
  // Reset visual cubies to home, then replay the difference is not
  // possible in general — instead derive each cubie's position and
  // orientation from the facelet string: for every cubie, find where its
  // home stickers are now. We do this by matching stickers: a cubie's home
  // position is (x,y,z); its stickers are the faces with dot==1. In the
  // current cube, find the cubie whose stickers sit at a given position by
  // reading the facelet colours. Simpler robust route: reset to solved and
  // apply the scramble that produced this state — but an arbitrary facelet
  // string has no known scramble. So derive directly:
  const facelets = toFacelets(logical);
  // For each visual cubie, its home stickers are known; find the position
  // whose three facelet colours match this cubie's home colours, and the
  // orientation from which colour is on the U/D face.
  const CORNER_HOME = [
    { pos: [1, 1, 1], colors: ['U', 'R', 'F'] },
    { pos: [-1, 1, 1], colors: ['U', 'F', 'L'] },
    { pos: [-1, 1, -1], colors: ['U', 'L', 'B'] },
    { pos: [1, 1, -1], colors: ['U', 'B', 'R'] },
    { pos: [1, -1, 1], colors: ['D', 'F', 'R'] },
    { pos: [-1, -1, 1], colors: ['D', 'L', 'F'] },
    { pos: [-1, -1, -1], colors: ['D', 'B', 'L'] },
    { pos: [1, -1, -1], colors: ['D', 'R', 'B'] },
  ];
  const EDGE_HOME = [
    { pos: [1, 1, 0], colors: ['U', 'R'] },
    { pos: [0, 1, 1], colors: ['U', 'F'] },
    { pos: [-1, 1, 0], colors: ['U', 'L'] },
    { pos: [0, 1, -1], colors: ['U', 'B'] },
    { pos: [1, -1, 0], colors: ['D', 'R'] },
    { pos: [0, -1, 1], colors: ['D', 'F'] },
    { pos: [-1, -1, 0], colors: ['D', 'L'] },
    { pos: [0, -1, -1], colors: ['D', 'B'] },
    { pos: [1, 0, 1], colors: ['F', 'R'] },
    { pos: [-1, 0, 1], colors: ['F', 'L'] },
    { pos: [-1, 0, -1], colors: ['B', 'L'] },
    { pos: [1, 0, -1], colors: ['B', 'R'] },
  ];
  // Facelet index of a position's sticker on a given face (row-major).
  const faceletAt = (pos, face) => {
    const [x, y, z] = pos;
    let row;
    let col;
    if (face === 0) { row = z + 1; col = x + 1; }
    else if (face === 3) { row = 1 - z; col = x + 1; }
    else if (face === 2) { row = 1 - y; col = x + 1; }
    else if (face === 5) { row = 1 - y; col = 1 - x; }
    else if (face === 1) { row = 1 - y; col = 1 - z; }
    else { row = 1 - y; col = z + 1; }
    return 9 * face + row * 3 + col;
  };
  const colorAt = (pos, face) => facelets[faceletAt(pos, face)];
  // For each home cubie, scan all 26 positions for the one whose sticker
  // colours match the cubie's home colours (as a set), then work out the
  // rotation that carries the home orientation to the found orientation.
  const allPositions = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && y === 0 && z === 0) continue;
        allPositions.push([x, y, z]);
      }
    }
  }
  const stickersOf = (pos) => {
    const out = [];
    for (let f = 0; f < 6; f++) {
      const n = FACE_NORMAL[f];
      if (n[0] * pos[0] + n[1] * pos[1] + n[2] * pos[2] === 1) out.push({ face: f, color: colorAt(pos, f) });
    }
    return out;
  };
  const matchCubie = (home) => {
    const want = home.colors.slice().sort().join('');
    for (const pos of allPositions) {
      const st = stickersOf(pos);
      if (st.length !== home.colors.length) continue;
      const got = st.map((s) => s.color).sort().join('');
      if (got !== want) continue;
      // Found the cubie's position. Its rotation maps each home sticker
      // direction to the direction that colour now faces. Build the matrix
      // column by column (columns are the images of the x, y, z axes).
      const homeDirs = home.colors.map((c) => FACE_NORMAL[FACE_LETTER.indexOf(c)]);
      const rot = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      const basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      const known = [false, false, false];
      for (let a = 0; a < 3; a++) {
        const d = basis[a];
        for (let s = 0; s < home.colors.length; s++) {
          const hd = homeDirs[s];
          const dot = hd[0] * d[0] + hd[1] * d[1] + hd[2] * d[2];
          if (dot === 0) continue;
          const cur = st.find((x) => x.color === home.colors[s]);
          if (!cur) break;
          const now = FACE_NORMAL[cur.face].map((v) => v * dot);
          rot[0][a] = now[0];
          rot[1][a] = now[1];
          rot[2][a] = now[2];
          known[a] = true;
          break;
        }
      }
      // The axis with no sticker (edges have two) is the cross product of
      // the other two columns, in the order that keeps the frame
      // right-handed: e_x = e_y x e_z, e_y = e_z x e_x, e_z = e_x x e_y.
      for (let a = 0; a < 3; a++) {
        if (known[a]) continue;
        const b1 = (a + 1) % 3;
        const b2 = (a + 2) % 3;
        const c1 = [rot[0][b1], rot[1][b1], rot[2][b1]];
        const c2 = [rot[0][b2], rot[1][b2], rot[2][b2]];
        rot[0][a] = c1[1] * c2[2] - c1[2] * c2[1];
        rot[1][a] = c1[2] * c2[0] - c1[0] * c2[2];
        rot[2][a] = c1[0] * c2[1] - c1[1] * c2[0];
      }
      return { pos, rot: snapMatrix(rot) };
    }
    return null;
  };
  const homes = CORNER_HOME.concat(EDGE_HOME);
  const homeByPos = new Map();
  for (const h of homes) homeByPos.set(h.pos.join(','), h);
  for (const c of cubies) {
    // Face centres never leave home (they only spin in place, and a plain
    // square sticker looks the same spun), so reset them and skip matching.
    const isCenter = Math.abs(c.home[0]) + Math.abs(c.home[1]) + Math.abs(c.home[2]) === 1;
    if (isCenter) {
      c.pos = c.home.slice();
      c.rot = IDENTITY.map((r) => r.slice());
      continue;
    }
    const found = matchCubie(homeByPos.get(c.home.join(',')));
    if (found) {
      c.pos = found.pos;
      c.rot = found.rot;
    }
  }
  renderCubies();
}

// ---------------------------------------------------------------------------
// Controls.
// ---------------------------------------------------------------------------

function renderMoves() {
  movesEl.innerHTML = '';
  if (solution.length === 0) {
    movesEl.innerHTML = '<span style="color:#6b7885">Solution moves will appear here.</span>';
    return;
  }
  solution.forEach((m, i) => {
    const span = document.createElement('span');
    span.className = 'mv' + (i < stepIndex ? ' done' : '') + (i === stepIndex ? ' now' : '');
    span.textContent = moveName(m);
    span.title = 'Jump to move ' + (i + 1);
    span.addEventListener('click', () => jumpToStep(i));
    movesEl.appendChild(span);
    movesEl.appendChild(document.createTextNode(' '));
  });
}

function updateButtons() {
  const hasSolution = solution.length > 0;
  btnPrev.disabled = animating || !hasSolution || stepIndex === 0;
  btnNext.disabled = animating || !hasSolution || stepIndex >= solution.length;
  btnPlay.disabled = animating || !hasSolution || stepIndex >= solution.length;
  btnSolve.disabled = animating;
  btnScramble.disabled = animating;
}

function stopPlaying() {
  playing = false;
  if (playTimer !== null) {
    clearTimeout(playTimer);
    playTimer = null;
  }
  btnPlay.innerHTML = '&#9654; Play';
}

async function doStepForward() {
  if (animating || stepIndex >= solution.length) return;
  animating = true;
  updateButtons();
  await animateMove(solution[stepIndex]);
  stepIndex++;
  animating = false;
  renderMoves();
  updateButtons();
  if (stepIndex >= solution.length) {
    stopPlaying();
    setStatus('<b>Solved!</b> ' + solution.length + ' moves.');
  } else {
    setStatus('Move ' + stepIndex + ' of ' + solution.length + '.');
  }
}

async function doStepBack() {
  if (animating || stepIndex === 0) return;
  animating = true;
  updateButtons();
  const m = solution[stepIndex - 1];
  const inv = (m % 3 === 1) ? m : (m / 3 | 0) * 3 + (2 - (m % 3));
  await animateMove(inv);
  stepIndex--;
  animating = false;
  renderMoves();
  updateButtons();
  setStatus('Move ' + stepIndex + ' of ' + solution.length + '.');
}

async function jumpToStep(target) {
  if (animating) return;
  stopPlaying();
  while (stepIndex < target) {
    await doStepForward();
    if (animating) return;
  }
  while (stepIndex > target) {
    await doStepBack();
    if (animating) return;
  }
}

function playSolution() {
  if (playing) {
    stopPlaying();
    return;
  }
  playing = true;
  btnPlay.innerHTML = '&#10074;&#10074; Pause';
  const tick = async () => {
    if (!playing) return;
    if (stepIndex >= solution.length) {
      stopPlaying();
      return;
    }
    await doStepForward();
    if (!playing) return;
    playTimer = setTimeout(tick, 120);
  };
  tick();
}

function randomScrambleMoves(n) {
  const out = [];
  let prevFace = -1;
  while (out.length < n) {
    const m = Math.floor(Math.random() * 18);
    if (moveFace(m) === prevFace) continue;
    out.push(m);
    prevFace = moveFace(m);
  }
  return out;
}

async function scramble() {
  if (animating) return;
  stopPlaying();
  solution = [];
  stepIndex = 0;
  renderMoves();
  const moves = randomScrambleMoves(20);
  animating = true;
  updateButtons();
  setStatus('Scrambling…');
  for (const m of moves) {
    await animateMove(m);
  }
  animating = false;
  updateButtons();
  setStatus('Scrambled. Press <b>Solve</b>.');
}

async function solveCube() {
  if (animating) return;
  stopPlaying();
  setStatus('Solving… (two-phase search, a few seconds at most)');
  btnSolve.disabled = true;
  // Let the status paint before the search blocks the thread.
  await new Promise((r) => setTimeout(r, 30));
  const facelets = toFacelets(logical);
  const text = solve(facelets);
  const moves = parseMoves(text) || [];
  solution = moves;
  stepIndex = 0;
  renderMoves();
  updateButtons();
  if (moves.length === 0) {
    setStatus('Already solved — nothing to do.');
  } else {
    setStatus('Solution: <b>' + moves.length + ' moves</b>. Step through it or press Play.');
  }
}

function resetCube() {
  if (animating) return;
  stopPlaying();
  logical = solvedCube();
  buildCube();
  solution = [];
  stepIndex = 0;
  renderMoves();
  updateButtons();
  setStatus('Solved. Press <b>Scramble</b> to mix it up.');
}

function loadFacelets() {
  if (animating) return;
  const input = document.getElementById('facelets');
  const text = input.value.trim().toUpperCase();
  if (text === '') {
    setStatus('Paste a 54-letter facelet string first.');
    return;
  }
  const cube = fromFacelets(text);
  if (!cube) {
    setStatus('That string does not name a legal cube. Check the 54 letters (U R F D L B).');
    return;
  }
  stopPlaying();
  logical = cube;
  rebuildVisualFromLogical();
  solution = [];
  stepIndex = 0;
  renderMoves();
  updateButtons();
  setStatus('Cube loaded. Press <b>Solve</b>.');
}

// Drag to orbit the view.
const scene = document.getElementById('scene');
let dragging = false;
let lastX = 0;
let lastY = 0;
scene.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  scene.setPointerCapture(e.pointerId);
});
scene.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  viewRY += (e.clientX - lastX) * 0.5;
  viewRX = Math.max(-80, Math.min(80, viewRX - (e.clientY - lastY) * 0.5));
  lastX = e.clientX;
  lastY = e.clientY;
  applyView();
});
scene.addEventListener('pointerup', () => { dragging = false; });
scene.addEventListener('pointercancel', () => { dragging = false; });

document.getElementById('btnScramble').addEventListener('click', scramble);
document.getElementById('btnSolve').addEventListener('click', solveCube);
document.getElementById('btnReset').addEventListener('click', resetCube);
document.getElementById('btnPrev').addEventListener('click', doStepBack);
document.getElementById('btnNext').addEventListener('click', doStepForward);
document.getElementById('btnPlay').addEventListener('click', playSolution);
document.getElementById('btnLoad').addEventListener('click', loadFacelets);
document.getElementById('facelets').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loadFacelets();
});

// Init.
buildCube();
renderMoves();
updateButtons();
