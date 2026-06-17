import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import "./styles.css";

const BOARD_SIZE = 7;
const HALF = BOARD_SIZE / 2 - 0.5;
const WALL_HEIGHT = 0.72;
const BALL_RADIUS = 0.23;

const GAMES = [
  {
    id: "maze",
    label: "Signal Maze",
    tag: "3D route",
    how: "Collect every blue node, then route the ball to the green exit. Drag, use keys, or enable Tilt on mobile.",
  },
  {
    id: "balance",
    label: "Balance",
    tag: "Logic grid",
    how: "Fill blanks with A or B. Every row and column needs an equal count, and no three matching letters can touch in a line.",
  },
  {
    id: "pattern",
    label: "Pattern",
    tag: "Number sense",
    how: "Read the sequence, infer the rule, then choose the missing next number.",
  },
  {
    id: "memory",
    label: "Memory Grid",
    tag: "Recall",
    how: "Watch the highlighted cells, then tap them back in the same order.",
  },
  {
    id: "sum",
    label: "Target Sum",
    tag: "Arithmetic",
    how: "Select numbers that add exactly to the target. Clear your picks when the path is not adding up.",
  },
  {
    id: "lights",
    label: "Logic Lights",
    tag: "Toggle puzzle",
    how: "Turn every light off. Each tap toggles that cell and its direct neighbors.",
  },
  {
    id: "cipher",
    label: "Cipher Shift",
    tag: "Word logic",
    how: "Decode the shifted word. Use the shift hint and choose the correct original word.",
  },
  {
    id: "order",
    label: "Order Line",
    tag: "Sorting",
    how: "Swap adjacent tiles until the numbers are in ascending order.",
  },
  {
    id: "path",
    label: "Path Link",
    tag: "Spatial logic",
    how: "Tap neighboring cells to draw a path from S to E. The path must use the numbered checkpoints in order.",
  },
  {
    id: "odd",
    label: "Odd One",
    tag: "Pattern scan",
    how: "Find the tile that breaks the shared visual rule before moving to the next level.",
  },
];

const gameAudio = {
  context: null,
  master: null,
  musicGain: null,
  musicTimer: null,
  muted: true,
  ensure() {
    if (!this.context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === "suspended") this.context.resume();
    return this.context;
  },
  setMuted(muted) {
    this.muted = muted;
    if (muted) {
      this.stopMusic();
      return;
    }
    this.startMusic();
  },
  tone(frequency, duration = 0.12, type = "sine", volume = 0.12) {
    if (this.muted) return;
    const context = this.ensure();
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, context.currentTime);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(volume, context.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start();
    oscillator.stop(context.currentTime + duration + 0.02);
  },
  tap() {
    this.tone(520, 0.06, "triangle", 0.06);
  },
  success() {
    this.tone(660, 0.08, "sine", 0.08);
    window.setTimeout(() => this.tone(990, 0.13, "sine", 0.1), 80);
  },
  error() {
    this.tone(180, 0.12, "sawtooth", 0.06);
  },
  startMusic() {
    const context = this.ensure();
    if (!context || this.musicTimer) return;
    this.musicGain = context.createGain();
    this.musicGain.gain.value = 0.055;
    this.musicGain.connect(this.master);
    const notes = [196, 246.94, 293.66, 329.63, 246.94, 220];
    let step = 0;
    const playNote = () => {
      if (this.muted || !this.musicGain) return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = notes[step % notes.length];
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.42, context.currentTime + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 1.2);
      oscillator.connect(gain);
      gain.connect(this.musicGain);
      oscillator.start();
      oscillator.stop(context.currentTime + 1.25);
      step += 1;
    };
    playNote();
    this.musicTimer = window.setInterval(playNote, 900);
  },
  stopMusic() {
    if (this.musicTimer) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (this.musicGain) this.musicGain.disconnect();
    this.musicGain = null;
  },
};

function gridToWorld(cell) {
  return new THREE.Vector3(cell[0] - HALF, BALL_RADIUS, cell[1] - HALF);
}

function cellKey(cell) {
  return `${cell[0]},${cell[1]}`;
}

function createRng(seed) {
  let value = seed || 1;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function shuffle(items, rng) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function neighborsOf([x, y], size = BOARD_SIZE) {
  return [
    [x + 1, y],
    [x - 1, y],
    [x, y + 1],
    [x, y - 1],
  ].filter(([nextX, nextY]) => nextX >= 0 && nextX < size && nextY >= 0 && nextY < size);
}

function distanceMap(start, open) {
  const distances = new Map([[cellKey(start), 0]]);
  const queue = [start];

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    const distance = distances.get(cellKey(current));
    neighborsOf(current).forEach((next) => {
      const key = cellKey(next);
      if (!open.has(key) || distances.has(key)) return;
      distances.set(key, distance + 1);
      queue.push(next);
    });
  }

  return distances;
}

function generateMazeLevel(levelNumber) {
  const rng = createRng(4400 + levelNumber * 97);
  const corners = [
    [0, BOARD_SIZE - 1],
    [BOARD_SIZE - 1, 0],
    [0, 0],
    [BOARD_SIZE - 1, BOARD_SIZE - 1],
  ];
  const start = corners[(levelNumber - 1) % corners.length];
  const exit = [BOARD_SIZE - 1 - start[0], BOARD_SIZE - 1 - start[1]];
  const open = new Set([cellKey(start)]);
  let current = [...start];

  while (cellKey(current) !== cellKey(exit)) {
    const options = [];
    if (current[0] !== exit[0]) options.push([current[0] + Math.sign(exit[0] - current[0]), current[1]]);
    if (current[1] !== exit[1]) options.push([current[0], current[1] + Math.sign(exit[1] - current[1])]);
    current = options[Math.floor(rng() * options.length)];
    open.add(cellKey(current));
  }

  const allCells = Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, index) => [
    index % BOARD_SIZE,
    Math.floor(index / BOARD_SIZE),
  ]);
  const openTarget = Math.max(18, 33 - Math.floor(levelNumber / 2));
  while (open.size < openTarget) {
    const frontier = allCells.filter((cell) => !open.has(cellKey(cell)) && neighborsOf(cell).some((next) => open.has(cellKey(next))));
    const next = frontier[Math.floor(rng() * frontier.length)];
    if (!next) break;
    open.add(cellKey(next));
  }
  open.add(cellKey(exit));

  const distances = distanceMap(start, open);
  const gemCount = Math.min(3 + Math.floor(levelNumber / 4), 5);
  const gems = [...distances.entries()]
    .filter(([key]) => key !== cellKey(start) && key !== cellKey(exit))
    .sort((a, b) => b[1] - a[1] || rng() - 0.5)
    .slice(0, gemCount)
    .map(([key]) => key.split(",").map(Number));

  const walls = allCells.filter((cell) => !open.has(cellKey(cell)));
  const names = ["Cipher", "Vector", "Signal", "Relay", "Orbit", "Index", "Pulse"];
  return {
    name: `${names[(levelNumber - 1) % names.length]} ${levelNumber}`,
    start,
    exit,
    gems,
    walls,
  };
}

