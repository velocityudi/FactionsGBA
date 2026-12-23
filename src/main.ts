import './styles/tokens.css';
import './styles/animations.css';
import './styles/app.css';

import {
  extractGbaRom,
  GbaEngine,
  hashRomBytes,
  parseGbaHeader,
} from './core/gba-engine';
import { ICONS, renderLiquidHeartSvg } from './core/icons';
import {
  deleteRom,
  deleteSaveStateRecord,
  DEMO_ROM_ENTRY,
  getRomBinary,
  getSaveState,
  listRomMeta,
  listSaveStates,
  loadBatteryBackup,
  loadSettings,
  putRomBinary,
  putRomMeta,
  putSaveState,
  saveBatteryBackup,
  saveSettings,
  wipeAllData,
} from './core/storage';
import {
  attachHoldToConfirm,
  attachMagneticButton,
  attachVelocityTilt,
  openOriginMenu,
  runButtonProgress,
  setToggleSquash,
  TabPillGlide,
  triggerLiquidHeart,
  triggerSkeletonHandoff,
  wireSearchExpand,
} from './ui/animations';
import {
  DEFAULT_KEY_BINDINGS,
  GBA_BTN,
  type EmulatorSettings,
  type EngineTelemetry,
  type KeyBindings,
  type LibraryFilter,
  type RomLibraryEntry,
  type SaveStateMetaItem,
  type ScaleMode,
  type ScreenFilter,
  type TabId,
  type ThemeId,
} from './types';

// ─── Constants ──────────────────────────────────────────────────────────
const SPEEDS = [0.5, 1, 1.5, 2, 3, 4, 8];

const THEMES: { id: ThemeId; name: string; bg: string; ink: string }[] = [
  { id: 'classic', name: 'CLASSIC', bg: '#d9ded2', ink: '#1b2117' },
  { id: 'dark', name: 'DARK', bg: '#161a14', ink: '#d9e0d1' },
  { id: 'pea', name: 'PEA', bg: '#aec093', ink: '#1b2810' },
  { id: 'paper', name: 'PAPER', bg: '#eeebe4', ink: '#161614' },
  { id: 'amber', name: 'AMBER', bg: '#140f08', ink: '#f3ab32' },
  { id: 'backlight', name: 'WATCH', bg: '#88cfc3', ink: '#0c2625' },
  { id: 'terminal', name: 'TERM', bg: '#0b120b', ink: '#57ef67' },
  { id: 'ice', name: 'ICE', bg: '#dbe6ec', ink: '#13232f' },
];

const FILTERS: { id: ScreenFilter; name: string }[] = [
  { id: 'natural', name: 'NATURAL' },
  { id: 'gba-lcd', name: 'GBA LCD' },
  { id: 'sage', name: 'SAGE' },
  { id: 'paper', name: 'PAPER' },
  { id: 'contrast', name: 'PUNCH' },
];

const SCALES: { id: ScaleMode; name: string }[] = [
  { id: 'fit', name: 'FIT' },
  { id: 'integer', name: 'PIXEL' },
  { id: 'fill', name: 'STRETCH' },
];

const KEY_LABELS: Record<keyof KeyBindings, string> = {
  Up: 'UP',
  Down: 'DOWN',
  Left: 'LEFT',
  Right: 'RIGHT',
  A: 'A',
  B: 'B',
  L: 'L',
  R: 'R',
  Start: 'START',
  Select: 'SELECT',
  FastForward: 'FAST FWD',
  Rewind: 'REWIND',
  QuickSave: 'Q-SAVE',
  QuickLoad: 'Q-LOAD',
  Pause: 'PAUSE',
};

// ─── State ──────────────────────────────────────────────────────────────
let settings: EmulatorSettings = loadSettings();
const engine = new GbaEngine();
let romList: RomLibraryEntry[] = [];
let saveStates: SaveStateMetaItem[] = [];
let activeTab: TabId = 'play';
let libFilter: LibraryFilter = 'all';
let libQuery = '';
let listeningKey: keyof KeyBindings | null = null;
let renameTargetId: string | null = null;
let osdTimer = 0;

let navPill!: TabPillGlide;
let speedPill!: TabPillGlide;
let libFilterPill!: TabPillGlide;

// ─── Helpers ────────────────────────────────────────────────────────────
function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)
  );
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatKeyCode(code: string): string {
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^Arrow/, '')
    .replace('ShiftRight', 'R-SHF')
    .replace('ShiftLeft', 'L-SHF')
    .replace('Backspace', 'BKSP')
    .replace('Space', 'SPACE')
    .replace('Enter', 'ENTER')
    .replace('Tab', 'TAB')
    .toUpperCase();
}

