(() => {
  "use strict";
  let mode = "classic";
  let grid = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
  let score = 0;
  let best = Number(localStorage.getItem("ext_best") || 0);
  let rng = Math.random;

  const boardEl = document.getElementById("board");
  const scEl = document.getElementById("sc");
  const bsEl = document.getElementById("bs");
  const msgEl = document.getElementById("msg");

  function persist() {
    localStorage.setItem("ext_state_v1", JSON.stringify({ mode, grid, score }));
    if (score > best) { best = score; localStorage.setItem("ext_best", String(best)); }
  }
  function spawn() {
    const emp = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (grid[r][c] === 0) emp.push([r, c]);
    if (!emp.length) return;
    const [rr, cc] = emp[Math.floor(rng() * emp.length)];
    grid[rr][cc] = rng() < 0.1 ? 4 : 2;
  }
  function render() {
    boardEl.innerHTML = grid.flat().map(v => {
      const cls = v === 0 ? "tile" : (v <= 2048 ? `tile v-${v}` : "tile v-hi");
      return `<div class="${cls}">${v || ""}</div>`;
    }).join("");
    scEl.textContent = String(score);
    bsEl.textContent = String(best);
  }
  function startNew(m) {
    mode = m;
    document.getElementById("modeClassicBtn").classList.toggle("primary", mode === "classic");
    document.getElementById("modeDailyBtn").classList.toggle("primary", mode === "daily");
    rng = mode === "daily" ? window.Game2048Core.createSeededRng("DAILY-" + window.Game2048Core.getTodayKey()) : Math.random;
    grid = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
    score = 0;
    spawn(); spawn();
    msgEl.textContent = mode === "daily" ? ("Daily: " + window.Game2048Core.getTodayKey()) : "Arrow / WASD · Offline Ready";
    persist();
    render();
  }
  function doMove(dir) {
    const res = window.Game2048Core.moveMatrixPure(grid, dir, "normal");
    if (!res.moved) return;
    grid = res.grid;
    score += res.gained;
    spawn();
    persist();
    render();
    if (![0,1,2,3].some(d => window.Game2048Core.moveMatrixPure(grid, d, "normal").moved)) {
      msgEl.textContent = "Game Over! Score " + score;
    }
  }

  window.addEventListener("keydown", (e) => {
    const m = { ArrowUp:0, KeyW:0, ArrowDown:1, KeyS:1, ArrowLeft:2, KeyA:2, ArrowRight:3, KeyD:3 };
    if (m[e.code] !== undefined) { e.preventDefault(); doMove(m[e.code]); }
  });
  document.getElementById("modeClassicBtn").onclick = () => startNew("classic");
  document.getElementById("modeDailyBtn").onclick = () => startNew("daily");
  document.getElementById("resetBtn").onclick = () => startNew(mode);
  document.getElementById("hintBtn").onclick = () => {
    const ev = window.Game2048AI.evaluateDirectionsExpectimax(grid, 2);
    const dirs = ["Up ↑", "Down ↓", "Left ←", "Right →"];
    msgEl.textContent = ev.bestDir >= 0 ? ("AI Hint: " + dirs[ev.bestDir]) : "No legal move";
  };

  try {
    const saved = JSON.parse(localStorage.getItem("ext_state_v1") || "null");
    if (saved && Array.isArray(saved.grid) && saved.grid.length === 4) {
      mode = saved.mode || "classic";
      grid = saved.grid;
      score = Number(saved.score || 0);
      document.getElementById("modeClassicBtn").classList.toggle("primary", mode === "classic");
      document.getElementById("modeDailyBtn").classList.toggle("primary", mode === "daily");
      render();
      return;
    }
  } catch {}
  startNew("classic");
})();