function isBalancedSolution(grid, size) {
  const half = size / 2;
  for (let row = 0; row < size; row += 1) {
    let rowOnes = 0;
    let colOnes = 0;
    for (let col = 0; col < size; col += 1) {
      rowOnes += grid[row][col];
      colOnes += grid[col][row];
      if (col >= 2 && grid[row][col] === grid[row][col - 1] && grid[row][col] === grid[row][col - 2]) return false;
      if (col >= 2 && grid[col][row] === grid[col - 1][row] && grid[col][row] === grid[col - 2][row]) return false;
    }
    if (rowOnes !== half || colOnes !== half) return false;
  }
  return true;
}

function generateBalancePuzzle(levelNumber) {
  const size = levelNumber < 4 ? 4 : 6;
  const rng = createRng(22000 + levelNumber * 173);
  const rows = [];
  const rowOptions = [];
  const half = size / 2;

  function buildRows(prefix = []) {
    if (prefix.length === size) {
      if (prefix.reduce((sum, value) => sum + value, 0) === half) rowOptions.push(prefix);
      return;
    }
    [0, 1].forEach((value) => {
      if (prefix.length >= 2 && prefix[prefix.length - 1] === value && prefix[prefix.length - 2] === value) return;
      buildRows([...prefix, value]);
    });
  }

  buildRows();

  function place(rowIndex) {
    if (rowIndex === size) return isBalancedSolution(rows, size);
    const options = shuffle(rowOptions, rng);
    for (const row of options) {
      rows[rowIndex] = row;
      let valid = true;
      for (let col = 0; col < size; col += 1) {
        const ones = rows.slice(0, rowIndex + 1).reduce((sum, current) => sum + current[col], 0);
        if (ones > half) valid = false;
        if (rowIndex >= 2 && rows[rowIndex][col] === rows[rowIndex - 1][col] && rows[rowIndex][col] === rows[rowIndex - 2][col]) valid = false;
      }
      if (valid && place(rowIndex + 1)) return true;
    }
    rows.pop();
    return false;
  }

  place(0);
  const givens = new Map();
  const givenCount = Math.max(size + 1, size * size - (levelNumber < 4 ? 8 + levelNumber : 18 + levelNumber));
  shuffle(
    Array.from({ length: size * size }, (_, index) => [Math.floor(index / size), index % size]),
    rng
  )
    .slice(0, givenCount)
    .forEach(([row, col]) => givens.set(`${row},${col}`, rows[row][col]));

  return { size, solution: rows.map((row) => [...row]), givens };
}

function generatePatternPuzzle(levelNumber) {
  const rng = createRng(33000 + levelNumber * 191);
  const type = levelNumber % 4;
  const length = 5;
  let sequence = [];
  let answer = 0;
  let label = "";

  if (type === 0) {
    const start = 2 + Math.floor(rng() * 8);
    const step = 2 + Math.floor(rng() * (3 + Math.min(levelNumber, 8)));
    sequence = Array.from({ length }, (_, index) => start + step * index);
    answer = start + step * length;
    label = "steady interval";
  } else if (type === 1) {
    const start = 1 + Math.floor(rng() * 5);
    const first = 2 + Math.floor(rng() * 4);
    sequence = [start];
    for (let index = 1; index < length + 1; index += 1) {
      sequence[index] = sequence[index - 1] + first + index - 1;
    }
    answer = sequence.pop();
    label = "growing interval";
  } else if (type === 2) {
    const start = 2 + Math.floor(rng() * 4);
    const multiply = 2 + Math.floor(rng() * 2);
    const add = Math.floor(rng() * 3);
    sequence = Array.from({ length }, (_, index) => start * multiply ** index + add);
    answer = start * multiply ** length + add;
    label = "multiplier";
  } else {
    const a = 1 + Math.floor(rng() * 4);
    const b = 3 + Math.floor(rng() * 5);
    sequence = [a, b];
    while (sequence.length < length + 1) {
      const next = sequence[sequence.length - 1] + sequence[sequence.length - 2];
      sequence.push(next);
    }
    answer = sequence.pop();
    label = "combined terms";
  }

  const options = new Set([answer]);
  shuffle([-9, -6, -3, 3, 6, 9, 12, -12], rng).forEach((offset) => {
    if (options.size < 4 && answer + offset > 0) options.add(answer + offset);
  });
  while (options.size < 4) options.add(answer + Math.ceil(rng() * 12));
  return { sequence, answer, options: shuffle([...options], rng), label };
}

function generateMemoryLevel(levelNumber) {
  const size = levelNumber < 5 ? 3 : 4;
  const length = Math.min(3 + levelNumber, size * size - 1);
  const rng = createRng(41000 + levelNumber * 67);
  const cells = shuffle(Array.from({ length: size * size }, (_, index) => index), rng).slice(0, length);
  return { size, cells };
}

function generateSumLevel(levelNumber) {
  const rng = createRng(51000 + levelNumber * 89);
  const count = levelNumber < 6 ? 9 : 12;
  const numbers = Array.from({ length: count }, () => 2 + Math.floor(rng() * (8 + Math.min(levelNumber, 10))));
  const picks = shuffle(numbers.map((_, index) => index), rng).slice(0, Math.min(3 + Math.floor(levelNumber / 5), 5));
  const target = picks.reduce((sum, index) => sum + numbers[index], 0);
  return { numbers, target };
}

function generateLightsLevel(levelNumber) {
  const size = levelNumber < 5 ? 3 : 4;
  const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const rng = createRng(61000 + levelNumber * 101);
  const presses = 2 + levelNumber;
  const toggle = (row, col) => {
    [[row, col], [row - 1, col], [row + 1, col], [row, col - 1], [row, col + 1]].forEach(([r, c]) => {
      if (r >= 0 && r < size && c >= 0 && c < size) grid[r][c] = !grid[r][c];
    });
  };
  for (let index = 0; index < presses; index += 1) toggle(Math.floor(rng() * size), Math.floor(rng() * size));
  return { size, grid };
}

const CIPHER_WORDS = ["FOCUS", "LOGIC", "MATRIX", "VECTOR", "SIGNAL", "PUZZLE", "BRIDGE", "SYSTEM", "PATTERN", "INSIGHT"];

