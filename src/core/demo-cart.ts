import { GBA_BTN } from '../types';

/**
 * Built-in original 240×160 retro demo cartridge ("PIXEL SNAKE · DEMO")
 * Inspired by SmarterPhone's calm built-in Snake game.
 * Shares the exact same viewport, fast-forward, slow-mo, pause, step,
 * save states, rewind ring buffer, screenshot, filters, and controls as real GBA ROMs.
 */

const W = 240;
const H = 160;
const CELL = 8;
const COLS = 28; // 28 * 8 = 224 px (8px margin left/right)
const ROWS = 17; // 17 * 8 = 136 px (16px header + 4px margins)
const OX = 8;
const OY = 20;

type Dir = 0 | 1 | 2 | 3; // 0: right, 1: down, 2: left, 3: up

interface Pt {
  x: number;
  y: number;
}

export interface DemoSnapshot {
  mode: 'title' | 'playing' | 'gameover';
  snake: Pt[];
  dir: Dir;
  nextDir: Dir;
  food: Pt;
  bonus: Pt | null;
  bonusTimer: number;
  score: number;
  best: number;
  level: number;
  tick: number;
  moveAccum: number;
  rngState: number;
  pulse: number;
}

export class DemoSnakeCart {
  private mode: 'title' | 'playing' | 'gameover' = 'title';
  private snake: Pt[] = [];
  private dir: Dir = 0;
  private nextDir: Dir = 0;
  private food: Pt = { x: 18, y: 8 };
  private bonus: Pt | null = null;
  private bonusTimer = 0;
  private score = 0;
  private best = 0;
  private level = 1;
  private tick = 0;
  private moveAccum = 0;
  private rngState = 0x5a17cafe;
  private pulse = 0;
  private buttons = 0;
  private prevButtons = 0;
  private audioCtx: AudioContext | null = null;
  private muted = false;
  private volume = 0.7;

  constructor() {
    this.best = Number(localStorage.getItem('pocket-gba-snake-best') || '0') || 0;
    this.initSnake();
  }

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  private initSnake(): void {
    this.snake = [
      { x: 10, y: 8 },
      { x: 9, y: 8 },
      { x: 8, y: 8 },
      { x: 7, y: 8 },
    ];
    this.dir = 0;
    this.nextDir = 0;
    this.score = 0;
    this.level = 1;
    this.bonus = null;
    this.bonusTimer = 0;
    this.moveAccum = 0;
    this.spawnFood();
  }

  private spawnFood(): void {
    for (let attempt = 0; attempt < 200; attempt++) {
      const fx = Math.floor(this.rand() * COLS);
      const fy = Math.floor(this.rand() * ROWS);
      if (!this.snake.some((s) => s.x === fx && s.y === fy)) {
        this.food = { x: fx, y: fy };
        return;
      }
    }
    this.food = { x: 0, y: 0 };
  }

  setAudio(muted: boolean, volume0to100: number): void {
    this.muted = muted;
    this.volume = Math.max(0, Math.min(1, volume0to100 / 100));
  }

