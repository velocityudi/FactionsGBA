import { Gba } from '@gba-kit/gba-emulator';
import { unzipSync } from 'fflate';
import type { ActiveCoreKind, EngineTelemetry, RomHeaderInfo } from '../types';
import { DemoSnakeCart, type DemoSnapshot } from './demo-cart';

const GBA_WIDTH = 240;
const GBA_HEIGHT = 160;
const FRAME_MS = 1000 / 59.7275; // authentic GBA refresh rate
const REWIND_CAPACITY = 60; // ~30 seconds of live rewind at 0.5s intervals
const REWIND_EVERY_FRAMES = 30;

/**
 * Parse authentic Game Boy Advance ROM header bytes (0xA0..0xB2)
 * and detect embedded SDK battery save type strings.
 */
export function parseGbaHeader(bytes: Uint8Array): RomHeaderInfo {
  const decoder = new TextDecoder('ascii');
  const clean = (s: string) => s.replace(/[^\x20-\x7E]/g, '').trim();

  const title = bytes.length >= 0xac ? clean(decoder.decode(bytes.subarray(0xa0, 0xac))) : 'UNTITLED GBA';
  const gameCode = bytes.length >= 0xb0 ? clean(decoder.decode(bytes.subarray(0xac, 0xb0))) : '----';
  const makerCode = bytes.length >= 0xb2 ? clean(decoder.decode(bytes.subarray(0xb0, 0xb2))) : '--';
  const version = bytes.length >= 0xbd ? bytes[0xbc] : 0;

  // Validate classic Nintendo logo fixed magic bytes at 0x04..0x07 (24 FF AE 51)
  const validLogo =
    bytes.length > 0xc0 &&
    bytes[0x04] === 0x24 &&
    bytes[0x05] === 0xff &&
    bytes[0x06] === 0xae &&
    bytes[0x07] === 0x51;

  // Detect save chip string in ROM (EEPROM_V, SRAM_V, FLASH_V, FLASH512_V, FLASH1M_V)
  const saveType = detectSaveTypeString(bytes);

  return {
    title: title || 'UNKNOWN GBA ROM',
    gameCode: gameCode || 'GBA?',
    makerCode: makerCode || '00',
    version,
    sizeBytes: bytes.length,
    saveType,
    validLogo,
  };
}

function detectSaveTypeString(bytes: Uint8Array): string {
  const sample = new TextDecoder('latin1').decode(bytes);
  if (/FLASH1M_V\d{3}/.test(sample)) return 'FLASH 1M';
  if (/FLASH512_V\d{3}/.test(sample)) return 'FLASH 512K';
  if (/FLASH_V\d{3}/.test(sample)) return 'FLASH 512K';
  if (/SRAM_V\d{3}/.test(sample) || /SRAM_F_V\d{3}/.test(sample)) return 'SRAM 32K';
  if (/EEPROM_V\d{3}/.test(sample)) return 'EEPROM';
  return 'NONE';
}

