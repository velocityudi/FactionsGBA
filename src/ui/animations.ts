/**
 * POCKET·GBA — Physics & interaction controllers for all 10 tactile animations.
 */

// 1. TOGGLE SQUASH — Knob stretches as it slides, then lands round
export function setToggleSquash(el: HTMLButtonElement, checked: boolean, animate = true): void {
  const prev = el.getAttribute('aria-checked') === 'true';
  el.setAttribute('aria-checked', checked ? 'true' : 'false');
  el.classList.remove('is-squashing-on', 'is-squashing-off');
  if (!animate || prev === checked) return;
  // Force reflow so rapid toggles retrigger cleanly
  void el.offsetWidth;
  el.classList.add(checked ? 'is-squashing-on' : 'is-squashing-off');
  window.setTimeout(() => {
    el.classList.remove('is-squashing-on', 'is-squashing-off');
  }, 420);
}

// 2. HOLD TO CONFIRM — Fill while held; release early and it drains smoothly back
export function attachHoldToConfirm(
  btn: HTMLButtonElement,
  onConfirm: () => void,
  durationMs = 880
): void {
  const fill = btn.querySelector<HTMLElement>('.hold-btn__fill');
  if (!fill) return;

  let progress = 0; // 0..1
  let holding = false;
  let confirmed = false;
  let raf = 0;
  let lastTs = 0;

  const tick = (ts: number) => {
    const dt = lastTs ? Math.min(60, ts - lastTs) : 16;
    lastTs = ts;

    if (holding && !confirmed) {
      progress = Math.min(1, progress + dt / durationMs);
      fill.style.transform = `scaleX(${progress.toFixed(4)})`;
      if (progress >= 1) {
        confirmed = true;
        holding = false;
        btn.classList.remove('is-holding');
        btn.classList.add('is-confirmed');
        onConfirm();
        return;
      }
      raf = requestAnimationFrame(tick);
    } else if (!holding && progress > 0 && !confirmed) {
      // Drain back slightly faster than filling for snappy tactile feel
      progress = Math.max(0, progress - dt / (durationMs * 0.42));
      fill.style.transform = `scaleX(${progress.toFixed(4)})`;
      if (progress > 0) {
        raf = requestAnimationFrame(tick);
      } else {
        lastTs = 0;
      }
    } else {
      lastTs = 0;
    }
  };

  const startHold = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (confirmed) return;
    e.preventDefault();
    holding = true;
    btn.classList.add('is-holding');
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    cancelAnimationFrame(raf);
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  };

  const endHold = () => {
    if (confirmed) return;
    holding = false;
    btn.classList.remove('is-holding');
    cancelAnimationFrame(raf);
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  };

  btn.addEventListener('pointerdown', startHold);
  btn.addEventListener('pointerup', endHold);
  btn.addEventListener('pointercancel', endHold);
  btn.addEventListener('lostpointercapture', endHold);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

// 3. MAGNETIC BUTTON — Frame leans toward cursor, label leans further
export function attachMagneticButton(btn: HTMLElement, maxFrame = 6, maxLabel = 11): void {
  if (window.matchMedia?.('(pointer: coarse)').matches) return;
  const label = btn.querySelector<HTMLElement>('.mag-label');

  btn.addEventListener('pointerenter', () => {
    btn.classList.add('is-magnet-active');
  });

  btn.addEventListener('pointermove', (e) => {
    const rect = btn.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1; // -1..1
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    btn.style.transform = `translate3d(${(nx * maxFrame).toFixed(2)}px, ${(ny * maxFrame).toFixed(2)}px, 0)`;
    if (label) {
      label.style.transform = `translate3d(${(nx * (maxLabel - maxFrame)).toFixed(2)}px, ${(ny * (maxLabel - maxFrame)).toFixed(2)}px, 0)`;
    }
  });

  btn.addEventListener('pointerleave', () => {
    btn.classList.remove('is-magnet-active');
    btn.style.transform = 'translate3d(0, 0, 0)';
    if (label) {
      label.style.transform = 'translate3d(0, 0, 0)';
    }
  });
}