function shiftWord(word, shift) {
  return word
    .split("")
    .map((letter) => String.fromCharCode(((letter.charCodeAt(0) - 65 + shift + 26) % 26) + 65))
    .join("");
}

function generateCipherLevel(levelNumber) {
  const rng = createRng(71000 + levelNumber * 113);
  const answer = CIPHER_WORDS[Math.floor(rng() * CIPHER_WORDS.length)];
  const shift = 1 + (levelNumber % 9);
  const encoded = shiftWord(answer, shift);
  const options = shuffle([answer, ...shuffle(CIPHER_WORDS.filter((word) => word !== answer), rng).slice(0, 3)], rng);
  return { answer, encoded, shift, options };
}

function generateOrderLevel(levelNumber) {
  const rng = createRng(81000 + levelNumber * 127);
  const size = Math.min(5 + Math.floor(levelNumber / 4), 8);
  const values = shuffle(Array.from({ length: size }, (_, index) => index + 1), rng);
  if (values.every((value, index) => value === index + 1)) [values[0], values[1]] = [values[1], values[0]];
  return values;
}

function generatePathLevel(levelNumber) {
  const size = levelNumber < 6 ? 4 : 5;
  const rng = createRng(91000 + levelNumber * 139);
  const cells = shuffle(Array.from({ length: size * size }, (_, index) => index), rng);
  const checkpoints = cells.slice(0, Math.min(2 + Math.floor(levelNumber / 4), 4));
  return { size, start: cells[cells.length - 1], end: cells[cells.length - 2], checkpoints };
}

function generateOddLevel(levelNumber) {
  const rng = createRng(101000 + levelNumber * 149);
  const count = levelNumber < 6 ? 9 : 12;
  const rule = ["shape", "tone", "mark"][levelNumber % 3];
  const odd = Math.floor(rng() * count);
  return { count, odd, rule };
}

function generateSlideLevel(levelNumber) {
  const rng = createRng(9200 + levelNumber * 131);
  const tiles = [1, 2, 3, 4, 5, 6, 7, 8, 0];
  let blank = 8;
  let previous = -1;
  const steps = 8 + levelNumber * 4;

  for (let step = 0; step < steps; step += 1) {
    const options = [blank - 1, blank + 1, blank - 3, blank + 3].filter((index) => {
      if (index < 0 || index > 8 || index === previous) return false;
      const sameRow = Math.floor(blank / 3) === Math.floor(index / 3);
      const sameCol = blank % 3 === index % 3;
      return (sameRow && Math.abs(blank - index) === 1) || (sameCol && Math.abs(blank - index) === 3);
    });
    const next = options[Math.floor(rng() * options.length)];
    [tiles[blank], tiles[next]] = [tiles[next], tiles[blank]];
    previous = blank;
    blank = next;
  }

  return tiles.join(",") === "1,2,3,4,5,6,7,8,0" ? generateSlideLevel(levelNumber + 1) : tiles;
}

function registerWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