  private beep(freq: number, dur = 0.055, type: OscillatorType = 'square'): void {
    if (this.muted || this.volume <= 0.01) return;
    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const now = this.audioCtx.currentTime;
      gain.gain.setValueAtTime(this.volume * 0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch {
      // ignore audio context errors before gesture
    }
  }

  press(bit: number): void {
    this.buttons |= 1 << bit;
  }

  release(bit: number): void {
    this.buttons &= ~(1 << bit);
  }

  clearButtons(): void {
    this.buttons = 0;
  }

  reset(): void {
    this.mode = 'title';
    this.initSnake();
  }

  private justPressed(bit: number): boolean {
    const mask = 1 << bit;
    return (this.buttons & mask) !== 0 && (this.prevButtons & mask) === 0;
  }

  stepFrame(): void {
    this.tick++;
    this.pulse = (this.pulse + 1) % 60;

    if (this.mode === 'title') {
      // Gentle attract motion on the title screen
      if (this.tick % 9 === 0) {
        const head = this.snake[0];
        if (head.x >= 22 && this.dir === 0) this.dir = 1;
        else if (head.y >= 13 && this.dir === 1) this.dir = 2;
        else if (head.x <= 5 && this.dir === 2) this.dir = 3;
        else if (head.y <= 3 && this.dir === 3) this.dir = 0;
        const dx = this.dir === 0 ? 1 : this.dir === 2 ? -1 : 0;
        const dy = this.dir === 1 ? 1 : this.dir === 3 ? -1 : 0;
        this.snake.unshift({ x: (head.x + dx + COLS) % COLS, y: (head.y + dy + ROWS) % ROWS });
        this.snake.pop();
      }
      if (this.justPressed(GBA_BTN.Start) || this.justPressed(GBA_BTN.A)) {
        this.mode = 'playing';
        this.initSnake();
        this.beep(523.25, 0.08);
        setTimeout(() => this.beep(659.25, 0.1), 55);
      }
      this.prevButtons = this.buttons;
      return;
    }

    if (this.mode === 'gameover') {
      if (this.justPressed(GBA_BTN.Start) || this.justPressed(GBA_BTN.A)) {
        this.mode = 'playing';
        this.initSnake();
        this.beep(523.25, 0.08);
      }
      this.prevButtons = this.buttons;
      return;
    }

    // Playing input
    if (this.justPressed(GBA_BTN.Right) && this.dir !== 2) this.nextDir = 0;
    else if (this.justPressed(GBA_BTN.Down) && this.dir !== 3) this.nextDir = 1;
    else if (this.justPressed(GBA_BTN.Left) && this.dir !== 0) this.nextDir = 2;
    else if (this.justPressed(GBA_BTN.Up) && this.dir !== 1) this.nextDir = 3;

    // A button gives a tiny sprint step feel (classic handheld arcade touch)
    const speedBoost = (this.buttons & (1 << GBA_BTN.A)) !== 0 || (this.buttons & (1 << GBA_BTN.R)) !== 0 ? 1.55 : 1;
    const stepInterval = Math.max(3.5, 9.2 - (this.level - 1) * 0.55);
    this.moveAccum += speedBoost;

    if (this.bonus) {
      this.bonusTimer--;
      if (this.bonusTimer <= 0) this.bonus = null;
    }

    if (this.moveAccum >= stepInterval) {
      this.moveAccum -= stepInterval;
      this.dir = this.nextDir;
      const head = this.snake[0];
      const dx = this.dir === 0 ? 1 : this.dir === 2 ? -1 : 0;
      const dy = this.dir === 1 ? 1 : this.dir === 3 ? -1 : 0;
      const nx = (head.x + dx + COLS) % COLS;
      const ny = (head.y + dy + ROWS) % ROWS;

      if (this.snake.some((s) => s.x === nx && s.y === ny)) {
        this.mode = 'gameover';
        this.beep(196, 0.14);
        setTimeout(() => this.beep(130.81, 0.22), 110);
        this.prevButtons = this.buttons;
        return;
      }

      this.snake.unshift({ x: nx, y: ny });

      if (nx === this.food.x && ny === this.food.y) {
        this.score += 10 * this.level;
        if (this.score > this.best) {
          this.best = this.score;
          localStorage.setItem('pocket-gba-snake-best', String(this.best));
        }
        this.level = 1 + Math.floor(this.snake.length / 6);
        this.beep(784, 0.055);
        this.spawnFood();
        if (!this.bonus && this.rand() < 0.28) {
          for (let i = 0; i < 60; i++) {
            const bx = Math.floor(this.rand() * COLS);
            const by = Math.floor(this.rand() * ROWS);
            if (!this.snake.some((s) => s.x === bx && s.y === by) && (bx !== this.food.x || by !== this.food.y)) {
              this.bonus = { x: bx, y: by };
              this.bonusTimer = 260;
              break;
            }
          }
        }
      } else if (this.bonus && nx === this.bonus.x && ny === this.bonus.y) {
        this.score += 50 * this.level;
        if (this.score > this.best) {
          this.best = this.score;
          localStorage.setItem('pocket-gba-snake-best', String(this.best));
        }
        this.bonus = null;
        this.beep(988, 0.07);
        setTimeout(() => this.beep(1318, 0.09), 50);
      } else {
        this.snake.pop();
      }
    }

    this.prevButtons = this.buttons;
  }

  render(ctx: CanvasRenderingContext2D): void {
    // Classic warm pea-green / sage LCD palette inside the 240×160 viewport
    const bg = '#b6c79c';
    const bgGrid = '#a9ba8f';
    const ink = '#1b2811';
    const inkMid = '#3f5629';
    const highlight = '#c8d7b0';

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle LCD playfield checkerboard dot grid
    ctx.fillStyle = bgGrid;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if ((x + y) % 2 === 0) {
          ctx.fillRect(OX + x * CELL, OY + y * CELL, CELL, CELL);
        }
      }
    }