// 4. TAB PILL GLIDE — Front edge moves first, back edge catches up
export class TabPillGlide {
  private track: HTMLElement;
  private thumb: HTMLElement;
  private items: HTMLButtonElement[];
  private activeIdx = -1;

  constructor(track: HTMLElement) {
    this.track = track;
    let thumb = track.querySelector<HTMLElement>('.pill-thumb');
    if (!thumb) {
      thumb = document.createElement('div');
      thumb.className = 'pill-thumb';
      track.prepend(thumb);
    }
    this.thumb = thumb;
    this.items = Array.from(track.querySelectorAll<HTMLButtonElement>('.pill-item'));
    window.addEventListener('resize', () => this.reposition(false));
  }

  setActiveByPredicate(fn: (btn: HTMLButtonElement) => boolean, animate = true): void {
    const idx = this.items.findIndex(fn);
    if (idx >= 0) this.setActiveIndex(idx, animate);
  }

  setActiveIndex(idx: number, animate = true): void {
    if (idx < 0 || idx >= this.items.length) return;
    const prevIdx = this.activeIdx;
    this.activeIdx = idx;
    this.items.forEach((b, i) => b.classList.toggle('is-active', i === idx));
    this.reposition(animate && prevIdx >= 0 && prevIdx !== idx, idx > prevIdx);
  }

  reposition(animate = true, movingRight = true): void {
    if (this.activeIdx < 0) return;
    const target = this.items[this.activeIdx];
    const tRect = this.track.getBoundingClientRect();
    const bRect = target.getBoundingClientRect();
    if (tRect.width === 0 || bRect.width === 0) return;

    const left = Math.max(2, bRect.left - tRect.left);
    const right = Math.max(2, tRect.right - bRect.right);

    if (!animate) {
      this.thumb.style.transition = 'none';
      this.thumb.style.left = `${left}px`;
      this.thumb.style.right = `${right}px`;
      void this.thumb.offsetWidth;
      return;
    }

    const fast = '175ms cubic-bezier(0.22, 1, 0.36, 1)';
    const slow = '330ms cubic-bezier(0.32, 0.72, 0, 1) 48ms';

    // Moving right -> right edge leads, left edge catches up
    // Moving left  -> left edge leads, right edge catches up
    this.thumb.style.transition = movingRight
      ? `right ${fast}, left ${slow}`
      : `left ${fast}, right ${slow}`;

    this.thumb.style.left = `${left}px`;
    this.thumb.style.right = `${right}px`;
  }
}

// 5. SKELETON HANDOFF — Shimmer wave itself wipes open to reveal real content
export function triggerSkeletonHandoff(stage: HTMLElement | null): void {
  if (!stage) return;
  stage.classList.remove('is-handing-off');
  void stage.offsetWidth;
  stage.classList.add('is-handing-off');
  window.setTimeout(() => {
    stage.classList.remove('is-handing-off');
  }, 600);
}

// 6. BUTTON TO PROGRESS — Button morphs into progress bar, fills, then turns back
export async function runButtonProgress(
  btn: HTMLButtonElement,
  work: (report: (pct: number) => void) => Promise<void>,
  doneText = 'DONE ✓'
): Promise<void> {
  if (btn.classList.contains('is-busy')) return;
  const bar = btn.querySelector<HTMLElement>('.prog-btn__bar');
  const content = btn.querySelector<HTMLElement>('.prog-btn__content');
  const pctEl = btn.querySelector<HTMLElement>('.prog-btn__pct');
  if (!bar || !content || !pctEl) {
    await work(() => {});
    return;
  }

  const originalHtml = content.innerHTML;
  const origWidth = btn.getBoundingClientRect().width;
  btn.style.minWidth = `${Math.max(128, Math.round(origWidth))}px`;
  bar.style.transform = 'scaleX(0)';
  pctEl.textContent = '0%';
  btn.classList.remove('is-done');
  btn.classList.add('is-busy');

  const setPct = (p: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(p)));
    bar.style.transform = `scaleX(${(clamped / 100).toFixed(3)})`;
    pctEl.textContent = `${clamped}%`;
  };

  try {
    await work(setPct);
    setPct(100);
    await new Promise((r) => setTimeout(r, 150));
    btn.classList.remove('is-busy');
    btn.classList.add('is-done');
    content.textContent = doneText;
    await new Promise((r) => setTimeout(r, 720));
  } finally {
    btn.classList.remove('is-busy', 'is-done');
    bar.style.transform = 'scaleX(0)';
    content.innerHTML = originalHtml;
    btn.style.minWidth = '';
  }
}