function App() {
  const [game, setGame] = useState(null);
  const [showInfo, setShowInfo] = useState(false);
  const [muted, setMuted] = useState(true);
  const activeGame = GAMES.find((item) => item.id === game);

  useEffect(registerWorker, []);

  useEffect(() => {
    gameAudio.setMuted(muted);
    return () => gameAudio.stopMusic();
  }, [muted]);

  useEffect(() => {
    function onPointerDown(event) {
      const button = event.target.closest("button");
      if (!button) return;
      gameAudio.tap();
      button.classList.remove("touch-pop");
      void button.offsetWidth;
      button.classList.add("touch-pop");
      window.setTimeout(() => button.classList.remove("touch-pop"), 220);
      if (navigator.vibrate) navigator.vibrate(8);
    }

    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  return (
    <main>
      <section className="topbar">
        <div>
          <p>Daily Logic Set</p>
          <h1>{activeGame?.label || "Puzzle Hub"}</h1>
        </div>
        <button className="sound-toggle" onClick={() => setMuted((value) => !value)} type="button">
          {muted ? "Sound" : "Mute"}
        </button>
      </section>

      {!activeGame && <HomeScreen onOpen={(id) => {
        setGame(id);
        setShowInfo(false);
      }} />}

      {activeGame && (
        <>
          <nav className="game-actions" aria-label="Game actions">
            <button onClick={() => setGame(null)} type="button">Home</button>
            <button onClick={() => setShowInfo((value) => !value)} type="button">{showInfo ? "Play" : "Info"}</button>
          </nav>
          {showInfo ? <InfoPanel game={activeGame} /> : renderGame(game)}
        </>
      )}
    </main>
  );
}

function HomeScreen({ onOpen }) {
  return (
    <section className="home-shell" aria-label="Games">
      <div className="home-grid">
        {GAMES.map((game, index) => (
          <button className="game-card" key={game.id} onClick={() => onOpen(game.id)} type="button">
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{game.label}</strong>
            <em>{game.tag}</em>
          </button>
        ))}
      </div>
    </section>
  );
}

function InfoPanel({ game }) {
  return (
    <>
      <section className="game-shell info-shell" aria-label={`${game.label} info`}>
        <div>
          <p>{game.tag}</p>
          <h2>{game.label}</h2>
          <span>{game.how}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>Each game generates new levels forever.</p>
        <span className="mini-badge">Infinite</span>
      </section>
    </>
  );
}

function renderGame(game) {
  if (game === "maze") return <GravityGemMaze />;
  if (game === "balance") return <BalanceGrid />;
  if (game === "pattern") return <PatternRun />;
  if (game === "memory") return <MemoryGrid />;
  if (game === "sum") return <TargetSum />;
  if (game === "lights") return <LogicLights />;
  if (game === "cipher") return <CipherShift />;
  if (game === "order") return <OrderLine />;
  if (game === "path") return <PathLink />;
  if (game === "odd") return <OddOne />;
  return null;
}

function GravityGemMaze() {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [levelNumber, setLevelNumber] = useState(1);
  const [gems, setGems] = useState(0);
  const [moves, setMoves] = useState(0);
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [message, setMessage] = useState("Collect all nodes, then reach the exit.");
  const level = useMemo(() => generateMazeLevel(levelNumber), [levelNumber]);
  const totalGems = level.gems.length;

  useEffect(() => {
    setGems(0);
    setMoves(0);
    setMessage("Collect all nodes, then reach the exit.");
  }, [levelNumber]);

  useEffect(() => {
    if (!gyroEnabled) return undefined;

    function onOrientation(event) {
      const state = sceneRef.current;
      if (!state) return;
      const gamma = THREE.MathUtils.clamp((event.gamma || 0) / 24, -1, 1);
      const beta = THREE.MathUtils.clamp(((event.beta || 0) - 35) / 24, -1, 1);
      state.gyro.set(gamma, beta);
    }

    window.addEventListener("deviceorientation", onOrientation);
    return () => window.removeEventListener("deviceorientation", onOrientation);
  }, [gyroEnabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b1020");

    const camera = new THREE.OrthographicCamera(-4.5, 4.5, 4.5, -4.5, 0.1, 100);
    camera.position.set(0, 9.2, 8.4);
    camera.lookAt(0, 0, 0);

    const world = new THREE.Group();
    scene.add(world);
    scene.add(new THREE.HemisphereLight("#a7c7ff", "#050816", 1.9));

    const light = new THREE.DirectionalLight("#dbeafe", 2.5);
    light.position.set(1.8, 6, 4);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    scene.add(light);

    const floorMat = new THREE.MeshStandardMaterial({ color: "#111827", roughness: 0.62 });
    const wallMats = ["#1d4ed8", "#334155", "#0f766e", "#4338ca"].map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.42 })
    );
    const edgeMat = new THREE.MeshStandardMaterial({ color: "#020617", roughness: 0.35 });
    const gemMat = new THREE.MeshStandardMaterial({
      color: "#bfdbfe",
      emissive: "#38bdf8",
      emissiveIntensity: 0.9,
      metalness: 0.1,
      roughness: 0.2,
    });
    const exitMat = new THREE.MeshStandardMaterial({
      color: "#22c55e",
      emissive: "#22c55e",
      emissiveIntensity: 1,
      roughness: 0.35,
    });
    const ballMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      metalness: 0.35,
      roughness: 0.18,
      emissive: "#3b82f6",
      emissiveIntensity: 0.22,
    });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(BOARD_SIZE, 0.18, BOARD_SIZE), floorMat);
    floor.position.y = -0.12;
    floor.receiveShadow = true;
    world.add(floor);

    const railGeoH = new THREE.BoxGeometry(BOARD_SIZE + 0.45, 0.78, 0.28);
    const railGeoV = new THREE.BoxGeometry(0.28, 0.78, BOARD_SIZE + 0.45);
    [
      [railGeoH, 0, -HALF - 0.62],
      [railGeoH, 0, HALF + 0.62],
      [railGeoV, -HALF - 0.62, 0],
      [railGeoV, HALF + 0.62, 0],
    ].forEach(([geo, x, z]) => {
      const rail = new THREE.Mesh(geo, edgeMat);
      rail.position.set(x, WALL_HEIGHT / 2, z);
      rail.castShadow = true;
      rail.receiveShadow = true;
      world.add(rail);
    });

    const wallGeo = new THREE.BoxGeometry(0.82, WALL_HEIGHT, 0.82);
    level.walls.forEach((cell, index) => {
      const wall = new THREE.Mesh(wallGeo, wallMats[index % wallMats.length]);
      const pos = gridToWorld(cell);
      wall.position.set(pos.x, WALL_HEIGHT / 2, pos.z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      world.add(wall);
    });

    const exit = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 32), exitMat);
    const exitPos = gridToWorld(level.exit);
    exit.position.set(exitPos.x, 0.02, exitPos.z);
    exit.rotation.x = Math.PI / 2;
    world.add(exit);

    const gemGeo = new THREE.OctahedronGeometry(0.22, 0);
    const gemMeshes = level.gems.map((cell) => {
      const gem = new THREE.Mesh(gemGeo, gemMat);
      const pos = gridToWorld(cell);
      gem.position.set(pos.x, 0.44, pos.z);
      gem.castShadow = true;
      world.add(gem);
      return { mesh: gem, collected: false };
    });

    const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 32, 32), ballMat);
    ball.castShadow = true;
    ball.position.copy(gridToWorld(level.start));
    world.add(ball);

    const state = {
      velocity: new THREE.Vector3(),
      tilt: new THREE.Vector2(),
      keys: new Set(),
      pointer: null,
      gyro: new THREE.Vector2(),
      won: false,
      gemMeshes,
      exit,
      ball,
      world,
    };
    sceneRef.current = state;

    const cellKey = (x, z) => `${x},${z}`;
    const blocked = new Set(level.walls.map(([x, z]) => cellKey(x, z)));

    function resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      renderer.setSize(width, height, false);
      const aspect = width / height;
      const worldWidth = aspect < 0.72 ? 9.8 : 8.7;
      const worldHeight = worldWidth / aspect;
      camera.left = -worldWidth / 2;
      camera.right = worldWidth / 2;
      camera.top = worldHeight / 2;
      camera.bottom = -worldHeight / 2;
      camera.updateProjectionMatrix();
    }

    function tryAxis(axis, nextValue) {
      const other = axis === "x" ? ball.position.z : ball.position.x;
      const x = axis === "x" ? nextValue : other;
      const z = axis === "z" ? nextValue : other;
      const cellX = Math.round(x + HALF);
      const cellZ = Math.round(z + HALF);

      if (x < -HALF || x > HALF || z < -HALF || z > HALF || blocked.has(cellKey(cellX, cellZ))) {
        state.velocity[axis] *= -0.32;
        return ball.position[axis];
      }
      return nextValue;
    }

    function updateInput() {
      let x = state.tilt.x;
      let z = state.tilt.y;
      if (gyroEnabled) {
        x += state.gyro.x;
        z += state.gyro.y;
      }
      if (state.keys.has("ArrowLeft") || state.keys.has("KeyA")) x -= 1;
      if (state.keys.has("ArrowRight") || state.keys.has("KeyD")) x += 1;
      if (state.keys.has("ArrowUp") || state.keys.has("KeyW")) z -= 1;
      if (state.keys.has("ArrowDown") || state.keys.has("KeyS")) z += 1;
      const length = Math.hypot(x, z) || 1;
      return { x: x / length, z: z / length };
    }

    let lastTime = performance.now();
    let frameId = 0;

    function tick(now) {
      resize();
      const dt = Math.min((now - lastTime) / 1000, 0.033);
      lastTime = now;
      const input = updateInput();

      if (!state.won) {
        state.velocity.x += input.x * dt * 4.6;
        state.velocity.z += input.z * dt * 4.6;
        state.velocity.multiplyScalar(0.972);
        ball.position.x = tryAxis("x", ball.position.x + state.velocity.x * dt);
        ball.position.z = tryAxis("z", ball.position.z + state.velocity.z * dt);
        ball.rotation.z -= state.velocity.x * dt * 3;
        ball.rotation.x += state.velocity.z * dt * 3;
        world.rotation.x += (THREE.MathUtils.clamp(input.z * 0.1, -0.1, 0.1) - world.rotation.x) * 0.08;
        world.rotation.z += (THREE.MathUtils.clamp(-input.x * 0.1, -0.1, 0.1) - world.rotation.z) * 0.08;
      }

      state.gemMeshes.forEach((gem) => {
        gem.mesh.rotation.y += dt * 2.4;
        gem.mesh.position.y = 0.44 + Math.sin(now / 180 + gem.mesh.position.x) * 0.05;
        if (!gem.collected && gem.mesh.position.distanceTo(ball.position) < 0.45) {
          gem.collected = true;
          gem.mesh.visible = false;
          gameAudio.success();
          setGems((value) => value + 1);
          setMoves((value) => value + 1);
          setMessage("Node captured. Keep routing.");
        }
      });

      exit.rotation.z += dt * 2.3;
      const collected = state.gemMeshes.filter((gem) => gem.collected).length;
      if (!state.won && collected === level.gems.length && exit.position.distanceTo(ball.position) < 0.5) {
        state.won = true;
        gameAudio.success();
        setMoves((value) => value + 1);
        setMessage("Exit unlocked. Advance?");
      }

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(tick);
    }

    function onPointerDown(event) {
      canvas.setPointerCapture(event.pointerId);
      state.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }

    function onPointerMove(event) {
      if (!state.pointer || state.pointer.id !== event.pointerId) return;
      const dx = THREE.MathUtils.clamp((event.clientX - state.pointer.x) / 70, -1, 1);
      const dy = THREE.MathUtils.clamp((event.clientY - state.pointer.y) / 70, -1, 1);
      state.tilt.set(dx, dy);
    }

    function onPointerUp(event) {
      if (state.pointer?.id === event.pointerId) {
        state.pointer = null;
        state.tilt.set(0, 0);
      }
    }

    function onKeyDown(event) {
      state.keys.add(event.code);
    }

    function onKeyUp(event) {
      state.keys.delete(event.code);
    }

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      renderer.dispose();
      scene.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) object.material.dispose();
      });
    };
  }, [gyroEnabled, level]);

  const completed = gems === totalGems && sceneRef.current?.won;

  function restart() {
    setGems(0);
    setMoves(0);
    setMessage("Collect all nodes, then reach the exit.");
    const state = sceneRef.current;
    if (!state) return;
    state.ball.position.copy(gridToWorld(level.start));
    state.velocity.set(0, 0, 0);
    state.gyro.set(0, 0);
    state.won = false;
    state.gemMeshes.forEach((gem) => {
      gem.collected = false;
      gem.mesh.visible = true;
    });
  }

  async function enableGyro() {
    try {
      if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) {
        const permission = await DeviceOrientationEvent.requestPermission();
        if (permission !== "granted") {
          gameAudio.error();
          setMessage("Motion control was not allowed.");
          return;
        }
      }
      setGyroEnabled((value) => !value);
      setMessage(gyroEnabled ? "Drag or use keys to route." : "Tilt your phone to route.");
    } catch {
      gameAudio.error();
      setMessage("Motion control is not available here.");
    }
  }

  return (
    <>
      <section className="game-shell" aria-label="Signal Maze">
        <canvas ref={canvasRef} aria-label="3D signal maze board" />
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>Nodes {gems}/{totalGems}</span>
          <span>Moves {moves}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{message}</p>
        <div className="button-row">
          <button onClick={enableGyro}>{gyroEnabled ? "Touch" : "Tilt"}</button>
          <button onClick={completed ? () => {
            gameAudio.success();
            setLevelNumber((value) => value + 1);
          } : restart}>
            {completed ? "Next" : "Restart"}
          </button>
        </div>
      </section>
    </>
  );
}

