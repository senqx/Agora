// Tideglass: deterministic, serializable puzzle rules.
(function () {
  'use strict';
  const width = 5, height = 4, size = width * height;
  const reef = i => i === 7 || i === 12;
  const empty = Array.from({ length: size }, (_, i) => reef(i) ? -1 : 0);

  // Build independent lanes in travel order. A reef ends a lane, even when
  // there are two adjacent reef cells in the central column.
  function lanes(vertical) {
    const result = [];
    const outer = vertical ? width : height;
    const inner = vertical ? height : width;
    for (let line = 0; line < outer; line++) {
      let segment = [];
      for (let pos = 0; pos < inner; pos++) {
        const i = vertical ? pos * width + line : line * width + pos;
        if (reef(i)) segment = [];
        else {
          if (!segment.length) result.push(segment);
          segment.push(i);
        }
      }
    }
    return result;
  }
  const left = lanes(false), up = lanes(true);
  const reverse = arr => arr.slice().reverse();
  const paths = { left, right: left.map(reverse), up, down: up.map(reverse) };

  function check(board) {
    if (!Array.isArray(board) || board.length !== size ||
        board[7] !== -1 || board[12] !== -1) {
      throw new TypeError('Expected a Tideglass board with reefs at indices 7 and 12.');
    }
  }
  function slide(board, dir) {
    check(board);
    if (!Object.hasOwn(paths, dir)) throw new RangeError('Unknown slide direction.');
    const next = empty.slice();
    let gain = 0;
    for (const lane of paths[dir]) {
      const values = [];
      for (const i of lane) if (board[i]) values.push(board[i]);
      let out = 0;
      for (let j = 0; j < values.length; j++) {
        let value = values[j];
        if (value === values[j + 1]) {
          value *= 2;
          gain += value;
          j++; // consume both inputs without reconsidering the output
        }
        next[lane[out++]] = value;
      }
    }
    return { board: next, gain, changed: next.some((v, i) => v !== board[i]) };
  }

  function status(board) {
    check(board);
    if (board.some(v => v >= 2048)) return 'won';
    for (const lanes of [left, up]) {
      for (const lane of lanes) {
        for (let j = 1; j < lane.length; j++) {
          const a = board[lane[j - 1]], b = board[lane[j]];
          if ((a || b) && (!a || !b || a === b)) return 'playing';
        }
      }
    }
    return 'lost';
  }

  // Mulberry32, with one draw for placement and another for tile value.
  // The only mutable board here is a fresh copy private to create or move.
  function spawn(board, seed) {
    function draw() {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    }
    const free = [];
    for (let i = 0; i < size; i++) if (board[i] === 0) free.push(i);
    if (free.length) board[free[Math.floor(draw() * free.length)]] = draw() < 0.9 ? 2 : 4;
    return seed;
  }
  function create(seed = 0) {
    const board = empty.slice();
    seed = spawn(board, seed >>> 0);
    seed = spawn(board, seed);
    return { board, score: 0, turns: 0, seed, previous: null };
  }
  function snapshot({ board, score, turns, seed }) {
    return { board: board.slice(), score, turns, seed, previous: null };
  }
  function move(state, dir) {
    if (status(state.board) !== 'playing') return state;
    const { board, gain, changed } = slide(state.board, dir);
    if (!changed) return state;
    const seed = spawn(board, state.seed);
    return { board, score: state.score + gain, turns: state.turns + 1,
      seed, previous: snapshot(state) };
  }
  function undo(state) {
    return state.previous ? snapshot(state.previous) : state;
  }
  globalThis.Tide = Object.freeze({ create, slide, move, undo, status });
})();