function formatTimeAgo(ts: number): string {
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return 'JUST NOW';
  if (diff < 3600) return `${Math.floor(diff / 60)}M AGO`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}H AGO`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function toast(msg: string, isError = false): void {
  const host = $('toast-host');
  const el = document.createElement('div');
  el.className = `lcd-toast${isError ? ' is-error' : ''}`;
  el.textContent = msg;
  host.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 220ms ease';
    window.setTimeout(() => el.remove(), 240);
  }, isError ? 3200 : 2100);
}

function flashOsd(text: string): void {
  const osd = $('screen-osd');
  osd.textContent = text;
  osd.classList.add('is-visible');
  window.clearTimeout(osdTimer);
  osdTimer = window.setTimeout(() => osd.classList.remove('is-visible'), 1100);
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ─── Build Shell HTML ───────────────────────────────────────────────────
function buildApp(): void {
  const app = $('app');
  app.innerHTML = `
    <div class="shell">
      <!-- SmarterPhone Top Status Bar -->
      <header class="status-bar" id="status-bar">
        <div class="status-bar__brand">
          <div class="brand-mark" aria-hidden="true">${ICONS.cartridge}</div>
          <div>
            <h1 class="brand-title">POCKET·GBA</h1>
            <div class="brand-sub">GAME BOY ADVANCE ONLY · 32-BIT LCD</div>
          </div>
        </div>
        <div class="status-bar__meta" id="status-stats">
          <span class="status-chip" id="chip-core"><span class="status-chip__dot"></span><span id="chip-core-text">DEMO</span></span>
          <span class="status-chip" id="chip-speed">1X</span>
          <span class="status-chip" id="chip-fps">60 FPS</span>
          <span class="status-chip is-hidden" id="chip-pad">${ICONS.gamepad} PAD</span>
          <time class="status-clock" id="status-clock">00:00</time>
        </div>
      </header>

      <!-- Primary Tab Navigation (Tab Pill Glide) -->
      <nav class="pill-track nav-tabs" id="nav-tabs" aria-label="Main navigation">
        <button class="pill-item is-active" data-tab="play" id="tab-btn-play">${ICONS.play}<span>PLAY</span></button>
        <button class="pill-item" data-tab="library" id="tab-btn-library">${ICONS.library}<span>LIBRARY</span></button>
        <button class="pill-item" data-tab="saves" id="tab-btn-saves">${ICONS.save}<span>SAVES</span></button>
        <button class="pill-item" data-tab="settings" id="tab-btn-settings">${ICONS.settings}<span>SETTINGS</span></button>
      </nav>

      <!-- Hidden File Inputs -->
      <input type="file" id="rom-file-input" accept=".gba,.zip" class="is-hidden" />
      <input type="file" id="sav-file-input" accept=".sav,.srm" class="is-hidden" />

      <!-- ═══ PLAY VIEW ═══ -->
      <section class="view-panel is-active" id="view-play" aria-label="GBA Player">
        <div class="cart-bar">
          <div class="cart-bar__info">
            <div class="cart-icon" aria-hidden="true">${ICONS.cartridge}</div>
            <div style="min-width:0;">
              <div class="cart-title-row">
                <span class="cart-title" id="active-cart-title">PIXEL SNAKE</span>
                <span class="tag tag--solid" id="active-cart-badge">DEMO CART</span>
                <span class="tag" id="active-cart-code">DEMO</span>
              </div>
              <div class="cart-meta" id="active-cart-meta">READY · DROP ANY .GBA OR .ZIP ROM</div>
            </div>
          </div>
          <div class="cart-bar__actions">
            <button class="liquid-heart is-filled" id="active-heart-btn" title="Favorite game" aria-label="Toggle favorite" aria-pressed="true">
              ${renderLiquidHeartSvg('active')}
            </button>
            <button class="icon-btn" id="active-menu-btn" title="Cartridge menu" aria-label="Open cartridge menu">
              ${ICONS.more}
            </button>
          </div>
        </div>

        <!-- Screen Bezel with Skeleton Handoff -->
        <div class="screen-deck" id="screen-deck">
          <div class="screen-deck__top">
            <span class="power-indicator">
              <span class="power-led" id="power-led"></span>
              <span id="power-label">POWER ON</span>
            </span>
            <span>240×160 · GBA</span>
          </div>

          <div class="viewport-wrap skeleton-stage" id="viewport-wrap">
            <div class="skeleton-stage__real" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;">
              <canvas id="gba-canvas" width="240" height="160"></canvas>
            </div>
            <div class="skeleton-stage__shimmer" aria-hidden="true"></div>
            <div class="screen-overlay-grid is-on" id="overlay-grid" aria-hidden="true"></div>
            <div class="screen-overlay-scan" id="overlay-scan" aria-hidden="true"></div>
            <div class="screen-osd" id="screen-osd" aria-live="polite"></div>
            <div class="drop-overlay" id="drop-overlay">
              ${ICONS.upload}
              <span>DROP .GBA / .ZIP ROM</span>
              <span style="font-size:9px;opacity:0.7;">GAME BOY ADVANCE ONLY</span>
            </div>
          </div>

          <div class="screen-deck__bottom">
            <span id="bezel-status">SMARTERPHONE LCD · CLASSIC</span>
            <span id="bezel-audio">AUDIO ON</span>
          </div>
        </div>

        <!-- Speed & Transport Strip -->
        <div class="lcd-card controls-strip">
          <div class="speed-row">
            <span class="speed-label">${ICONS.ff} SPEED</span>
            <div class="pill-track speed-track" id="speed-track" role="radiogroup" aria-label="Emulation speed">
              ${SPEEDS.map(
                (s) =>
                  `<button class="pill-item${s === settings.speedMultiplier ? ' is-active' : ''}" data-speed="${s}" id="speed-btn-${String(s).replace('.', '_')}">${s}×</button>`
              ).join('')}
            </div>
          </div>

          <div class="transport-row">
            <div class="transport-group">
              <button class="retro-btn" id="btn-pause" title="Pause / Resume (P)">${ICONS.pause}<span>PAUSE</span></button>
              <button class="retro-btn retro-btn--sm" id="btn-step" title="Step 1 Frame">${ICONS.step}<span>STEP</span></button>
              <button class="retro-btn retro-btn--sm" id="btn-rewind" title="Hold to Rewind (Backspace)">${ICONS.rewind}<span>REW</span></button>
              <button class="retro-btn retro-btn--sm" id="btn-ff-hold" title="Hold for Turbo (Tab)">${ICONS.ff}<span>TURBO</span></button>
            </div>
            <div class="transport-group">
              <div class="rewind-meter" title="Rewind buffer">
                <span>BUF</span>
                <div class="rewind-meter__bar"><div class="rewind-meter__fill" id="rewind-fill"></div></div>
              </div>
              <button class="prog-btn" id="btn-quick-save" title="Quick Save State (F5)">
                <span class="prog-btn__bar"></span>
                <span class="prog-btn__pct">0%</span>
                <span class="prog-btn__content">${ICONS.save}<span>SAVE</span></span>
              </button>
              <button class="retro-btn retro-btn--sm" id="btn-quick-load" title="Quick Load Latest State (F8)">${ICONS.load}<span>LOAD</span></button>
              <button class="icon-btn" id="btn-shot" title="Screenshot PNG" aria-label="Save screenshot">${ICONS.camera}</button>
              <button class="icon-btn" id="btn-mute" title="Toggle Mute" aria-label="Toggle mute">${ICONS.volume}</button>
            </div>
          </div>
        </div>

        <!-- On-screen tactile retro Keypad -->
        <div class="lcd-card keypad" id="keypad-card" aria-label="On-screen GBA controller">
          <div class="keypad__shoulders">
            <button class="pad-shoulder" data-btn="L" id="pad-l">L · [A]</button>
            <button class="pad-pill" id="pad-toggle-ff" title="Toggle 2× Fast Forward">⚡ FAST FWD</button>
            <button class="pad-shoulder" data-btn="R" id="pad-r">R · [S]</button>
          </div>
          <div class="keypad__main">
            <div class="dpad">
              <div></div>
              <button class="dpad__btn" data-btn="Up" id="pad-up" aria-label="D-Pad Up">▲</button>
              <div></div>
              <button class="dpad__btn" data-btn="Left" id="pad-left" aria-label="D-Pad Left">◀</button>
              <div class="dpad__center" aria-hidden="true"></div>
              <button class="dpad__btn" data-btn="Right" id="pad-right" aria-label="D-Pad Right">▶</button>
              <div></div>
              <button class="dpad__btn" data-btn="Down" id="pad-down" aria-label="D-Pad Down">▼</button>
              <div></div>
            </div>

            <div class="pad-center">
              <div class="pad-meta-row">
                <button class="pad-pill" data-btn="Select" id="pad-select">SELECT</button>
                <button class="pad-pill" data-btn="Start" id="pad-start">START</button>
              </div>
              <div style="font-family:var(--font-lcd);font-size:13px;color:var(--ink-muted);">
                ARROWS · Z/X · A/S · TAB=FF
              </div>
            </div>

            <div class="ab-pad">
              <button class="ab-btn ab-btn--b" data-btn="B" id="pad-b">B<span>[X]</span></button>
              <button class="ab-btn ab-btn--a" data-btn="A" id="pad-a">A<span>[Z]</span></button>
            </div>
          </div>
        </div>

        <!-- Hero Load Cartridge CTA (Magnetic button + Button to Progress) -->
        <div class="lcd-card rom-banner">
          <div class="rom-banner__copy">
            <strong>LOAD YOUR OWN .GBA ROM</strong>
            <span>Runs locally in-browser via @gba-kit/gba-emulator (HLE BIOS, no BIOS dump needed). Strictly GBA only.</span>
          </div>
          <button class="prog-btn magnetic-btn" id="btn-hero-load">
            <span class="prog-btn__bar"></span>
            <span class="prog-btn__pct">0%</span>
            <span class="prog-btn__content mag-label">${ICONS.upload}<span>LOAD .GBA / .ZIP</span></span>
          </button>
        </div>
      </section>

      <!-- ═══ LIBRARY VIEW ═══ -->
      <section class="view-panel" id="view-library" aria-label="GBA ROM Library">
        <div class="lcd-card toolbar">
          <div class="toolbar__left">
            <!-- Search Expand -->
            <div class="search-expand" id="lib-search-expand">
              <button class="search-expand__btn" id="lib-search-toggle" title="Search library" aria-label="Search library">${ICONS.search}</button>
              <input class="search-expand__input" id="lib-search-input" type="search" placeholder="Search GBA games…" aria-label="Search GBA games" />
              <button class="search-expand__clear" id="lib-search-clear" title="Clear search" aria-label="Clear search">${ICONS.close}</button>
            </div>

            <!-- Filter Pills (Tab Pill Glide) -->
            <div class="pill-track lib-filter-track" id="lib-filter-track">
              <button class="pill-item is-active" data-filter="all" id="filter-all">ALL</button>
              <button class="pill-item" data-filter="favorites" id="filter-fav">FAV</button>
              <button class="pill-item" data-filter="recent" id="filter-recent">RECENT</button>
            </div>
          </div>

          <button class="prog-btn" id="btn-lib-import">
            <span class="prog-btn__bar"></span>
            <span class="prog-btn__pct">0%</span>
            <span class="prog-btn__content">${ICONS.upload}<span>IMPORT .GBA</span></span>
          </button>
        </div>

        <div class="skeleton-stage" id="lib-skeleton">
          <div class="skeleton-stage__real">
            <div class="rom-grid" id="rom-grid"></div>
          </div>
          <div class="skeleton-stage__shimmer" aria-hidden="true"></div>
        </div>
      </section>

      <!-- ═══ SAVES VIEW ═══ -->
      <section class="view-panel" id="view-saves" aria-label="Save States & Battery Saves">
        <div class="lcd-card toolbar">
          <div>
            <strong style="font-family:var(--font-pixel);font-size:11px;">SAVE STATES · <span id="saves-cart-name">PIXEL SNAKE</span></strong>
            <div style="font-family:var(--font-lcd);font-size:14px;color:var(--ink-muted);">Stored locally in IndexedDB with pixel thumbnails</div>
          </div>
          <button class="prog-btn" id="btn-create-state">
            <span class="prog-btn__bar"></span>
            <span class="prog-btn__pct">0%</span>
            <span class="prog-btn__content">${ICONS.save}<span>NEW STATE</span></span>
          </button>
        </div>

        <div class="skeleton-stage" id="saves-skeleton">
          <div class="skeleton-stage__real">
            <div class="saves-grid" id="saves-grid"></div>
          </div>
          <div class="skeleton-stage__shimmer" aria-hidden="true"></div>
        </div>

        <div class="lcd-card">
          <h2 class="section-title">${ICONS.cartridge} CARTRIDGE BATTERY SAVE (.SAV)</h2>
          <div class="rom-banner">
            <div class="rom-banner__copy">
              <strong id="sram-status-title">SAVE CHIP: NONE (DEMO)</strong>
              <span>Export or import authentic SRAM / Flash / EEPROM .sav files for real GBA cartridges.</span>
            </div>
            <div class="transport-group">
              <button class="retro-btn retro-btn--sm" id="btn-export-sav">${ICONS.download}<span>EXPORT .SAV</span></button>
              <button class="retro-btn retro-btn--sm" id="btn-import-sav">${ICONS.upload}<span>IMPORT .SAV</span></button>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══ SETTINGS VIEW ═══ -->
      <section class="view-panel" id="view-settings" aria-label="Emulator Settings">
        <div class="settings-grid">
          <div class="settings-col">
            <!-- SmarterPhone Appearance -->
            <div class="lcd-card">
              <h2 class="section-title">${ICONS.palette} SMARTERPHONE THEME</h2>
              <div class="theme-swatches" id="theme-swatches">
                ${THEMES.map(
                  (t) => `
                    <button class="swatch-btn${settings.theme === t.id ? ' is-active' : ''}" data-theme-id="${t.id}" id="theme-btn-${t.id}">
                      <span class="swatch-btn__chip" style="background:${t.bg};color:${t.ink};border-color:${t.ink};display:flex;align-items:center;justify-content:center;font-family:var(--font-pixel);font-size:7px;">Aa</span>
                      <span>${t.name}</span>
                    </button>`
                ).join('')}
              </div>

              <div class="slider-row">
                <div class="slider-row__head"><span>LCD TINT</span><span class="slider-row__val" id="val-tint">${settings.tint}°</span></div>
                <input class="lcd-slider" type="range" id="slider-tint" min="-35" max="35" step="1" value="${settings.tint}" />
              </div>

              <div class="slider-row">
                <div class="slider-row__head"><span>CONTRAST</span><span class="slider-row__val" id="val-contrast">${settings.contrast}%</span></div>
                <input class="lcd-slider" type="range" id="slider-contrast" min="85" max="125" step="1" value="${settings.contrast}" />
              </div>
            </div>

            <!-- Audio -->
            <div class="lcd-card">
              <h2 class="section-title">${ICONS.volume} AUDIO</h2>
              <div class="setting-row">
                <div class="setting-row__copy">
                  <span class="setting-row__name">MUTE AUDIO</span>
                  <span class="setting-row__desc">Silence GBA APU & demo SFX</span>
                </div>
                <button class="lcd-toggle" role="switch" aria-checked="${settings.muted}" id="tog-mute"><span class="lcd-toggle__knob"></span></button>
              </div>
              <div class="slider-row">
                <div class="slider-row__head"><span>MASTER VOLUME</span><span class="slider-row__val" id="val-volume">${settings.volume}%</span></div>
                <input class="lcd-slider" type="range" id="slider-volume" min="0" max="100" step="5" value="${settings.volume}" />
              </div>
            </div>

            <!-- Danger Zone -->
            <div class="lcd-card">
              <h2 class="section-title">${ICONS.trash} DATA & STORAGE</h2>
              <p style="font-size:11.5px;color:var(--ink-muted);margin:0 0 12px;">
                All ROMs, save states, and .sav battery backups live locally in your browser's IndexedDB. Nothing is uploaded.
              </p>
              <button class="hold-btn" id="btn-wipe-all" style="width:100%;">
                <span class="hold-btn__fill"></span>
                <span class="hold-btn__label">${ICONS.trash}<span>HOLD TO CLEAR ALL DATA</span></span>
              </button>
            </div>
          </div>

          <div class="settings-col">
            <!-- Display & Emulation -->
            <div class="lcd-card">
              <h2 class="section-title">${ICONS.settings} DISPLAY & SPEED</h2>

              <div class="setting-row">
                <div class="setting-row__copy">
                  <span class="setting-row__name">LCD PIXEL GRID</span>
                  <span class="setting-row__desc">Subtle dot-matrix cell overlay</span>
                </div>
                <button class="lcd-toggle" role="switch" aria-checked="${settings.lcdGrid}" id="tog-grid"><span class="lcd-toggle__knob"></span></button>
              </div>

              <div class="setting-row">
                <div class="setting-row__copy">
                  <span class="setting-row__name">SCANLINES</span>
                  <span class="setting-row__desc">Classic horizontal handheld lines</span>
                </div>
                <button class="lcd-toggle" role="switch" aria-checked="${settings.scanlines}" id="tog-scan"><span class="lcd-toggle__knob"></span></button>
              </div>

              <div class="setting-row">
                <div class="setting-row__copy">
                  <span class="setting-row__name">ON-SCREEN KEYPAD</span>
                  <span class="setting-row__desc">Show touch D-pad and A/B controls</span>
                </div>
                <button class="lcd-toggle" role="switch" aria-checked="${settings.showKeypad}" id="tog-keypad"><span class="lcd-toggle__knob"></span></button>
              </div>

              <div class="setting-row">
                <div class="setting-row__copy">
                  <span class="setting-row__name">AUTO-MUTE FAST FWD</span>
                  <span class="setting-row__desc">Silence audio above 1× or rewinding</span>
                </div>
                <button class="lcd-toggle" role="switch" aria-checked="${settings.autoMuteFF}" id="tog-automute"><span class="lcd-toggle__knob"></span></button>
              </div>

              <div class="setting-row">
                <div class="setting-row__copy">
                  <span class="setting-row__name">REWIND BUFFER</span>
                  <span class="setting-row__desc">Keep ~30s snapshot ring for rewind</span>
                </div>
                <button class="lcd-toggle" role="switch" aria-checked="${settings.rewindEnabled}" id="tog-rewind"><span class="lcd-toggle__knob"></span></button>
              </div>

              <div class="setting-row">
                <div class="setting-row__copy">
                  <span class="setting-row__name">SHOW FPS & STATUS</span>
                  <span class="setting-row__desc">Display telemetry chips in top bar</span>
                </div>
                <button class="lcd-toggle" role="switch" aria-checked="${settings.showStatusStats}" id="tog-stats"><span class="lcd-toggle__knob"></span></button>
              </div>

              <div style="margin-top:10px;">
                <div class="slider-row__head" style="margin-bottom:6px;"><span>COLOR FILTER</span></div>
                <div class="chip-group" id="filter-chips">
                  ${FILTERS.map(
                    (f) => `<button class="retro-btn retro-btn--sm${settings.screenFilter === f.id ? ' is-active' : ''}" data-screen-filter="${f.id}">${f.name}</button>`
                  ).join('')}
                </div>
              </div>

              <div style="margin-top:10px;">
                <div class="slider-row__head" style="margin-bottom:6px;"><span>SCALING</span></div>
                <div class="chip-group" id="scale-chips">
                  ${SCALES.map(
                    (sc) => `<button class="retro-btn retro-btn--sm${settings.scaleMode === sc.id ? ' is-active' : ''}" data-scale-mode="${sc.id}">${sc.name}</button>`
                  ).join('')}
                </div>
              </div>

              <div class="slider-row" style="margin-top:8px;">
                <div class="slider-row__head"><span>FF FRAME SKIP</span><span class="slider-row__val" id="val-frameskip">${settings.frameSkip}</span></div>
                <input class="lcd-slider" type="range" id="slider-frameskip" min="0" max="3" step="1" value="${settings.frameSkip}" />
              </div>
            </div>
          </div>
        </div>

        <!-- Controls Remapping -->
        <div class="lcd-card">
          <div class="toolbar" style="margin-bottom:10px;">
            <h2 class="section-title" style="border:none;margin:0;padding:0;">${ICONS.gamepad} KEYBOARD CONTROLS</h2>
            <button class="retro-btn retro-btn--sm" id="btn-reset-keys">${ICONS.reset}<span>DEFAULTS</span></button>
          </div>
          <div class="keymap-grid" id="keymap-grid"></div>
        </div>
      </section>

      <footer class="footer-note">
        POCKET·GBA · GAME BOY ADVANCE ONLY · BRING YOUR OWN .GBA ROMS · ALL SAVES LOCAL
      </footer>
    </div>

    <!-- Draggable Velocity-Tilt Quick Bubble -->
    <button class="float-bubble" id="float-bubble" title="Tap: toggle 2× FF · Drag: move (swings with speed)" aria-label="Floating fast forward toggle">
      <span class="float-bubble__dot"></span>
      ${ICONS.bolt}
      <span id="float-bubble-label">1× FF</span>
    </button>

    <!-- Origin-Aware Context Menu -->
    <div class="origin-menu" id="origin-menu" role="menu"></div>

    <!-- Rename Modal -->
    <div class="inline-modal" id="rename-modal" role="dialog" aria-modal="true" aria-label="Rename game">
      <div class="inline-modal__card">
        <strong style="font-family:var(--font-pixel);font-size:11px;">RENAME CARTRIDGE</strong>
        <input type="text" class="lcd-input" id="rename-input" maxlength="28" />
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button class="retro-btn retro-btn--sm" id="rename-cancel">CANCEL</button>
          <button class="retro-btn retro-btn--sm retro-btn--primary" id="rename-save">SAVE</button>
        </div>
      </div>
    </div>

    <!-- Toast Container -->
    <div class="toast-host" id="toast-host" aria-live="polite"></div>
  `;
}

// ─── Settings & Visual Sync ─────────────────────────────────────────────
function applySettings(): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme);
  root.style.setProperty('--lcd-tint-hue', `${settings.tint}deg`);
  root.style.setProperty('--lcd-contrast', `${(settings.contrast / 100).toFixed(2)}`);

  const canvas = $('gba-canvas');
  canvas.setAttribute('data-filter', settings.screenFilter);

  const vw = $('viewport-wrap');
  vw.classList.toggle('is-integer', settings.scaleMode === 'integer');
  vw.classList.toggle('is-fill', settings.scaleMode === 'fill');

  $('overlay-grid').classList.toggle('is-on', settings.lcdGrid);
  $('overlay-scan').classList.toggle('is-on', settings.scanlines);
  $('keypad-card').classList.toggle('is-hidden', !settings.showKeypad);

  const statsEl = $('status-stats');
  statsEl.querySelectorAll('.status-chip').forEach((c) => {
    if (c.id !== 'chip-pad') {
      c.classList.toggle('is-hidden', !settings.showStatusStats);
    }
  });

  const themeName = THEMES.find((t) => t.id === settings.theme)?.name ?? 'CLASSIC';
  $('bezel-status').textContent = `SMARTERPHONE LCD · ${themeName}`;

  $('val-tint').textContent = `${settings.tint > 0 ? '+' : ''}${settings.tint}°`;
  $('val-contrast').textContent = `${settings.contrast}%`;
  $('val-volume').textContent = `${settings.volume}%`;
  $('val-frameskip').textContent = `${settings.frameSkip}`;

  document.querySelectorAll<HTMLButtonElement>('[data-theme-id]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.themeId === settings.theme);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-screen-filter]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.screenFilter === settings.screenFilter);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-scale-mode]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.scaleMode === settings.scaleMode);
  });

  engine.setSpeed(settings.speedMultiplier);
  engine.setOptions({
    frameSkip: settings.frameSkip,
    autoMuteFF: settings.autoMuteFF,
    rewindEnabled: settings.rewindEnabled,
    muted: settings.muted,
    volume: settings.volume,
  });

  // Update mute icon button
  const muteBtn = $('btn-mute');
  muteBtn.innerHTML = settings.muted ? ICONS.mute : ICONS.volume;
  muteBtn.classList.toggle('is-active', settings.muted);

  // Update toggle switches without re-animating during init
  setToggleSquash($('tog-grid') as HTMLButtonElement, settings.lcdGrid, false);
  setToggleSquash($('tog-scan') as HTMLButtonElement, settings.scanlines, false);
  setToggleSquash($('tog-keypad') as HTMLButtonElement, settings.showKeypad, false);
  setToggleSquash($('tog-automute') as HTMLButtonElement, settings.autoMuteFF, false);
  setToggleSquash($('tog-rewind') as HTMLButtonElement, settings.rewindEnabled, false);
  setToggleSquash($('tog-stats') as HTMLButtonElement, settings.showStatusStats, false);
  setToggleSquash($('tog-mute') as HTMLButtonElement, settings.muted, false);

  saveSettings(settings);
}

// ─── Tab Switching ──────────────────────────────────────────────────────
function switchTab(tab: TabId): void {
  if (activeTab === tab) return;
  activeTab = tab;
  navPill.setActiveByPredicate((b) => b.dataset.tab === tab, true);
  document.querySelectorAll<HTMLElement>('.view-panel').forEach((p) => {
    p.classList.toggle('is-active', p.id === `view-${tab}`);
  });
  if (tab === 'library') {
    renderLibrary();
    libFilterPill.reposition(false);
    triggerSkeletonHandoff($('lib-skeleton'));
  } else if (tab === 'saves') {
    renderSaves();
    triggerSkeletonHandoff($('saves-skeleton'));
  } else if (tab === 'play') {
    speedPill.reposition(false);
  } else if (tab === 'settings') {
    renderKeymap();
  }
}

// ─── Active Cart Header Sync ────────────────────────────────────────────
function syncActiveCartUi(): void {
  const entry = romList.find((r) => r.id === engine.activeRomId) ?? DEMO_ROM_ENTRY;
  $('active-cart-title').textContent = entry.name;
  $('active-cart-badge').textContent = entry.isDemo ? 'DEMO CART' : 'GBA CORE';
  $('active-cart-code').textContent = entry.gameCode;
  $('active-cart-meta').textContent = entry.isDemo
    ? 'BUILT-IN RETRO DEMO · DROP .GBA / .ZIP TO PLAY REAL ROMS'
    : `${entry.fileName} · ${formatSize(entry.sizeBytes)} · SAVE: ${entry.saveType}`;
  $('saves-cart-name').textContent = entry.name;
  $('sram-status-title').textContent = `SAVE CHIP: ${entry.saveType}${entry.isDemo ? ' (DEMO)' : ''}`;

  const heart = $('active-heart-btn') as HTMLButtonElement;
  heart.classList.toggle('is-filled', entry.favorite);
  heart.setAttribute('aria-pressed', entry.favorite ? 'true' : 'false');
}

// ─── ROM Import & Launch ────────────────────────────────────────────────
async function handleRomFile(file: File, triggerBtn?: HTMLButtonElement): Promise<void> {
  const doImport = async (report: (pct: number) => void) => {
    report(12);
    const { bytes, fileName } = await extractGbaRom(file);
    report(38);
    const header = parseGbaHeader(bytes);
    const id = await hashRomBytes(bytes);
    report(65);
    await putRomBinary(id, bytes);
    const existing = romList.find((r) => r.id === id);
    const entry: RomLibraryEntry = {
      id,
      name: existing?.name || header.title || fileName.replace(/\.(gba|zip)$/i, '').toUpperCase(),
      originalTitle: header.title,
      gameCode: header.gameCode,
      makerCode: header.makerCode,
      fileName,
      sizeBytes: bytes.length,
      saveType: header.saveType,
      favorite: existing?.favorite ?? false,
      addedAt: existing?.addedAt ?? Date.now(),
      lastPlayedAt: Date.now(),
      playTimeSec: existing?.playTimeSec ?? 0,
    };
    await putRomMeta(entry);
    report(88);
    romList = await listRomMeta();
    const savedBattery = await loadBatteryBackup(id);
    engine.loadGbaRom(
      bytes,
      { id: entry.id, title: entry.name, gameCode: entry.gameCode, saveType: entry.saveType },
      savedBattery
    );
    saveStates = await listSaveStates(id);
    report(100);
    syncActiveCartUi();
    renderLibrary();
    switchTab('play');
    triggerSkeletonHandoff($('viewport-wrap'));
    flashOsd(`LOADED ${entry.gameCode}`);
    toast(`Loaded ${entry.name}`);
  };

  try {
    if (triggerBtn && triggerBtn.classList.contains('prog-btn')) {
      await runButtonProgress(triggerBtn, doImport, 'LOADED ✓');
    } else {
      await doImport(() => {});
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Failed to load GBA ROM', true);
  }
}

async function launchRomById(id: string): Promise<void> {
  if (id === 'demo-snake') {
    engine.loadDemo();
    saveStates = await listSaveStates(id);
    syncActiveCartUi();
    switchTab('play');
    triggerSkeletonHandoff($('viewport-wrap'));
    flashOsd('DEMO CART');
    return;
  }
  const bytes = await getRomBinary(id);
  const meta = romList.find((r) => r.id === id);
  if (!bytes || !meta) {
    toast('ROM binary not found in storage.', true);
    return;
  }
  meta.lastPlayedAt = Date.now();
  await putRomMeta(meta);
  const savedBattery = await loadBatteryBackup(id);
  engine.loadGbaRom(
    bytes,
    { id: meta.id, title: meta.name, gameCode: meta.gameCode, saveType: meta.saveType },
    savedBattery
  );
  saveStates = await listSaveStates(id);
  syncActiveCartUi();
  switchTab('play');
  triggerSkeletonHandoff($('viewport-wrap'));
  flashOsd(`BOOT ${meta.gameCode}`);
}

// ─── Save States Actions ────────────────────────────────────────────────
async function performQuickSave(triggerBtn?: HTMLButtonElement): Promise<void> {
  const exec = async (report: (p: number) => void) => {
    report(25);
    const { data, thumbnailDataUrl } = engine.createSaveState();
    report(65);
    const existing = await listSaveStates(engine.activeRomId);
    const nextSlot = existing.length + 1;
    const rec = {
      id: `${engine.activeRomId}-${Date.now()}`,
      romId: engine.activeRomId,
      slot: nextSlot,
      label: `SLOT ${String(nextSlot).padStart(2, '0')}`,
      timestamp: Date.now(),
      thumbnailDataUrl,
      isDemo: engine.activeCoreKind === 'demo',
      data,
    };
    await putSaveState(rec);
    saveStates = await listSaveStates(engine.activeRomId);
    report(100);
    if (activeTab === 'saves') renderSaves();
    flashOsd(`SAVED #${nextSlot}`);
    toast(`Saved ${rec.label}`);
  };

  if (triggerBtn && triggerBtn.classList.contains('prog-btn')) {
    await runButtonProgress(triggerBtn, exec, 'SAVED ✓');
  } else {
    await exec(() => {});
  }
}