// 7. ORIGIN-AWARE MENU — Grows directly from the clicked trigger button
let activeMenuEl: HTMLElement | null = null;
let activeMenuCloser: ((e: MouseEvent) => void) | null = null;

export function closeOriginMenu(): void {
  if (activeMenuEl) {
    activeMenuEl.classList.remove('is-open');
    activeMenuEl = null;
  }
  if (activeMenuCloser) {
    document.removeEventListener('mousedown', activeMenuCloser);
    activeMenuCloser = null;
  }
}

export function openOriginMenu(
  menuEl: HTMLElement,
  triggerBtn: HTMLElement,
  itemsHtml: string,
  onSelect: (action: string) => void
): void {
  const wasSameOpen = activeMenuEl === menuEl && menuEl.classList.contains('is-open');
  closeOriginMenu();
  if (wasSameOpen) return;

  menuEl.innerHTML = itemsHtml;
  menuEl.style.visibility = 'hidden';
  menuEl.classList.add('is-open');

  const tRect = triggerBtn.getBoundingClientRect();
  const mRect = menuEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let left = tRect.right - mRect.width;
  if (left < 10) left = Math.max(10, tRect.left);
  if (left + mRect.width > vw - 10) left = vw - mRect.width - 10;

  let top = tRect.bottom + 6;
  if (top + mRect.height > vh - 10) {
    top = Math.max(10, tRect.top - mRect.height - 6);
  }

  // Exact origin point inside menu coordinate space pointing at trigger center
  const ox = Math.max(0, Math.min(mRect.width, tRect.left + tRect.width / 2 - left));
  const oy = Math.max(0, Math.min(mRect.height, tRect.top + tRect.height / 2 - top));

  menuEl.style.left = `${Math.round(left)}px`;
  menuEl.style.top = `${Math.round(top)}px`;
  menuEl.style.transformOrigin = `${Math.round(ox)}px ${Math.round(oy)}px`;
  menuEl.style.visibility = 'visible';

  // Restart scale transition from exact origin
  menuEl.classList.remove('is-open');
  void menuEl.offsetWidth;
  menuEl.classList.add('is-open');

  menuEl.querySelectorAll<HTMLButtonElement>('[data-menu-action]').forEach((item) => {
    item.addEventListener('click', () => {
      const action = item.dataset.menuAction || '';
      closeOriginMenu();
      onSelect(action);
    });
  });

  activeMenuEl = menuEl;
  activeMenuCloser = (e: MouseEvent) => {
    const target = e.target as Node;
    if (!menuEl.contains(target) && !triggerBtn.contains(target)) {
      closeOriginMenu();
    }
  };
  window.setTimeout(() => {
    if (activeMenuCloser) document.addEventListener('mousedown', activeMenuCloser);
  }, 0);
}