function BalanceGrid() {
  const [levelNumber, setLevelNumber] = useState(1);
  const puzzle = useMemo(() => generateBalancePuzzle(levelNumber), [levelNumber]);
  const [cells, setCells] = useState([]);
  const [message, setMessage] = useState("Fill the grid with equal A and B.");

  useEffect(() => {
    setCells(
      Array.from({ length: puzzle.size }, (_, row) =>
        Array.from({ length: puzzle.size }, (_, col) => puzzle.givens.get(`${row},${col}`) ?? null)
      )
    );
    setMessage("Fill the grid with equal A and B.");
  }, [puzzle]);

  const solved = cells.length > 0 && cells.every((row, rowIndex) => row.every((value, colIndex) => value === puzzle.solution[rowIndex][colIndex]));
  const mistakes = cells.reduce((count, row, rowIndex) => {
    return (
      count +
      row.reduce((rowCount, value, colIndex) => {
        if (value === null || value === puzzle.solution[rowIndex][colIndex]) return rowCount;
        return rowCount + 1;
      }, 0)
    );
  }, 0);

  function cycleCell(row, col) {
    if (puzzle.givens.has(`${row},${col}`) || solved) return;
    setCells((current) => {
      const next = current.map((line) => [...line]);
      next[row][col] = next[row][col] === null ? 0 : next[row][col] === 0 ? 1 : null;
      const value = next[row][col];
      if (value !== null && value !== puzzle.solution[row][col]) gameAudio.error();
      return next;
    });
  }

  function resetGrid() {
    setCells(
      Array.from({ length: puzzle.size }, (_, row) =>
        Array.from({ length: puzzle.size }, (_, col) => puzzle.givens.get(`${row},${col}`) ?? null)
      )
    );
    setMessage("Fill the grid with equal A and B.");
  }

  useEffect(() => {
    if (solved) {
      gameAudio.success();
      setMessage("Clean solve. Advance to the next grid.");
    } else if (mistakes > 0) {
      setMessage(`${mistakes} cell${mistakes === 1 ? "" : "s"} conflict with the pattern.`);
    }
  }, [mistakes, solved]);

  return (
    <>
      <section className="game-shell board-shell" aria-label="Balance">
        <div className="logic-board" style={{ "--size": puzzle.size }}>
          {cells.flatMap((row, rowIndex) =>
            row.map((value, colIndex) => {
              const fixed = puzzle.givens.has(`${rowIndex},${colIndex}`);
              const wrong = value !== null && value !== puzzle.solution[rowIndex][colIndex];
              return (
                <button
                  className={`logic-cell ${value === 1 ? "one" : value === 0 ? "zero" : ""} ${fixed ? "fixed" : ""} ${wrong ? "wrong" : ""}`}
                  key={`${rowIndex}-${colIndex}`}
                  onClick={() => cycleCell(rowIndex, colIndex)}
                  type="button"
                >
                  {value === null ? "" : value === 1 ? "B" : "A"}
                </button>
              );
            })
          )}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>{puzzle.size} x {puzzle.size}</span>
          <span>{solved ? "Solved" : "Logic"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{message}</p>
        <button onClick={solved ? () => {
          gameAudio.success();
          setLevelNumber((value) => value + 1);
        } : resetGrid}>
          {solved ? "Next" : "Reset"}
        </button>
      </section>
    </>
  );
}

function PatternRun() {
  const [levelNumber, setLevelNumber] = useState(1);
  const [roundSeed, setRoundSeed] = useState(0);
  const puzzle = useMemo(() => generatePatternPuzzle(levelNumber + roundSeed), [levelNumber, roundSeed]);
  const [selected, setSelected] = useState(null);
  const correct = selected === puzzle.answer;

  function choose(value) {
    if (selected !== null) return;
    if (value === puzzle.answer) gameAudio.success();
    else gameAudio.error();
    setSelected(value);
  }

  function advance() {
    if (correct) {
      gameAudio.success();
      setLevelNumber((value) => value + 1);
    } else {
      setRoundSeed((value) => value + 1);
    }
    setSelected(null);
  }

  return (
    <>
      <section className="game-shell board-shell pattern-shell" aria-label="Pattern">
        <div className="pattern-card">
          <div className="sequence-row">
            {puzzle.sequence.map((value, index) => (
              <span key={`${value}-${index}`}>{value}</span>
            ))}
            <span className="missing">?</span>
          </div>
          <div className="option-grid">
            {puzzle.options.map((value) => (
              <button
                className={selected === value ? (value === puzzle.answer ? "correct" : "wrong") : ""}
                key={value}
                onClick={() => choose(value)}
                type="button"
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>{puzzle.label}</span>
          <span>{selected === null ? "Choose" : correct ? "Correct" : "Miss"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{selected === null ? "Find the next number in the sequence." : correct ? "Correct. Keep the streak moving." : `Answer was ${puzzle.answer}.`}</p>
        <button disabled={selected === null} onClick={advance}>
          {correct ? "Next" : "New"}
        </button>
      </section>
    </>
  );
}

function MemoryGrid() {
  const [levelNumber, setLevelNumber] = useState(1);
  const [resetKey, setResetKey] = useState(0);
  const level = useMemo(() => generateMemoryLevel(levelNumber), [levelNumber]);
  const [input, setInput] = useState([]);
  const [showing, setShowing] = useState(true);
  const [message, setMessage] = useState("Study the pulse order.");

  useEffect(() => {
    setInput([]);
    setShowing(true);
    setMessage("Study the pulse order.");
    const timer = window.setTimeout(() => {
      setShowing(false);
      setMessage("Repeat the sequence.");
    }, Math.min(900 + level.cells.length * 220, 2600));
    return () => window.clearTimeout(timer);
  }, [level, resetKey]);

  function tapCell(index) {
    if (showing) return;
    const next = [...input, index];
    const expected = level.cells[next.length - 1];
    if (index !== expected) {
      gameAudio.error();
      setMessage("Sequence broke. Reset and try again.");
      setInput([]);
      setShowing(true);
      window.setTimeout(() => setShowing(false), 900);
      return;
    }
    setInput(next);
    if (next.length === level.cells.length) {
      gameAudio.success();
      setMessage("Sequence locked.");
    }
  }

  const solved = input.length === level.cells.length;
  return (
    <>
      <section className="game-shell board-shell" aria-label="Memory Grid">
        <div className="memory-board" style={{ "--size": level.size }}>
          {Array.from({ length: level.size * level.size }, (_, index) => (
            <button
              className={`memory-cell ${showing && level.cells.includes(index) ? "active" : ""} ${input.includes(index) ? "done" : ""}`}
              key={index}
              onClick={() => tapCell(index)}
              type="button"
            />
          ))}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>{input.length}/{level.cells.length}</span>
          <span>{showing ? "Study" : "Recall"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{message}</p>
        <button onClick={solved ? () => setLevelNumber((value) => value + 1) : () => setResetKey((value) => value + 1)}>
          {solved ? "Next" : "Replay"}
        </button>
      </section>
    </>
  );
}

function TargetSum() {
  const [levelNumber, setLevelNumber] = useState(1);
  const level = useMemo(() => generateSumLevel(levelNumber), [levelNumber]);
  const [picked, setPicked] = useState([]);
  const total = picked.reduce((sum, index) => sum + level.numbers[index], 0);
  const solved = total === level.target;

  function toggle(index) {
    if (solved) return;
    setPicked((current) => current.includes(index) ? current.filter((item) => item !== index) : [...current, index]);
  }

  useEffect(() => {
    if (total > level.target) gameAudio.error();
    if (solved) gameAudio.success();
  }, [total, solved, level.target]);

  return (
    <>
      <section className="game-shell board-shell" aria-label="Target Sum">
        <div className="sum-target">Target {level.target}</div>
        <div className="number-grid">
          {level.numbers.map((number, index) => (
            <button className={picked.includes(index) ? "selected" : ""} key={`${number}-${index}`} onClick={() => toggle(index)} type="button">
              {number}
            </button>
          ))}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>Sum {total}</span>
          <span>{solved ? "Hit" : total > level.target ? "Over" : "Plan"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{solved ? "Exact target." : "Choose a clean combination."}</p>
        <button onClick={solved ? () => setLevelNumber((value) => value + 1) : () => setPicked([])}>{solved ? "Next" : "Clear"}</button>
      </section>
    </>
  );
}

function LogicLights() {
  const [levelNumber, setLevelNumber] = useState(1);
  const level = useMemo(() => generateLightsLevel(levelNumber), [levelNumber]);
  const [grid, setGrid] = useState(level.grid);
  const solved = grid.every((row) => row.every((value) => !value));

  useEffect(() => setGrid(level.grid.map((row) => [...row])), [level]);

  function press(row, col) {
    if (solved) return;
    setGrid((current) => {
      const next = current.map((line) => [...line]);
      [[row, col], [row - 1, col], [row + 1, col], [row, col - 1], [row, col + 1]].forEach(([r, c]) => {
        if (r >= 0 && r < level.size && c >= 0 && c < level.size) next[r][c] = !next[r][c];
      });
      return next;
    });
  }

  useEffect(() => {
    if (solved) gameAudio.success();
  }, [solved]);

  return (
    <>
      <section className="game-shell board-shell" aria-label="Logic Lights">
        <div className="lights-board" style={{ "--size": level.size }}>
          {grid.flatMap((row, rowIndex) =>
            row.map((on, colIndex) => (
              <button className={on ? "on" : ""} key={`${rowIndex}-${colIndex}`} onClick={() => press(rowIndex, colIndex)} type="button" />
            ))
          )}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>{level.size} x {level.size}</span>
          <span>{solved ? "Clear" : "Lights"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{solved ? "All lights are off." : "Toggle lights and their neighbors."}</p>
        <button onClick={solved ? () => setLevelNumber((value) => value + 1) : () => setGrid(level.grid.map((row) => [...row]))}>{solved ? "Next" : "Reset"}</button>
      </section>
    </>
  );
}

function CipherShift() {
  const [levelNumber, setLevelNumber] = useState(1);
  const level = useMemo(() => generateCipherLevel(levelNumber), [levelNumber]);
  const [choice, setChoice] = useState(null);
  const solved = choice === level.answer;

  function choose(word) {
    setChoice(word);
    if (word === level.answer) gameAudio.success();
    else gameAudio.error();
  }

  return (
    <>
      <section className="game-shell board-shell pattern-shell" aria-label="Cipher Shift">
        <div className="cipher-word">{level.encoded}</div>
        <div className="option-grid">
          {level.options.map((word) => (
            <button className={choice === word ? (word === level.answer ? "correct" : "wrong") : ""} key={word} onClick={() => choose(word)} type="button">
              {word}
            </button>
          ))}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>Shift -{level.shift}</span>
          <span>{choice ? (solved ? "Decoded" : "Miss") : "Decode"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{choice && !solved ? `Answer was ${level.answer}.` : "Reverse the letter shift."}</p>
        <button disabled={!choice} onClick={solved ? () => setLevelNumber((value) => value + 1) : () => setLevelNumber((value) => value + 1)}>
          {solved ? "Next" : "New"}
        </button>
      </section>
    </>
  );
}

function OrderLine() {
  const [levelNumber, setLevelNumber] = useState(1);
  const start = useMemo(() => generateOrderLevel(levelNumber), [levelNumber]);
  const [values, setValues] = useState(start);
  const solved = values.every((value, index) => value === index + 1);

  useEffect(() => setValues(start), [start]);

  function swap(index) {
    if (index >= values.length - 1 || solved) return;
    setValues((current) => {
      const next = [...current];
      [next[index], next[index + 1]] = [next[index + 1], next[index]];
      return next;
    });
  }

  useEffect(() => {
    if (solved) gameAudio.success();
  }, [solved]);

  return (
    <>
      <section className="game-shell board-shell" aria-label="Order Line">
        <div className="order-line">
          {values.map((value, index) => (
            <button key={`${value}-${index}`} onClick={() => swap(index)} type="button">{value}</button>
          ))}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>{values.length} tiles</span>
          <span>{solved ? "Sorted" : "Swap"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{solved ? "Line is ordered." : "Tap a tile to swap it right."}</p>
        <button onClick={solved ? () => setLevelNumber((value) => value + 1) : () => setValues(start)}>{solved ? "Next" : "Reset"}</button>
      </section>
    </>
  );
}

function PathLink() {
  const [levelNumber, setLevelNumber] = useState(1);
  const level = useMemo(() => generatePathLevel(levelNumber), [levelNumber]);
  const route = [level.start, ...level.checkpoints, level.end];
  const [step, setStep] = useState(0);
  const [path, setPath] = useState([level.start]);
  const solved = step === route.length - 1;

  useEffect(() => {
    setStep(0);
    setPath([level.start]);
  }, [level]);

  function tap(index) {
    if (solved) return;
    const last = path[path.length - 1];
    const adjacent = Math.abs((last % level.size) - (index % level.size)) + Math.abs(Math.floor(last / level.size) - Math.floor(index / level.size)) === 1;
    if (!adjacent) {
      gameAudio.error();
      return;
    }
    const nextTarget = route[step + 1];
    setPath((current) => [...current, index]);
    if (index === nextTarget) {
      gameAudio.success();
      setStep((value) => value + 1);
    }
  }

  return (
    <>
      <section className="game-shell board-shell" aria-label="Path Link">
        <div className="path-board" style={{ "--size": level.size }}>
          {Array.from({ length: level.size * level.size }, (_, index) => (
            <button
              className={`${path.includes(index) ? "path" : ""} ${index === route[step + 1] ? "target" : ""}`}
              key={index}
              onClick={() => tap(index)}
              type="button"
            >
              {index === level.start ? "S" : index === level.end ? "E" : level.checkpoints.includes(index) ? level.checkpoints.indexOf(index) + 1 : ""}
            </button>
          ))}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>{step}/{route.length - 1}</span>
          <span>{solved ? "Linked" : "Route"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{solved ? "Route complete." : "Connect checkpoints in order."}</p>
        <button onClick={solved ? () => setLevelNumber((value) => value + 1) : () => {
          setStep(0);
          setPath([level.start]);
        }}>{solved ? "Next" : "Reset"}</button>
      </section>
    </>
  );
}

function OddOne() {
  const [levelNumber, setLevelNumber] = useState(1);
  const level = useMemo(() => generateOddLevel(levelNumber), [levelNumber]);
  const [choice, setChoice] = useState(null);
  const solved = choice === level.odd;

  function pick(index) {
    setChoice(index);
    if (index === level.odd) gameAudio.success();
    else gameAudio.error();
  }

  return (
    <>
      <section className="game-shell board-shell" aria-label="Odd One">
        <div className="odd-grid">
          {Array.from({ length: level.count }, (_, index) => (
            <button
              className={`${index === level.odd ? `odd-${level.rule}` : ""} ${choice === index ? (index === level.odd ? "correct" : "wrong") : ""}`}
              key={index}
              onClick={() => pick(index)}
              type="button"
            >
              <span />
            </button>
          ))}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>{level.rule}</span>
          <span>{choice === null ? "Scan" : solved ? "Found" : "Miss"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{choice === null ? "Find the rule breaker." : solved ? "Sharp eye." : "That one follows the rule."}</p>
        <button disabled={choice === null} onClick={() => setLevelNumber((value) => value + 1)}>{solved ? "Next" : "New"}</button>
      </section>
    </>
  );
}

function CubeMatch() {
  const canvasRef = useRef(null);
  const stateRef = useRef(null);
  const [levelNumber, setLevelNumber] = useState(1);
  const [resetKey, setResetKey] = useState(1);
  const [moves, setMoves] = useState(0);
  const [matches, setMatches] = useState(0);
  const [message, setMessage] = useState("Tap cubes. Match all color pairs.");
  const pairCount = Math.min(4 + Math.floor((levelNumber - 1) / 2), 8);

  useEffect(() => {
    setMoves(0);
    setMatches(0);
    setMessage("Tap cubes. Match all color pairs.");
  }, [levelNumber, resetKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#24c7f2");

    const camera = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 100);
    camera.position.set(0, 6.5, 7);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.HemisphereLight("#fff5c8", "#26306f", 2.2));
    const light = new THREE.DirectionalLight("#ffffff", 2.8);
    light.position.set(3, 7, 4);
    light.castShadow = true;
    scene.add(light);

    const columns = pairCount > 6 ? 4 : pairCount;
    const rows = Math.ceil((pairCount * 2) / columns);
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(columns * 1.25 + 0.7, 0.22, rows * 1.25 + 0.7),
      new THREE.MeshStandardMaterial({ color: "#ffcf2e", roughness: 0.5 })
    );
    base.position.y = -0.16;
    base.receiveShadow = true;
    scene.add(base);

    const colors = ["#ff4f8b", "#7a4cff", "#22d17f", "#ff7a1a", "#2cffdf", "#ff3d2e", "#ffffff", "#2dd56f"];
    const rng = createRng(12000 + levelNumber * 211 + resetKey);
    const order = shuffle(Array.from({ length: pairCount }, (_, index) => [index, index]).flat(), rng);
    const hiddenMat = new THREE.MeshStandardMaterial({ color: "#26306f", roughness: 0.35 });
    const cubes = [];

    order.forEach((pair, index) => {
      const x = (index % columns) * 1.25 - ((columns - 1) * 1.25) / 2;
      const z = Math.floor(index / columns) * 1.25 - ((rows - 1) * 1.25) / 2;
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.82, 0.82), hiddenMat.clone());
      cube.position.set(x, 0.38, z);
      cube.castShadow = true;
      cube.userData = { pair, revealed: false, matched: false };
      scene.add(cube);
      cubes.push(cube);
    });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const state = { first: null, locked: false, cubes };
    stateRef.current = state;

    function resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      renderer.setSize(width, height, false);
      const aspect = width / height;
      const worldWidth = aspect < 0.72 ? Math.max(6.9, columns * 1.7) : Math.max(6.2, columns * 1.5);
      const worldHeight = worldWidth / aspect;
      camera.left = -worldWidth / 2;
      camera.right = worldWidth / 2;
      camera.top = worldHeight / 2;
      camera.bottom = -worldHeight / 2;
      camera.updateProjectionMatrix();
    }

    function reveal(cube) {
      cube.userData.revealed = true;
      cube.material.color.set(colors[cube.userData.pair]);
      cube.position.y = 0.55;
    }

    function hide(cube) {
      cube.userData.revealed = false;
      cube.material.color.set("#26306f");
      cube.position.y = 0.38;
    }

    function onPointerDown(event) {
      if (state.locked) return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(cubes)[0]?.object;
      if (!hit || hit.userData.revealed || hit.userData.matched) return;

      reveal(hit);
      if (!state.first) {
        state.first = hit;
        setMessage("Pick the matching cube.");
        return;
      }

      setMoves((value) => value + 1);
      if (state.first.userData.pair === hit.userData.pair) {
        hit.userData.matched = true;
        state.first.userData.matched = true;
        state.first = null;
        setMatches((value) => {
          const next = value + 1;
          setMessage(next === pairCount ? "All pairs matched!" : "Pair found.");
          return next;
        });
        return;
      }

      state.locked = true;
      const previous = state.first;
      state.first = null;
      setMessage("Try another pair.");
      window.setTimeout(() => {
        hide(previous);
        hide(hit);
        state.locked = false;
      }, 650);
    }

    let frameId = 0;
    function tick(now) {
      resize();
      cubes.forEach((cube, index) => {
        cube.rotation.y += cube.userData.revealed || cube.userData.matched ? 0.02 : 0.006;
        cube.position.y += ((cube.userData.revealed ? 0.55 : 0.38) + Math.sin(now / 230 + index) * 0.025 - cube.position.y) * 0.08;
      });
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(tick);
    }

    canvas.addEventListener("pointerdown", onPointerDown);
    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      canvas.removeEventListener("pointerdown", onPointerDown);
      renderer.dispose();
      scene.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) object.material.dispose();
      });
    };
  }, [levelNumber, pairCount, resetKey]);

  return (
    <>
      <section className="game-shell" aria-label="Cube Match">
        <canvas ref={canvasRef} aria-label="3D matching cubes" />
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>Pairs {matches}/{pairCount}</span>
          <span>Moves {moves}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{message}</p>
        <button onClick={() => (matches === pairCount ? setLevelNumber((value) => value + 1) : setResetKey((value) => value + 1))}>
          {matches === pairCount ? "Next" : "Restart"}
        </button>
      </section>
    </>
  );
}

function SlideEight() {
  const [levelNumber, setLevelNumber] = useState(1);
  const start = useMemo(() => generateSlideLevel(levelNumber), [levelNumber]);
  const [tiles, setTiles] = useState(start);
  const [moves, setMoves] = useState(0);
  const solved = tiles.join(",") === "1,2,3,4,5,6,7,8,0";

  useEffect(() => {
    setTiles(start);
    setMoves(0);
  }, [start]);

  function restart() {
    setTiles(start);
    setMoves(0);
  }

  function moveTile(index) {
    if (solved) return;
    const blank = tiles.indexOf(0);
    const sameRow = Math.floor(blank / 3) === Math.floor(index / 3);
    const sameCol = blank % 3 === index % 3;
    const adjacent = (sameRow && Math.abs(blank - index) === 1) || (sameCol && Math.abs(blank - index) === 3);
    if (!adjacent) return;

    const next = [...tiles];
    next[blank] = next[index];
    next[index] = 0;
    setTiles(next);
    setMoves((value) => value + 1);
  }

  return (
    <>
      <section className="game-shell board-shell" aria-label="Slide Eight">
        <div className="slide-board">
          {tiles.map((tile, index) => (
            <button
              className={tile === 0 ? "slide-tile blank" : "slide-tile"}
              disabled={tile === 0}
              key={`${tile}-${index}`}
              onClick={() => moveTile(index)}
              type="button"
            >
              {tile || ""}
            </button>
          ))}
        </div>
        <div className="hud">
          <span>Level {levelNumber}</span>
          <span>Moves {moves}</span>
          <span>{solved ? "Done" : "Puzzle"}</span>
        </div>
      </section>
      <section className="bottom-panel">
        <p>{solved ? "Puzzle solved!" : "Slide numbered tiles into order."}</p>
        <button onClick={solved ? () => setLevelNumber((value) => value + 1) : restart}>
          {solved ? "Next" : "Restart"}
        </button>
      </section>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