async function performQuickLoad(): Promise<void> {
  const states = await listSaveStates(engine.activeRomId);
  if (states.length === 0) {
    toast('No save states for this game yet.', true);
    return;
  }
  const latest = await getSaveState(states[0].id);
  if (!latest) return;
  engine.restoreSaveState(latest.data);
  flashOsd(`LOADED ${latest.label}`);
  toast(`Loaded ${latest.label}`);
}

// ─── Favorites Toggle (Liquid Heart) ────────────────────────────────────
async function toggleFavorite(romId: string, heartBtn?: HTMLButtonElement): Promise<void> {
  const entry = romList.find((r) => r.id === romId) ?? (romId === 'demo-snake' ? { ...DEMO_ROM_ENTRY } : null);
  if (!entry) return;
  entry.favorite = !entry.favorite;
  await putRomMeta(entry);
  romList = await listRomMeta();
  if (heartBtn) {
    triggerLiquidHeart(heartBtn, entry.favorite);
  }
  if (romId === engine.activeRomId) {
    const activeHeart = $('active-heart-btn') as HTMLButtonElement;
    if (activeHeart !== heartBtn) {
      triggerLiquidHeart(activeHeart, entry.favorite);
    }
  }
  if (activeTab === 'library' && libFilter === 'favorites') {
    window.setTimeout(() => renderLibrary(), 380);
  }
}

