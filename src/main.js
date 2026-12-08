/* DUSK PROTOCOL — entry point */
import '@fontsource/rajdhani/400.css';
import '@fontsource/rajdhani/500.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import '@fontsource/black-ops-one/400.css';
import '@fontsource/vazirmatn/400.css';
import '@fontsource/vazirmatn/700.css';
import './style.css';
import { Game } from './game.js';

function boot() {
  const game = new Game();
  window.__game = game;
  window.__THREE = game.THREE;

  // mobile touch controls
  initTouch(game);

  // unlock audio on first gesture
  const unlock = () => {
    game.audio.init();
    removeEventListener('pointerdown', unlock);
    removeEventListener('keydown', unlock);
  };
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);
}

function initTouch(game) {
  const isTouch = matchMedia('(pointer: coarse)').matches;
  if (!isTouch) return;
  const touchEl = document.querySelector('#touch');
  // Expose a state sync so the touch layer only appears during live gameplay
  // (otherwise the buttons bleed through the menu and pause screens).
  game.syncTouchUI = () => {
    const playing = game.mode === 'playing' && game.match?.state !== 'over';
    touchEl.classList.toggle('hidden', !playing);
  };
  game.syncTouchUI();
  game.touch = { fire: false, moveX: 0, moveY: 0 };

  const stickBase = document.querySelector('#stick-base');
  const knob = document.querySelector('#stick-knob');
  let stickId = null;
  let start = { x: 0, y: 0 };

  stickBase.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    start = { x: e.clientX, y: e.clientY };
    stickBase.setPointerCapture(e.pointerId);
  });
  stickBase.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    let dx = e.clientX - start.x, dy = e.clientY - start.y;
    const len = Math.hypot(dx, dy);
    const max = 52;
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    game.touch.moveX = dx / max;
    game.touch.moveY = dy / max;
  });
  const endStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    knob.style.transform = '';
    game.touch.moveX = 0; game.touch.moveY = 0;
  };
  stickBase.addEventListener('pointerup', endStick);
  stickBase.addEventListener('pointercancel', endStick);

  // look with drag on canvas
  let lookId = null, last = { x: 0, y: 0 };
  const canvas = document.querySelector('#scene');
  canvas.addEventListener('pointerdown', (e) => {
    if (game.mode !== 'playing') return;
    lookId = e.pointerId; last = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY };
    game.input.mouse.dx += dx * 1.6;
    game.input.mouse.dy += dy * 1.6;
  });
  const endLook = (e) => { if (e.pointerId === lookId) lookId = null; };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);

  for (const btn of document.querySelectorAll('.tbtn')) {
    const action = btn.dataset.touch;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (action === 'fire') game.touch.fire = true;
      if (action === 'aim') { game.touchAim = !game.touchAim; }
      if (action === 'reload') game.weapons.reload();
      if (action === 'jump') { game.player.jumpQueued = true; game.input.pressed.add('Space'); }
      if (action === 'weapon') {
        const idx = game.weapons.slots.indexOf(game.weapons.current);
        game.weapons.select(game.weapons.slots[(idx + 1) % 3]);
      }
    });
    btn.addEventListener('pointerup', () => { if (action === 'fire') game.touch.fire = false; });
    btn.addEventListener('pointercancel', () => { if (action === 'fire') game.touch.fire = false; });
  }
}

boot();