    // Top status bar
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, W, 16);
    ctx.fillStyle = bg;
    ctx.font = 'bold 9px monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(`SCORE ${String(this.score).padStart(4, '0')}`, 8, 8);
    ctx.textAlign = 'center';
    ctx.fillText(`LV${this.level}`, W / 2, 8);
    ctx.textAlign = 'right';
    ctx.fillText(`HI ${String(this.best).padStart(4, '0')}`, W - 8, 8);

    // Outer pixel border
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(OX - 1, OY - 1, COLS * CELL + 2, ROWS * CELL + 2);

    // Food (blinking diamond pixel berry)
    const blink = this.pulse < 45;
    if (blink) {
      const fx = OX + this.food.x * CELL;
      const fy = OY + this.food.y * CELL;
      ctx.fillStyle = ink;
      ctx.fillRect(fx + 2, fy + 1, 4, 6);
      ctx.fillRect(fx + 1, fy + 2, 6, 4);
      ctx.fillStyle = highlight;
      ctx.fillRect(fx + 2, fy + 2, 2, 2);
    }

    // Bonus star
    if (this.bonus && (this.bonusTimer > 60 || Math.floor(this.tick / 5) % 2 === 0)) {
      const bx = OX + this.bonus.x * CELL;
      const by = OY + this.bonus.y * CELL;
      ctx.fillStyle = ink;
      ctx.fillRect(bx + 3, by, 2, 8);
      ctx.fillRect(bx, by + 3, 8, 2);
      ctx.fillRect(bx + 2, by + 2, 4, 4);
      ctx.fillStyle = bg;
      ctx.fillRect(bx + 3, by + 3, 2, 2);
    }

    // Snake segments
    for (let i = this.snake.length - 1; i >= 0; i--) {
      const seg = this.snake[i];
      const sx = OX + seg.x * CELL;
      const sy = OY + seg.y * CELL;
      if (i === 0) {
        ctx.fillStyle = ink;
        ctx.fillRect(sx, sy, CELL, CELL);
        // Eyes
        ctx.fillStyle = highlight;
        if (this.dir === 0) {
          ctx.fillRect(sx + 5, sy + 1, 2, 2);
          ctx.fillRect(sx + 5, sy + 5, 2, 2);
        } else if (this.dir === 2) {
          ctx.fillRect(sx + 1, sy + 1, 2, 2);
          ctx.fillRect(sx + 1, sy + 5, 2, 2);
        } else if (this.dir === 1) {
          ctx.fillRect(sx + 1, sy + 5, 2, 2);
          ctx.fillRect(sx + 5, sy + 5, 2, 2);
        } else {
          ctx.fillRect(sx + 1, sy + 1, 2, 2);
          ctx.fillRect(sx + 5, sy + 1, 2, 2);
        }
      } else {
        ctx.fillStyle = i % 2 === 0 ? ink : inkMid;
        ctx.fillRect(sx + 1, sy + 1, CELL - 2, CELL - 2);
      }
    }

    // Title overlay
    if (this.mode === 'title') {
      ctx.fillStyle = 'rgba(27, 40, 17, 0.88)';
      ctx.fillRect(28, 42, 184, 78);
      ctx.strokeStyle = highlight;
      ctx.lineWidth = 2;
      ctx.strokeRect(32, 46, 176, 70);

      ctx.fillStyle = highlight;
      ctx.textAlign = 'center';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('PIXEL SNAKE', W / 2, 66);
      ctx.font = '8px monospace';
      ctx.fillStyle = bg;
      ctx.fillText('BUILT-IN DEMO CART', W / 2, 81);
      if (Math.floor(this.tick / 20) % 2 === 0) {
        ctx.fillStyle = highlight;
        ctx.font = 'bold 9px monospace';
        ctx.fillText('PRESS START OR [A]', W / 2, 98);
      }
      ctx.font = '7px monospace';
      ctx.fillStyle = bgGrid;
      ctx.fillText('OR DROP A .GBA / .ZIP ROM', W / 2, 110);
    }

    if (this.mode === 'gameover') {
      ctx.fillStyle = 'rgba(27, 40, 17, 0.9)';
      ctx.fillRect(42, 48, 156, 66);
      ctx.strokeStyle = highlight;
      ctx.lineWidth = 2;
      ctx.strokeRect(46, 52, 148, 58);

      ctx.fillStyle = highlight;
      ctx.textAlign = 'center';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('GAME OVER', W / 2, 70);
      ctx.font = '9px monospace';
      ctx.fillText(`SCORE: ${this.score}`, W / 2, 86);
      ctx.font = '8px monospace';
      ctx.fillText('START / [A] TO RETRY', W / 2, 100);
    }
  }

  serialize(): DemoSnapshot {
    return {
      mode: this.mode,
      snake: this.snake.map((p) => ({ x: p.x, y: p.y })),
      dir: this.dir,
      nextDir: this.nextDir,
      food: { ...this.food },
      bonus: this.bonus ? { ...this.bonus } : null,
      bonusTimer: this.bonusTimer,
      score: this.score,
      best: this.best,
      level: this.level,
      tick: this.tick,
      moveAccum: this.moveAccum,
      rngState: this.rngState,
      pulse: this.pulse,
    };
  }

  deserialize(snap: DemoSnapshot): void {
    this.mode = snap.mode;
    this.snake = snap.snake.map((p) => ({ x: p.x, y: p.y }));
    this.dir = snap.dir;
    this.nextDir = snap.nextDir;
    this.food = { ...snap.food };
    this.bonus = snap.bonus ? { ...snap.bonus } : null;
    this.bonusTimer = snap.bonusTimer;
    this.score = snap.score;
    this.best = Math.max(this.best, snap.best);
    this.level = snap.level;
    this.tick = snap.tick;
    this.moveAccum = snap.moveAccum;
    this.rngState = snap.rngState;
    this.pulse = snap.pulse;
    this.buttons = 0;
  }
}