// ─── Render Library ─────────────────────────────────────────────────────
function renderLibrary(): void {
  const grid = $('rom-grid');
  let items = [...romList];
  if (libFilter === 'favorites') {
    items = items.filter((r) => r.favorite);
  } else if (libFilter === 'recent') {
    items = items.sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
  }
  const q = libQuery.trim().toLowerCase();
  if (q) {
    items = items.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.gameCode.toLowerCase().includes(q) ||
        r.fileName.toLowerCase().includes(q)
    );
  }

  if (items.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">NO GBA CARTRIDGES MATCH. IMPORT A .GBA OR .ZIP ROM.</div>`;
    return;
  }

  grid.innerHTML = items
    .map((r) => {
      const loaded = r.id === engine.activeRomId;
      return `
        <article class="rom-card${loaded ? ' is-loaded' : ''}" data-rom-id="${escapeHtml(r.id)}">
          <div>
            <div class="rom-card__head">
              <div style="min-width:0;">
                <h3 class="rom-card__title">${escapeHtml(r.name)}</h3>
                <div class="rom-card__badges">
                  <span class="tag${r.isDemo ? ' tag--solid' : ''}">${r.isDemo ? 'BUILT-IN DEMO' : 'GBA'}</span>
                  <span class="tag">${escapeHtml(r.gameCode)}</span>
                  ${loaded ? '<span class="tag tag--solid">LOADED</span>' : ''}
                </div>
              </div>
              <button class="liquid-heart${r.favorite ? ' is-filled' : ''}" data-fav-id="${escapeHtml(r.id)}" aria-label="Favorite ${escapeHtml(r.name)}" aria-pressed="${r.favorite}">
                ${renderLiquidHeartSvg(`lib-${r.id}`)}
              </button>
            </div>
          </div>

          <div class="rom-card__meta">
            <span>SIZE: ${formatSize(r.sizeBytes)}</span>
            <span>SAVE: ${escapeHtml(r.saveType)}</span>
            <span>MAKER: ${escapeHtml(r.makerCode)}</span>
            <span>${formatTimeAgo(r.lastPlayedAt || r.addedAt)}</span>
          </div>

          <div class="rom-card__actions">
            <div style="display:flex;gap:6px;align-items:center;">
              <button class="retro-btn retro-btn--sm retro-btn--primary" data-play-id="${escapeHtml(r.id)}">${ICONS.play}<span>${loaded ? 'RESUME' : 'PLAY'}</span></button>
              <button class="icon-btn" data-rom-menu-id="${escapeHtml(r.id)}" title="More options" aria-label="Options for ${escapeHtml(r.name)}">${ICONS.more}</button>
            </div>
            ${
              r.isDemo
                ? `<span style="font-family:var(--font-lcd);font-size:13px;color:var(--ink-muted);">PINNED</span>`
                : `<button class="hold-btn" data-del-rom-id="${escapeHtml(r.id)}" title="Press and hold to delete ROM">
                    <span class="hold-btn__fill"></span>
                    <span class="hold-btn__label">${ICONS.trash}<span>HOLD DEL</span></span>
                  </button>`
            }
          </div>
        </article>
      `;
    })
    .join('');

  // Wire card listeners
  grid.querySelectorAll<HTMLButtonElement>('[data-play-id]').forEach((b) => {
    b.addEventListener('click', () => launchRomById(b.dataset.playId!));
  });
  grid.querySelectorAll<HTMLButtonElement>('[data-fav-id]').forEach((b) => {
    b.addEventListener('click', () => toggleFavorite(b.dataset.favId!, b));
  });
  grid.querySelectorAll<HTMLButtonElement>('[data-del-rom-id]').forEach((b) => {
    const id = b.dataset.delRomId!;
    attachHoldToConfirm(b, async () => {
      await deleteRom(id);
      romList = await listRomMeta();
      if (engine.activeRomId === id) {
        engine.loadDemo();
        syncActiveCartUi();
      }
      renderLibrary();
      toast('ROM removed from library');
    });
  });
  grid.querySelectorAll<HTMLButtonElement>('[data-rom-menu-id]').forEach((b) => {
    b.addEventListener('click', () => openRomContextMenu(b, b.dataset.romMenuId!));
  });
}