// 8. SEARCH EXPAND — Icon unrolls into field and slides neighboring chips aside
export function wireSearchExpand(
  wrap: HTMLElement,
  onQuery: (q: string) => void
): void {
  const toggleBtn = wrap.querySelector<HTMLButtonElement>('.search-expand__btn');
  const input = wrap.querySelector<HTMLInputElement>('.search-expand__input');
  const clearBtn = wrap.querySelector<HTMLButtonElement>('.search-expand__clear');
  if (!toggleBtn || !input) return;

  const setOpen = (open: boolean) => {
    wrap.classList.toggle('is-open', open);
    if (open) {
      window.setTimeout(() => input.focus(), 60);
    }
  };

  toggleBtn.addEventListener('click', () => {
    const isOpen = wrap.classList.contains('is-open');
    if (isOpen && input.value.trim() === '') {
      setOpen(false);
    } else if (!isOpen) {
      setOpen(true);
    } else {
      input.focus();
    }
  });

  input.addEventListener('input', () => {
    const val = input.value;
    wrap.classList.toggle('has-value', val.length > 0);
    onQuery(val);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      wrap.classList.remove('has-value');
      onQuery('');
      setOpen(false);
      input.blur();
    }
  });

  input.addEventListener('blur', () => {
    if (input.value.trim() === '') {
      setOpen(false);
    }
  });

  clearBtn?.addEventListener('click', () => {
    input.value = '';
    wrap.classList.remove('has-value');
    onQuery('');
    input.focus();
  });
}

// 9. VELOCITY TILT — Draggable bubble swings with how fast you drag it
export function attachVelocityTilt(bubble: HTMLElement, onTap: () => void): void {
  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let originX = 0;
  let originY = 0;
  let x = 0;
  let y = 0;
  let lastX = 0;
  let lastTs = 0;
  let angle = 0;
  let angVel = 0;
  let targetAngle = 0;
  let raf = 0;

  const animateSwing = () => {
    // Spring-damper physics toward targetAngle
    const stiffness = dragging ? 0.24 : 0.14;
    const damping = dragging ? 0.72 : 0.78;
    const force = (targetAngle - angle) * stiffness;
    angVel = (angVel + force) * damping;
    angle += angVel;
    targetAngle *= dragging ? 0.86 : 0;

    bubble.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${angle.toFixed(2)}deg)`;

    if (dragging || Math.abs(angle) > 0.08 || Math.abs(angVel) > 0.08) {
      raf = requestAnimationFrame(animateSwing);
    } else {
      angle = 0;
      angVel = 0;
      bubble.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      raf = 0;
    }
  };

  bubble.addEventListener('pointerdown', (e) => {
    dragging = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    originX = x;
    originY = y;
    lastX = e.clientX;
    lastTs = performance.now();
    bubble.classList.add('is-dragging');
    try {
      bubble.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (!raf) raf = requestAnimationFrame(animateSwing);
  });

  bubble.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.hypot(dx, dy) > 5) moved = true;

    const now = performance.now();
    const dt = Math.max(8, now - lastTs);
    const vx = (e.clientX - lastX) / dt; // px / ms
    lastX = e.clientX;
    lastTs = now;

    // Swing proportional to drag velocity (like a suspended keychain tag)
    targetAngle = Math.max(-28, Math.min(28, -vx * 18));

    // Clamp softly within viewport
    const rect = bubble.getBoundingClientRect();
    const maxShiftLeft = -(rect.left - x - 12);
    const maxShiftRight = window.innerWidth - (rect.right - x) - 12;
    const maxShiftUp = -(rect.top - y - 12);
    const maxShiftDown = window.innerHeight - (rect.bottom - y) - 12;

    x = Math.max(maxShiftLeft, Math.min(maxShiftRight, originX + dx));
    y = Math.max(maxShiftUp, Math.min(maxShiftDown, originY + dy));
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    bubble.classList.remove('is-dragging');
    try {
      bubble.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    targetAngle = 0;
    if (!moved) {
      onTap();
    }
  };

  bubble.addEventListener('pointerup', endDrag);
  bubble.addEventListener('pointercancel', endDrag);
}

// 10. LIQUID HEART — Fills like a glass, sloshes, then settles
export function triggerLiquidHeart(btn: HTMLButtonElement, filled: boolean): void {
  btn.classList.toggle('is-filled', filled);
  btn.setAttribute('aria-pressed', filled ? 'true' : 'false');
  btn.classList.remove('is-sloshing');
  if (filled) {
    void btn.offsetWidth;
    btn.classList.add('is-sloshing');
    window.setTimeout(() => btn.classList.remove('is-sloshing'), 900);
  }
}
