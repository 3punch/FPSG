/* DUSK PROTOCOL — pointer-lock + keyboard input with edge-triggered actions */

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { dx: 0, dy: 0, left: false, right: false, wheel: 0 };
    this.pressedMouse = new Set();
    this.locked = false;
    this.enabled = false;
    this.onLockChange = null;
    this._lockedPrev = false;
    this._bind();
  }

  _bind() {
    addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      const code = e.code;
      if (['Tab', 'Space', 'KeyQ', 'KeyE', 'KeyR', 'KeyC', 'KeyF', 'ShiftLeft', 'Digit1', 'Digit2', 'Digit3'].includes(code)) e.preventDefault();
      if (!this.keys.has(code)) this.pressed.add(code);
      this.keys.add(code);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    addEventListener('blur', () => this.releaseAll());

    this.dom.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.pressedMouse.add('left'); }
      if (e.button === 2) { this.mouse.right = true; this.pressedMouse.add('right'); }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouse.dx += e.movementX || 0;
      this.mouse.dy += e.movementY || 0;
    });
    addEventListener('wheel', (e) => { if (this.locked) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (this.locked !== this._lockedPrev) {
        this._lockedPrev = this.locked;
        if (!this.locked) this.releaseAll();
        this.onLockChange?.(this.locked);
      }
    });
    document.addEventListener('pointerlockerror', () => { this.locked = false; });
  }

  requestLock() {
    if (this.locked) return;
    const p = this.dom.requestPointerLock?.({ unadjustedMovement: true });
    if (p && p.catch) p.catch(() => { try { this.dom.requestPointerLock(); } catch { /* ignore */ } });
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  releaseAll() {
    this.keys.clear();
    this.mouse.left = false;
    this.mouse.right = false;
    this.mouse.dx = 0;
    this.mouse.dy = 0;
  }

  down(code) { return this.keys.has(code); }
  consume(code) { if (this.pressed.has(code)) { this.pressed.delete(code); return true; } return false; }
  consumeMouse(btn) { if (this.pressedMouse.has(btn)) { this.pressedMouse.delete(btn); return true; } return false; }
  takeMouseDelta() {
    const d = { dx: this.mouse.dx, dy: this.mouse.dy };
    this.mouse.dx = 0; this.mouse.dy = 0;
    return d;
  }
  takeWheel() { const w = this.mouse.wheel; this.mouse.wheel = 0; return w; }
  endFrame() { this.pressed.clear(); this.pressedMouse.clear(); }
}