export async function hashRomBytes(bytes: Uint8Array): Promise<string> {
  const slice = bytes.length > 0x200000 ? bytes.subarray(0, 0x200000) : bytes;
  const copy = new Uint8Array(slice.length);
  copy.set(slice);
  if (crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback FNV-1a
  let h = 0x811c9dc5;
  for (let i = 0; i < copy.length; i += 7) {
    h ^= copy[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Accepts strictly `.gba` or `.zip` containing a `.gba` ROM.
 * Throws a clear message if the user tries to load another console (GB/GBC/NES/SNES/etc.).
 */
export async function extractGbaRom(file: File): Promise<{ bytes: Uint8Array; fileName: string }> {
  const lower = file.name.toLowerCase();
  if (/\.(gb|gbc|nes|sfc|smc|n64|z64|v64|nds|sms|gg|md|bin)$/.test(lower)) {
    throw new Error('GBA ONLY: Load a .gba or zipped .gba ROM.');
  }

  const raw = new Uint8Array(await file.arrayBuffer());

  if (lower.endsWith('.gba')) {
    if (raw.length < 0xc0) throw new Error('Invalid .gba ROM (file too small).');
    return { bytes: raw, fileName: file.name };
  }

  if (lower.endsWith('.zip')) {
    const entries = unzipSync(raw);
    const gbaKey = Object.keys(entries).find((k) => k.toLowerCase().endsWith('.gba'));
    if (!gbaKey) {
      throw new Error('No .gba file found inside ZIP archive.');
    }
    const gbaBytes = entries[gbaKey];
    if (gbaBytes.length < 0xc0) throw new Error('Invalid .gba ROM inside ZIP.');
    return { bytes: gbaBytes, fileName: gbaKey.split('/').pop() || file.name };
  }

  throw new Error('Unsupported format. POCKET·GBA accepts .gba or .zip only.');
}

/**
 * Unified Game Boy Advance Engine wrapping @gba-kit/gba-emulator (HLE BIOS, real CPU/PPU/APU)
 * plus the built-in Pixel Snake Demo Cartridge.
 */
export class GbaEngine {
  private gba: Gba = new Gba();
  private demo = new DemoSnakeCart();
  private coreKind: ActiveCoreKind = 'demo';
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private imageData = new ImageData(GBA_WIDTH, GBA_HEIGHT);

  private rafId = 0;
  private lastTs = 0;
  private accumMs = 0;

  private running = false;
  private paused = false;
  private speedMultiplier = 1;
  private turboHold = false;
  private rewindHold = false;
  private rewindEnabled = true;
  private frameSkip = 1;
  private autoMuteFF = true;

  private romId = 'demo-snake';
  private romTitle = 'PIXEL SNAKE';
  private romCode = 'DEMO';
  private saveType = 'NONE';
  private frameCount = 0;

  // Rewind ring buffer
  private rewindBuf: unknown[] = [];
  private rewindTick = 0;

  // FPS telemetry
  private fpsFrames = 0;
  private fpsLastTs = 0;
  private currentFps = 0;
  private gamepadName: string | null = null;

  // Audio output (GBA APU → ScriptProcessor → GainNode)
  private audioCtx: AudioContext | null = null;
  private audioNode: ScriptProcessorNode | null = null;
  private gainNode: GainNode | null = null;
  private muted = false;
  private volume = 70; // 0..100

  // Telemetry callback
  onTelemetry: ((t: EngineTelemetry) => void) | null = null;
  onBatteryDirty: ((romId: string, bytes: Uint8Array) => void) | null = null;
  private lastTelemetryTs = 0;
  private lastBackupCheck = 0;
  private lastBackupSig = 0;

  // Track gamepad state so we only dispatch press/release edges
  private lastGpButtons = 0;

  attachCanvas(canvas: HTMLCanvasElement): void {
    canvas.width = GBA_WIDTH;
    canvas.height = GBA_HEIGHT;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (this.ctx) {
      this.ctx.imageSmoothingEnabled = false;
    }
    this.paint();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.lastTs = performance.now();
    this.fpsLastTs = this.lastTs;
    this.accumMs = 0;
    this.rafId = requestAnimationFrame(this.loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  get activeRomId(): string {
    return this.romId;
  }

  get activeCoreKind(): ActiveCoreKind {
    return this.coreKind;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get effectiveSpeed(): number {
    if (this.turboHold) {
      return Math.max(2, this.speedMultiplier > 1 ? this.speedMultiplier : 3);
    }
    return this.speedMultiplier;
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.syncAudioGain();
    this.emitTelemetry(true);
  }

  togglePause(): boolean {
    this.setPaused(!this.paused);
    return this.paused;
  }

  setSpeed(mult: number): void {
    this.speedMultiplier = mult;
    this.syncAudioGain();
    this.emitTelemetry(true);
  }

  setTurboHold(active: boolean): void {
    if (this.turboHold === active) return;
    this.turboHold = active;
    this.syncAudioGain();
    this.emitTelemetry(true);
  }

  setRewindHold(active: boolean): void {
    if (this.rewindHold === active) return;
    this.rewindHold = active;
    this.syncAudioGain();
    this.emitTelemetry(true);
  }

  setOptions(opts: {
    frameSkip?: number;
    autoMuteFF?: boolean;
    rewindEnabled?: boolean;
    muted?: boolean;
    volume?: number;
  }): void {
    if (opts.frameSkip !== undefined) this.frameSkip = opts.frameSkip;
    if (opts.autoMuteFF !== undefined) this.autoMuteFF = opts.autoMuteFF;
    if (opts.rewindEnabled !== undefined) {
      this.rewindEnabled = opts.rewindEnabled;
      if (!this.rewindEnabled) this.rewindBuf = [];
    }
    if (opts.muted !== undefined) this.muted = opts.muted;
    if (opts.volume !== undefined) this.volume = Math.max(0, Math.min(100, opts.volume));
    this.demo.setAudio(this.muted || this.shouldAutoMute(), this.volume);
    this.syncAudioGain();
    this.emitTelemetry(true);
  }

  /** Unlock Web Audio on first user interaction */
  ensureAudio(): void {
    if (!this.audioCtx) {
      try {
        this.audioCtx = new AudioContext({ sampleRate: 32768 });
        this.gainNode = this.audioCtx.createGain();
        this.audioNode = this.audioCtx.createScriptProcessor(2048, 0, 2);
        this.audioNode.onaudioprocess = (ev) => {
          const left = ev.outputBuffer.getChannelData(0);
          const right = ev.outputBuffer.getChannelData(1);
          if (this.coreKind !== 'gba' || this.paused || this.rewindHold) {
            left.fill(0);
            right.fill(0);
            return;
          }
          const interleaved = new Float32Array(left.length * 2);
          this.gba.apu.readSamples(interleaved);
          for (let i = 0; i < left.length; i++) {
            left[i] = interleaved[i * 2];
            right[i] = interleaved[i * 2 + 1];
          }
        };
        this.audioNode.connect(this.gainNode);
        this.gainNode.connect(this.audioCtx.destination);
      } catch {
        return;
      }
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    this.syncAudioGain();
  }

  private shouldAutoMute(): boolean {
    return this.autoMuteFF && (this.effectiveSpeed > 1.2 || this.rewindHold);
  }

  private syncAudioGain(): void {
    if (this.gainNode && this.audioCtx) {
      const target =
        this.muted || this.paused || this.shouldAutoMute() || this.coreKind !== 'gba'
          ? 0
          : this.volume / 100;
      this.gainNode.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.015);
    }
    this.demo.setAudio(this.muted || this.shouldAutoMute(), this.volume);
  }

  // ─── Cartridge Loading ─────────────────────────────────────────────────
  loadDemo(): void {
    this.coreKind = 'demo';
    this.romId = 'demo-snake';
    this.romTitle = 'PIXEL SNAKE';
    this.romCode = 'DEMO';
    this.saveType = 'NONE';
    this.frameCount = 0;
    this.rewindBuf = [];
    this.rewindTick = 0;
    this.demo.reset();
    this.paused = false;
    this.syncAudioGain();
    this.paint();
    this.emitTelemetry(true);
  }

  loadGbaRom(
    bytes: Uint8Array,
    meta: { id: string; title: string; gameCode: string; saveType: string },
    existingSave?: Uint8Array | null
  ): void {
    this.coreKind = 'gba';
    this.romId = meta.id;
    this.romTitle = meta.title;
    this.romCode = meta.gameCode;
    this.saveType = meta.saveType;
    this.frameCount = 0;
    this.rewindBuf = [];
    this.rewindTick = 0;
    this.lastBackupSig = 0;

    this.gba.reset();
    this.gba.loadRom(bytes);

    if (existingSave && existingSave.length > 0 && this.gba.bus.save.type !== null) {
      try {
        this.gba.bus.writeBackup(existingSave);
      } catch {
        // ignore mismatched save size
      }
    }

    this.paused = false;
    this.ensureAudio();
    this.syncAudioGain();
    // Run 1 initial frame so framebuffer isn't blank
    this.gba.runFrame();
    this.paint();
    this.emitTelemetry(true);
  }

  resetCart(): void {
    this.rewindBuf = [];
    this.rewindTick = 0;
    if (this.coreKind === 'demo') {
      this.demo.reset();
    } else {
      this.gba.reset();
      this.gba.runFrame();
    }
    this.paused = false;
    this.paint();
    this.emitTelemetry(true);
  }

  stepOneFrame(): void {
    this.paused = true;
    this.stepSimulation();
    this.paint();
    this.emitTelemetry(true);
  }

  // ─── Input ─────────────────────────────────────────────────────────────
  pressButton(bit: number): void {
    if (this.coreKind === 'demo') {
      this.demo.press(bit);
    } else {
      this.gba.input.press(bit);
    }
  }

  releaseButton(bit: number): void {
    if (this.coreKind === 'demo') {
      this.demo.release(bit);
    } else {
      this.gba.input.release(bit);
    }
  }

  releaseAllButtons(): void {
    this.demo.clearButtons();
    this.gba.input.setButtons(0);
  }

  // ─── Save States & Battery Backup ──────────────────────────────────────
  captureThumbnail(): string {
    if (!this.canvas) return '';
    const thumb = document.createElement('canvas');
    thumb.width = 120;
    thumb.height = 80;
    const tctx = thumb.getContext('2d');
    if (!tctx) return '';
    tctx.imageSmoothingEnabled = false;
    tctx.drawImage(this.canvas, 0, 0, 120, 80);
    return thumb.toDataURL('image/png');
  }

  captureScreenshotBlob(): Promise<Blob | null> {
    if (!this.canvas) return Promise.resolve(null);
    const out = document.createElement('canvas');
    out.width = GBA_WIDTH * 3;
    out.height = GBA_HEIGHT * 3;
    const octx = out.getContext('2d');
    if (!octx) return Promise.resolve(null);
    octx.imageSmoothingEnabled = false;
    octx.drawImage(this.canvas, 0, 0, out.width, out.height);
    return new Promise((resolve) => out.toBlob((b) => resolve(b), 'image/png'));
  }

  createSaveState(): { data: unknown; thumbnailDataUrl: string } {
    const thumbnailDataUrl = this.captureThumbnail();
    if (this.coreKind === 'demo') {
      return { data: this.demo.serialize(), thumbnailDataUrl };
    }
    const snap = this.gba.serialize();
    (snap as unknown as Record<string, unknown>).cpu = this.gba.armCpu.serialize();
    return { data: snap, thumbnailDataUrl };
  }

  restoreSaveState(data: unknown): void {
    if (this.coreKind === 'demo') {
      this.demo.deserialize(data as DemoSnapshot);
    } else {
      this.gba.deserialize(data as ReturnType<Gba['serialize']>);
      this.gba.input.setButtons(0);
    }
    this.paint();
    this.emitTelemetry(true);
  }

  readBatterySave(): Uint8Array | null {
    if (this.coreKind !== 'gba') return null;
    try {
      return this.gba.bus.readBackup();
    } catch {
      return null;
    }
  }

  writeBatterySave(bytes: Uint8Array): boolean {
    if (this.coreKind !== 'gba') return false;
    if (!this.gba.bus.save.type) return false;
    try {
      this.gba.bus.writeBackup(bytes);
      return true;
    } catch {
      return false;
    }
  }

  // ─── Internal Emulation Loop ───────────────────────────────────────────
  private loop = (ts: number): void => {
    if (!this.running) return;
    const dt = Math.min(80, ts - this.lastTs);
    this.lastTs = ts;

    this.pollGamepad();

    if (!this.paused) {
      if (this.rewindHold && this.rewindEnabled && this.rewindBuf.length > 0) {
        // Rewind smoothly backwards through ring buffer
        const snap = this.rewindBuf.pop();
        if (snap) {
          this.restoreSaveStateQuiet(snap);
        }
        this.fpsFrames++;
      } else {
        const speed = this.effectiveSpeed;
        if (speed < 1) {
          // Slow motion (0.5x)
          this.accumMs += dt * speed;
          if (this.accumMs >= FRAME_MS) {
            this.accumMs -= FRAME_MS;
            this.stepSimulation();
            this.paint();
            this.fpsFrames++;
          }
        } else {
          this.accumMs += dt;
          const baseFrames = Math.floor(this.accumMs / FRAME_MS);
          if (baseFrames > 0) {
            this.accumMs -= baseFrames * FRAME_MS;
            const totalFrames = Math.min(16, Math.round(baseFrames * speed));
            const skip = speed > 1.2 ? Math.max(0, this.frameSkip) : 0;
            for (let i = 0; i < totalFrames; i++) {
              this.stepSimulation();
              if (this.rewindEnabled && ++this.rewindTick >= REWIND_EVERY_FRAMES) {
                this.rewindTick = 0;
                this.pushRewindSnapshot();
              }
              if (skip === 0 || i === totalFrames - 1 || i % (skip + 1) === 0) {
                if (i === totalFrames - 1) this.paint();
              }
            }
            this.fpsFrames += totalFrames;
          }
        }
      }
    }

    // Periodic battery save dirty check (~every 3s for real GBA ROMs)
    if (this.coreKind === 'gba' && ts - this.lastBackupCheck > 3000) {
      this.lastBackupCheck = ts;
      const backup = this.readBatterySave();
      if (backup && backup.length > 0) {
        let sig = 0;
        for (let i = 0; i < backup.length; i += Math.max(1, Math.floor(backup.length / 256))) {
          sig = ((sig << 5) - sig + backup[i]) | 0;
        }
        if (sig !== this.lastBackupSig) {
          this.lastBackupSig = sig;
          this.onBatteryDirty?.(this.romId, backup);
        }
      }
    }

    // FPS measurement
    if (ts - this.fpsLastTs >= 500) {
      this.currentFps = Math.round((this.fpsFrames * 1000) / (ts - this.fpsLastTs));
      this.fpsFrames = 0;
      this.fpsLastTs = ts;
    }

    if (ts - this.lastTelemetryTs >= 180) {
      this.emitTelemetry(false, ts);
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private stepSimulation(): void {
    this.frameCount++;
    if (this.coreKind === 'demo') {
      this.demo.stepFrame();
    } else {
      this.gba.runFrame();
    }
  }

  private pushRewindSnapshot(): void {
    // Keep snapshots lightweight
    try {
      let snap: unknown;
      if (this.coreKind === 'demo') {
        snap = this.demo.serialize();
      } else {
        const s = this.gba.serialize();
        (s as unknown as Record<string, unknown>).cpu = this.gba.armCpu.serialize();
        snap = s;
      }
      this.rewindBuf.push(snap);
      if (this.rewindBuf.length > REWIND_CAPACITY) {
        this.rewindBuf.shift();
      }
    } catch {
      // ignore snapshot failure
    }
  }

  private restoreSaveStateQuiet(data: unknown): void {
    if (this.coreKind === 'demo') {
      this.demo.deserialize(data as DemoSnapshot);
    } else {
      this.gba.deserialize(data as ReturnType<Gba['serialize']>);
    }
    this.paint();
  }

  private paint(): void {
    if (!this.ctx) return;
    if (this.coreKind === 'demo') {
      this.demo.render(this.ctx);
      return;
    }
    const fb = this.gba.ppu.getFramebuffer();
    const out = this.imageData.data;
    for (let i = 0; i < GBA_WIDTH * GBA_HEIGHT; i++) {
      const abgr = fb[i];
      const o = i * 4;
      out[o] = abgr & 0xff;
      out[o + 1] = (abgr >> 8) & 0xff;
      out[o + 2] = (abgr >> 16) & 0xff;
      out[o + 3] = 255;
    }
    this.ctx.putImageData(this.imageData, 0, 0);
  }

  private pollGamepad(): void {
    const pads = navigator.getGamepads?.() ?? [];
    const gp = pads.find((p): p is Gamepad => !!p && p.connected);
    if (!gp) {
      if (this.gamepadName !== null) {
        this.gamepadName = null;
        this.emitTelemetry(true);
      }
      return;
    }
    if (this.gamepadName !== gp.id) {
      this.gamepadName = gp.id;
      this.emitTelemetry(true);
    }
    let mask = 0;
    const b = gp.buttons;
    const ax0 = gp.axes[0] ?? 0;
    const ax1 = gp.axes[1] ?? 0;
    if (b[0]?.pressed) mask |= 1 << 0; // A
    if (b[1]?.pressed || b[2]?.pressed) mask |= 1 << 1; // B
    if (b[8]?.pressed) mask |= 1 << 2; // Select
    if (b[9]?.pressed) mask |= 1 << 3; // Start
    if (b[15]?.pressed || ax0 > 0.45) mask |= 1 << 4; // Right
    if (b[14]?.pressed || ax0 < -0.45) mask |= 1 << 5; // Left
    if (b[12]?.pressed || ax1 < -0.45) mask |= 1 << 6; // Up
    if (b[13]?.pressed || ax1 > 0.45) mask |= 1 << 7; // Down
    if (b[5]?.pressed) mask |= 1 << 8; // R
    if (b[4]?.pressed) mask |= 1 << 9; // L

    // Trigger R2/L2 for fast forward / rewind
    this.setTurboHold(Boolean(b[7]?.pressed));
    this.setRewindHold(Boolean(b[6]?.pressed));

    const changed = mask ^ this.lastGpButtons;
    if (changed !== 0) {
      for (let bit = 0; bit <= 9; bit++) {
        if (changed & (1 << bit)) {
          if (mask & (1 << bit)) this.pressButton(bit);
          else this.releaseButton(bit);
        }
      }
      this.lastGpButtons = mask;
    }
  }

  private emitTelemetry(force: boolean, ts = performance.now()): void {
    if (!this.onTelemetry) return;
    if (!force && ts - this.lastTelemetryTs < 180) return;
    this.lastTelemetryTs = ts;
    this.onTelemetry({
      fps: this.currentFps,
      speed: this.effectiveSpeed,
      fastForwarding: this.effectiveSpeed > 1.05,
      rewinding: this.rewindHold,
      paused: this.paused,
      muted: this.muted || this.shouldAutoMute(),
      frameCount: this.frameCount,
      rewindFrames: this.rewindBuf.length,
      rewindCapacity: REWIND_CAPACITY,
      romTitle: this.romTitle,
      romCode: this.romCode,
      coreKind: this.coreKind,
      saveType: this.saveType,
      gamepadName: this.gamepadName,
    });
  }
}