// ─── Render Save States ─────────────────────────────────────────────────
function renderSaves(): void {
  const grid = $('saves-grid');
  if (saveStates.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">NO SAVE STATES FOR ${escapeHtml(engine.activeRomId === 'demo-snake' ? 'PIXEL SNAKE' : $('active-cart-title').textContent || 'THIS ROM')} YET. HIT "NEW STATE" OR PRESS F5.</div>`;
    return;
  }

  grid.innerHTML = saveStates
    .map(
      (s) => `
      <article class="save-card">
        <div class="save-card__thumb">
          ${s.thumbnailDataUrl ? `<img src="${s.thumbnailDataUrl}" alt="${escapeHtml(s.label)} preview" />` : `<span class="tag">NO PREVIEW</span>`}
        </div>
        <div class="save-card__info">
          <span class="save-card__title">${escapeHtml(s.label)}</span>
          <span class="save-card__time">${formatTimeAgo(s.timestamp)}</span>
        </div>
        <div class="save-card__actions">
          <button class="retro-btn retro-btn--sm retro-btn--primary" data-load-state="${escapeHtml(s.id)}">${ICONS.load}<span>LOAD</span></button>
          <button class="hold-btn" data-del-state="${escapeHtml(s.id)}" title="Press and hold to delete state">
            <span class="hold-btn__fill"></span>
            <span class="hold-btn__label">${ICONS.trash}<span>HOLD DEL</span></span>
          </button>
        </div>
      </article>
    `
    )
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('[data-load-state]').forEach((b) => {
    b.addEventListener('click', async () => {
      const rec = await getSaveState(b.dataset.loadState!);
      if (!rec) return;
      engine.restoreSaveState(rec.data);
      switchTab('play');
      triggerSkeletonHandoff($('viewport-wrap'));
      flashOsd(`LOADED ${rec.label}`);
      toast(`Restored ${rec.label}`);
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-del-state]').forEach((b) => {
    const id = b.dataset.delState!;
    attachHoldToConfirm(b, async () => {
      await deleteSaveStateRecord(id);
      saveStates = await listSaveStates(engine.activeRomId);
      renderSaves();
      toast('Save state deleted');
    });
  });
}

// ─── Render Keymap ──────────────────────────────────────────────────────
function renderKeymap(): void {
  const grid = $('keymap-grid');
  const keys = Object.keys(KEY_LABELS) as (keyof KeyBindings)[];
  grid.innerHTML = keys
    .map(
      (k) => `
      <div class="keymap-item">
        <span class="keymap-item__name">${KEY_LABELS[k]}</span>
        <button class="keymap-item__key${listeningKey === k ? ' is-listening' : ''}" data-bind-key="${k}">
          ${listeningKey === k ? 'PRESS…' : formatKeyCode(settings.keyBindings[k])}
        </button>
      </div>
    `
    )
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('[data-bind-key]').forEach((b) => {
    b.addEventListener('click', () => {
      const key = b.dataset.bindKey as keyof KeyBindings;
      listeningKey = listeningKey === key ? null : key;
      renderKeymap();
    });
  });
}

// ─── Origin-Aware Menus ─────────────────────────────────────────────────
function openRomContextMenu(triggerBtn: HTMLElement, romId: string): void {
  const entry = romList.find((r) => r.id === romId) ?? DEMO_ROM_ENTRY;
  const html = `
    <button class="origin-menu__item" data-menu-action="play"><span class="origin-menu__item__left">${ICONS.play}PLAY NOW</span></button>
    <button class="origin-menu__item" data-menu-action="rename"><span class="origin-menu__item__left">${ICONS.settings}RENAME</span></button>
    <button class="origin-menu__item" data-menu-action="fav"><span class="origin-menu__item__left">${ICONS.bolt}${entry.favorite ? 'UNFAVORITE' : 'FAVORITE'}</span></button>
    ${
      !entry.isDemo
        ? `<div class="origin-menu__sep"></div>
           <button class="origin-menu__item" data-menu-action="sav"><span class="origin-menu__item__left">${ICONS.download}EXPORT .SAV</span></button>`
        : ''
    }
  `;
  openOriginMenu($('origin-menu'), triggerBtn, html, async (action) => {
    if (action === 'play') await launchRomById(romId);
    else if (action === 'fav') await toggleFavorite(romId);
    else if (action === 'rename') openRenameModal(romId, entry.name);
    else if (action === 'sav') {
      const backup = await loadBatteryBackup(romId);
      if (!backup) {
        toast('No battery save recorded yet.', true);
        return;
      }
      downloadBlob(new Blob([backup.slice().buffer as ArrayBuffer]), `${entry.gameCode}.sav`);
      toast(`Exported ${entry.gameCode}.sav`);
    }
  });
}

function openActiveCartMenu(triggerBtn: HTMLElement): void {
  const html = `
    <button class="origin-menu__item" data-menu-action="reset"><span class="origin-menu__item__left">${ICONS.reset}RESET CART</span></button>
    <button class="origin-menu__item" data-menu-action="shot"><span class="origin-menu__item__left">${ICONS.camera}SCREENSHOT</span><span class="origin-menu__kbd">PNG</span></button>
    <button class="origin-menu__item" data-menu-action="qsave"><span class="origin-menu__item__left">${ICONS.save}QUICK SAVE</span><span class="origin-menu__kbd">F5</span></button>
    <button class="origin-menu__item" data-menu-action="qload"><span class="origin-menu__item__left">${ICONS.load}QUICK LOAD</span><span class="origin-menu__kbd">F8</span></button>
    <div class="origin-menu__sep"></div>
    <button class="origin-menu__item" data-menu-action="rename"><span class="origin-menu__item__left">${ICONS.settings}RENAME</span></button>
    <button class="origin-menu__item" data-menu-action="loadrom"><span class="origin-menu__item__left">${ICONS.upload}OPEN .GBA</span></button>
  `;
  openOriginMenu($('origin-menu'), triggerBtn, html, async (action) => {
    if (action === 'reset') {
      engine.resetCart();
      triggerSkeletonHandoff($('viewport-wrap'));
      flashOsd('RESET');
    } else if (action === 'shot') {
      await takeScreenshot();
    } else if (action === 'qsave') {
      await performQuickSave();
    } else if (action === 'qload') {
      await performQuickLoad();
    } else if (action === 'rename') {
      const e = romList.find((r) => r.id === engine.activeRomId) ?? DEMO_ROM_ENTRY;
      openRenameModal(e.id, e.name);
    } else if (action === 'loadrom') {
      ($('rom-file-input') as HTMLInputElement).click();
    }
  });
}

function openRenameModal(romId: string, currentName: string): void {
  renameTargetId = romId;
  const input = $('rename-input') as HTMLInputElement;
  input.value = currentName;
  $('rename-modal').classList.add('is-open');
  window.setTimeout(() => input.select(), 40);
}

async function takeScreenshot(): Promise<void> {
  const blob = await engine.captureScreenshotBlob();
  if (!blob) return;
  downloadBlob(blob, `pocket-gba-${engine.activeRomId}-${Date.now()}.png`);
  flashOsd('CAPTURED PNG');
  toast('Screenshot saved');
}

// ─── Telemetry & Clock ──────────────────────────────────────────────────
function handleTelemetry(t: EngineTelemetry): void {
  $('chip-core-text').textContent = t.coreKind === 'demo' ? 'DEMO' : 'GBA';
  const speedChip = $('chip-speed');
  speedChip.textContent = t.rewinding ? '◀ REW' : `${t.speed}×`;
  speedChip.classList.toggle('is-active', t.fastForwarding || t.rewinding || t.speed < 1);
  speedChip.classList.toggle('is-ff', t.fastForwarding);
  $('chip-fps').textContent = t.paused ? 'PAUSED' : `${t.fps} FPS`;

  const padChip = $('chip-pad');
  padChip.classList.toggle('is-hidden', !t.gamepadName);

  const led = $('power-led');
  led.classList.toggle('is-paused', t.paused);
  led.classList.toggle('is-ff', t.fastForwarding);
  led.classList.toggle('is-rew', t.rewinding);
  $('power-label').textContent = t.rewinding
    ? 'REWINDING'
    : t.paused
    ? 'PAUSED'
    : t.fastForwarding
    ? `TURBO ${t.speed}×`
    : 'POWER ON';

  $('bezel-audio').textContent = t.muted ? 'AUDIO MUTED' : `VOL ${settings.volume}%`;
  const pct = t.rewindCapacity > 0 ? Math.round((t.rewindFrames / t.rewindCapacity) * 100) : 0;
  $('rewind-fill').style.width = `${pct}%`;

  const pauseBtn = $('btn-pause');
  pauseBtn.innerHTML = t.paused ? `${ICONS.play}<span>PLAY</span>` : `${ICONS.pause}<span>PAUSE</span>`;
  pauseBtn.classList.toggle('is-active', t.paused);

  const ffToggle = $('pad-toggle-ff');
  ffToggle.classList.toggle('is-active', settings.speedMultiplier > 1);

  const bubble = $('float-bubble');
  bubble.classList.toggle('is-turbo', t.fastForwarding);
  $('float-bubble-label').textContent = t.fastForwarding ? `${t.speed}× ON` : '2× FF';
}

function updateClock(): void {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  $('status-clock').textContent = `${hh}:${mm}`;
}

// ─── Wire All Events ────────────────────────────────────────────────────
function wireEvents(): void {
  // Nav tabs (Tab Pill Glide)
  navPill = new TabPillGlide($('nav-tabs'));
  navPill.setActiveIndex(0, false);
  $('nav-tabs').querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
    b.addEventListener('click', () => switchTab(b.dataset.tab as TabId));
  });

  // Speed selector (Tab Pill Glide)
  speedPill = new TabPillGlide($('speed-track'));
  speedPill.setActiveByPredicate((b) => Number(b.dataset.speed) === settings.speedMultiplier, false);
  $('speed-track').querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
    b.addEventListener('click', () => {
      const s = Number(b.dataset.speed);
      settings.speedMultiplier = s;
      engine.setSpeed(s);
      saveSettings(settings);
      speedPill.setActiveByPredicate((x) => Number(x.dataset.speed) === s, true);
      flashOsd(`SPEED ${s}×`);
    });
  });

  // Library filter pills (Tab Pill Glide)
  libFilterPill = new TabPillGlide($('lib-filter-track'));
  libFilterPill.setActiveIndex(0, false);
  $('lib-filter-track').querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) => {
    b.addEventListener('click', () => {
      libFilter = b.dataset.filter as LibraryFilter;
      libFilterPill.setActiveByPredicate((x) => x.dataset.filter === libFilter, true);
      renderLibrary();
      triggerSkeletonHandoff($('lib-skeleton'));
    });
  });

  // Search Expand
  wireSearchExpand($('lib-search-expand'), (q) => {
    libQuery = q;
    renderLibrary();
  });

  // Magnetic button on Hero Load CTA
  attachMagneticButton($('btn-hero-load'));

  // ROM File Picker
  const romInput = $('rom-file-input') as HTMLInputElement;
  let pendingProgBtn: HTMLButtonElement | undefined;
  const openRomPicker = (btn?: HTMLButtonElement) => {
    pendingProgBtn = btn;
    romInput.value = '';
    romInput.click();
  };
  $('btn-hero-load').addEventListener('click', () => openRomPicker($('btn-hero-load') as HTMLButtonElement));
  $('btn-lib-import').addEventListener('click', () => openRomPicker($('btn-lib-import') as HTMLButtonElement));
  romInput.addEventListener('change', () => {
    const file = romInput.files?.[0];
    if (file) handleRomFile(file, pendingProgBtn);
  });

  // Drag & Drop .gba / .zip onto screen deck
  const deck = $('screen-deck');
  ['dragenter', 'dragover'].forEach((ev) => {
    deck.addEventListener(ev, (e) => {
      e.preventDefault();
      deck.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    deck.addEventListener(ev, (e) => {
      e.preventDefault();
      deck.classList.remove('is-dragover');
    });
  });
  deck.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleRomFile(file);
  });

  // Active Cart Actions
  $('active-heart-btn').addEventListener('click', () => {
    toggleFavorite(engine.activeRomId, $('active-heart-btn') as HTMLButtonElement);
  });
  $('active-menu-btn').addEventListener('click', () => openActiveCartMenu($('active-menu-btn')));

  // Transport Buttons
  $('btn-pause').addEventListener('click', () => {
    const paused = engine.togglePause();
    flashOsd(paused ? 'PAUSED' : 'RESUMED');
  });
  $('btn-step').addEventListener('click', () => {
    engine.stepOneFrame();
    flashOsd('STEP +1');
  });

  // Hold Rewind button
  const rewBtn = $('btn-rewind');
  rewBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    engine.setRewindHold(true);
    rewBtn.classList.add('is-active');
    flashOsd('◀ REWIND');
  });
  const endRew = () => {
    engine.setRewindHold(false);
    rewBtn.classList.remove('is-active');
  };
  rewBtn.addEventListener('pointerup', endRew);
  rewBtn.addEventListener('pointerleave', endRew);
  rewBtn.addEventListener('pointercancel', endRew);

  // Hold Turbo FF button
  const ffBtn = $('btn-ff-hold');
  ffBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    engine.setTurboHold(true);
    ffBtn.classList.add('is-active');
    flashOsd(`TURBO ${engine.effectiveSpeed}×`);
  });
  const endFf = () => {
    engine.setTurboHold(false);
    ffBtn.classList.remove('is-active');
  };
  ffBtn.addEventListener('pointerup', endFf);
  ffBtn.addEventListener('pointerleave', endFf);
  ffBtn.addEventListener('pointercancel', endFf);

  // Quick Save / Load / Screenshot / Mute
  $('btn-quick-save').addEventListener('click', () => performQuickSave($('btn-quick-save') as HTMLButtonElement));
  $('btn-create-state').addEventListener('click', () => performQuickSave($('btn-create-state') as HTMLButtonElement));
  $('btn-quick-load').addEventListener('click', () => performQuickLoad());
  $('btn-shot').addEventListener('click', () => takeScreenshot());
  $('btn-mute').addEventListener('click', () => {
    engine.ensureAudio();
    settings.muted = !settings.muted;
    applySettings();
    flashOsd(settings.muted ? 'MUTED' : 'AUDIO ON');
  });

  // Fast Forward toggle on keypad & floating Velocity-Tilt Bubble
  const toggleQuickFF = () => {
    const next = settings.speedMultiplier > 1 ? 1 : 2;
    settings.speedMultiplier = next;
    engine.setSpeed(next);
    saveSettings(settings);
    speedPill.setActiveByPredicate((x) => Number(x.dataset.speed) === next, true);
    flashOsd(next > 1 ? 'FAST FWD 2×' : 'SPEED 1×');
  };
  $('pad-toggle-ff').addEventListener('click', toggleQuickFF);
  attachVelocityTilt($('float-bubble'), toggleQuickFF);

  // On-screen GBA Keypad touch/mouse buttons
  document.querySelectorAll<HTMLButtonElement>('[data-btn]').forEach((btn) => {
    const name = btn.dataset.btn as keyof typeof GBA_BTN;
    const bit = GBA_BTN[name];
    const down = (e: PointerEvent) => {
      e.preventDefault();
      engine.ensureAudio();
      btn.classList.add('is-pressed');
      engine.pressButton(bit);
    };
    const up = () => {
      btn.classList.remove('is-pressed');
      engine.releaseButton(bit);
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
  });

  // Battery Save Export / Import
  $('btn-export-sav').addEventListener('click', () => {
    const bytes = engine.readBatterySave();
    if (!bytes) {
      toast('No battery save chip active on this cart.', true);
      return;
    }
    downloadBlob(new Blob([bytes.slice().buffer as ArrayBuffer]), `${engine.activeRomId}.sav`);
    toast('Exported .sav battery file');
  });
  const savInput = $('sav-file-input') as HTMLInputElement;
  $('btn-import-sav').addEventListener('click', () => {
    savInput.value = '';
    savInput.click();
  });
  savInput.addEventListener('change', async () => {
    const file = savInput.files?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (engine.writeBatterySave(bytes)) {
      await saveBatteryBackup(engine.activeRomId, bytes);
      toast('Imported .sav file!');
    } else {
      toast('Failed to import .sav (no save chip or size mismatch).', true);
    }
  });

  // Settings: Themes
  document.querySelectorAll<HTMLButtonElement>('[data-theme-id]').forEach((b) => {
    b.addEventListener('click', () => {
      settings.theme = b.dataset.themeId as ThemeId;
      applySettings();
    });
  });

  // Settings: Sliders
  $('slider-tint').addEventListener('input', (e) => {
    settings.tint = Number((e.target as HTMLInputElement).value);
    applySettings();
  });
  $('slider-contrast').addEventListener('input', (e) => {
    settings.contrast = Number((e.target as HTMLInputElement).value);
    applySettings();
  });
  $('slider-volume').addEventListener('input', (e) => {
    engine.ensureAudio();
    settings.volume = Number((e.target as HTMLInputElement).value);
    applySettings();
  });
  $('slider-frameskip').addEventListener('input', (e) => {
    settings.frameSkip = Number((e.target as HTMLInputElement).value);
    applySettings();
  });

  // Settings: Toggle Squash switches
  const wireToggle = (id: string, key: keyof EmulatorSettings) => {
    const el = $(id) as HTMLButtonElement;
    el.addEventListener('click', () => {
      const next = !(settings[key] as boolean);
      (settings as unknown as Record<string, unknown>)[key] = next;
      if (key === 'muted') engine.ensureAudio();
      setToggleSquash(el, next, true);
      applySettings();
    });
  };
  wireToggle('tog-grid', 'lcdGrid');
  wireToggle('tog-scan', 'scanlines');
  wireToggle('tog-keypad', 'showKeypad');
  wireToggle('tog-automute', 'autoMuteFF');
  wireToggle('tog-rewind', 'rewindEnabled');
  wireToggle('tog-stats', 'showStatusStats');
  wireToggle('tog-mute', 'muted');

  // Screen Filter & Scale chips
  document.querySelectorAll<HTMLButtonElement>('[data-screen-filter]').forEach((b) => {
    b.addEventListener('click', () => {
      settings.screenFilter = b.dataset.screenFilter as ScreenFilter;
      applySettings();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('[data-scale-mode]').forEach((b) => {
    b.addEventListener('click', () => {
      settings.scaleMode = b.dataset.scaleMode as ScaleMode;
      applySettings();
    });
  });

  // Reset Controls
  $('btn-reset-keys').addEventListener('click', () => {
    settings.keyBindings = { ...DEFAULT_KEY_BINDINGS };
    saveSettings(settings);
    listeningKey = null;
    renderKeymap();
    toast('Default GBA keys restored');
  });

  // Hold to Confirm Wipe All Data
  attachHoldToConfirm(
    $('btn-wipe-all') as HTMLButtonElement,
    async () => {
      await wipeAllData();
      romList = await listRomMeta();
      saveStates = [];
      engine.loadDemo();
      syncActiveCartUi();
      renderLibrary();
      renderSaves();
      toast('All local ROMs and saves cleared');
    },
    1100
  );

  // Rename Modal
  $('rename-cancel').addEventListener('click', () => $('rename-modal').classList.remove('is-open'));
  $('rename-save').addEventListener('click', async () => {
    const val = ($('rename-input') as HTMLInputElement).value.trim();
    if (!renameTargetId || !val) {
      $('rename-modal').classList.remove('is-open');
      return;
    }
    const existing = romList.find((r) => r.id === renameTargetId) ?? { ...DEMO_ROM_ENTRY };
    existing.name = val.toUpperCase();
    await putRomMeta(existing);
    romList = await listRomMeta();
    syncActiveCartUi();
    renderLibrary();
    $('rename-modal').classList.remove('is-open');
    toast('Renamed cartridge');
  });

  // Global Keyboard Input
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (listeningKey) {
      e.preventDefault();
      settings.keyBindings[listeningKey] = e.code;
      saveSettings(settings);
      listeningKey = null;
      renderKeymap();
      toast('Key updated');
      return;
    }

    const kb = settings.keyBindings;
    if (e.code === kb.FastForward) {
      e.preventDefault();
      engine.setTurboHold(true);
      return;
    }
    if (e.code === kb.Rewind) {
      e.preventDefault();
      engine.setRewindHold(true);
      return;
    }
    if (e.code === kb.QuickSave) {
      e.preventDefault();
      performQuickSave($('btn-quick-save') as HTMLButtonElement);
      return;
    }
    if (e.code === kb.QuickLoad) {
      e.preventDefault();
      performQuickLoad();
      return;
    }
    if (e.code === kb.Pause) {
      e.preventDefault();
      const paused = engine.togglePause();
      flashOsd(paused ? 'PAUSED' : 'RESUMED');
      return;
    }

    for (const [btnName, code] of Object.entries(kb)) {
      if (code === e.code && btnName in GBA_BTN) {
        e.preventDefault();
        engine.ensureAudio();
        engine.pressButton(GBA_BTN[btnName as keyof typeof GBA_BTN]);
        break;
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    const kb = settings.keyBindings;
    if (e.code === kb.FastForward) {
      engine.setTurboHold(false);
      return;
    }
    if (e.code === kb.Rewind) {
      engine.setRewindHold(false);
      return;
    }
    for (const [btnName, code] of Object.entries(kb)) {
      if (code === e.code && btnName in GBA_BTN) {
        engine.releaseButton(GBA_BTN[btnName as keyof typeof GBA_BTN]);
        break;
      }
    }
  });

  window.addEventListener('blur', () => {
    engine.releaseAllButtons();
    engine.setTurboHold(false);
    engine.setRewindHold(false);
  });
}

// ─── Boot ───────────────────────────────────────────────────────────────
async function boot(): Promise<void> {
  buildApp();
  engine.attachCanvas($('gba-canvas') as HTMLCanvasElement);
  engine.onTelemetry = handleTelemetry;
  engine.onBatteryDirty = (romId, bytes) => {
    saveBatteryBackup(romId, bytes).catch(() => {});
  };

  romList = await listRomMeta();
  saveStates = await listSaveStates('demo-snake');

  wireEvents();
  applySettings();
  syncActiveCartUi();
  renderLibrary();
  renderSaves();
  renderKeymap();
  updateClock();
  window.setInterval(updateClock, 15000);

  engine.loadDemo();
  engine.start();

  // Gentle opening Skeleton Handoff reveal on the LCD viewport
  triggerSkeletonHandoff($('viewport-wrap'));
}

boot();
