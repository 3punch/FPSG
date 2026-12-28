/* DUSK PROTOCOL — front-end menu, loadout, settings panel wiring */
import { WEAPONS } from '../entities/weapons.js';
import {
  QUALITY_NAMES, DIFFICULTY_NAMES, BOT_COUNT_MIN, BOT_COUNT_MAX, normalizeBotCount,
} from '../core/settings.js';
import { todayClock } from '../core/utils.js';
import { normalizeTeam } from '../core/teams.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

export class Menu {
  constructor({ game }) {
    this.game = game;
    this.settings = game.settings;
    this.audio = game.audio;
    this.menu = $('#menu');
    this.overlay = $('#overlay');
    this.buildLoadout();
    this.bind();
  }

  init() {
    this.refreshProfile();
    $('#menu-clock').textContent = todayClock();
    // live clock
    setInterval(() => { $('#menu-clock').textContent = todayClock(); }, 30000);
  }

  bind() {
    // menu buttons
    for (const btn of $$('.mbtn[data-act]')) {
      btn.addEventListener('mouseenter', () => this.audio.uiHover?.());
      btn.addEventListener('click', () => this.audio.uiClick?.());
    }
    $('#btn-play').addEventListener('click', () => this.game.startMatch(this.settings.get('primary')));
    $('#btn-online').addEventListener('click', () => this.openPanel('online'));
    $('#online-create').addEventListener('click', () => this.game.onlineController?.createRoom());
    $('#online-join').addEventListener('click', () => this.game.onlineController?.joinRoom($('#online-code').value));
    $('#online-start').addEventListener('click', () => this.game.onlineController?.start());
    $('#online-leave').addEventListener('click', () => this.game.onlineController?.leave());
    $('#online-code').addEventListener('input', (event) => {
      event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    });
    $('#btn-loadout').addEventListener('click', () => this.openPanel('loadout'));
    $('#btn-settings').addEventListener('click', () => this.openPanel('settings'));
    $('#btn-howto').addEventListener('click', () => this.openPanel('howto'));
    for (const c of $$('[data-close]')) c.addEventListener('click', () => this.closePanel());
    this.overlay.addEventListener('click', (e) => { if (e.target === this.overlay) this.closePanel(); });

    // pause menu buttons
    $('#pause').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'resume') this.game.resume();
      if (act === 'settings') this.openPanel('settings');
      if (act === 'abandon') { $('#pause').classList.add('hidden'); this.game.abandon(); }
    });

    // results buttons
    $('#results').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'again') { $('#results').classList.add('hidden'); this.game.startMatch(this.settings.get('primary')); }
      if (act === 'menu') {
        $('#results').classList.add('hidden');
        if (this.game.onlineMode) this.game.onlineController.leave();
        else {
          this.game.mode = 'menu';
          this.game.hud.show(false);
          this.game.menu.showMenu(true);
          this.game.menu.refreshProfile();
        }
      }
    });

    // settings inputs
    this.settingsInputs = {
      'set-sens': { key: 'sens', out: 'out-sens', fmt: (v) => Number(v).toFixed(2) },
      'set-sens2': { key: 'sens', out: 'out-sens2', fmt: (v) => Number(v).toFixed(2) },
      'set-fov': { key: 'fov', out: 'out-fov', fmt: (v) => String(Math.round(v)) },
      'set-fov2': { key: 'fov', out: 'out-fov2', fmt: (v) => String(Math.round(v)) },
      'set-quality': { key: 'quality', out: 'out-quality', fmt: (v) => QUALITY_NAMES[Number(v)] },
      'set-scale': { key: 'renderScale', out: 'out-scale', fmt: (v) => `${Math.round(v * 100)}%`, map: (v) => Number(v) },
      'set-vol': { key: 'master', out: 'out-vol', fmt: (v) => `${Math.round(v * 100)}%` },
      'set-sfx': { key: 'sfx', out: 'out-sfx', fmt: (v) => `${Math.round(v * 100)}%` },
      'set-amb': { key: 'ambience', out: 'out-amb', fmt: (v) => `${Math.round(v * 100)}%` },
      'set-difficulty': { key: 'difficulty', out: 'out-difficulty', fmt: (v) => DIFFICULTY_NAMES[Number(v)] || 'EASY' },
      'set-bot-count': { key: 'botCount', out: 'out-bot-count', fmt: (v) => String(normalizeBotCount(v)) },
    };
    for (const [id, cfg] of Object.entries(this.settingsInputs)) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.addEventListener('input', () => {
        let v = Number(el.value);
        this.settings.set(cfg.key, v);
        const out = document.getElementById(cfg.out);
        if (out) out.value = cfg.fmt(v);
        if (cfg.key === 'quality') this.game.applyQuality(v);
        if (cfg.key === 'fov') { this.game.player.fov = v; }
        this.syncInputs();
      });
      el.addEventListener('change', () => this.settings.save());
    }
    const changeBotCount = (delta) => {
      const next = normalizeBotCount(normalizeBotCount(this.settings.get('botCount')) + delta);
      this.settings.set('botCount', next);
      this.syncInputs();
    };
    $('#bot-count-down')?.addEventListener('click', () => changeBotCount(-1));
    $('#bot-count-up')?.addEventListener('click', () => changeBotCount(1));
    for (const button of $$('[data-team-choice]')) {
      button.addEventListener('click', () => {
        this.settings.set('team', button.dataset.teamChoice);
        this.syncInputs();
      });
    }
    // toggles
    const toggles = {
      'set-bloom': 'bloom', 'set-mblur': 'motionBlur', 'set-fps': 'showFps', 'set-invert': 'invertY', 'set-toggleaim': 'toggleAim',
    };
    for (const [id, key] of Object.entries(toggles)) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.addEventListener('change', () => this.settings.set(key, el.checked));
    }
    // callsign
    const name = $('#set-name');
    name.addEventListener('input', () => {
      const v = (name.value || 'VIPER').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) || 'VIPER';
      name.value = v;
      this.settings.set('callsign', v);
      this.refreshProfile();
    });

    // subscribe for keyboard shortcuts on menus
    addEventListener('keydown', (e) => {
      if (this.game.mode === 'menu' && e.code === 'Enter') {
        this.audio.init();
        this.game.startMatch(this.settings.get('primary'));
      }
      if (e.code === 'Escape' && !this.overlay.classList.contains('hidden')) this.closePanel();
    });

    // sync + quality at boot
    this.syncInputs();
    this.game.applyQuality(this.settings.get('quality'));
  }

  syncInputs() {
    for (const [id, cfg] of Object.entries(this.settingsInputs)) {
      const el = document.getElementById(id);
      if (!el) continue;
      const v = this.settings.get(cfg.key);
      if (id === 'set-sens2' || id === 'set-fov2') { /* mirrors */ }
      el.value = v;
      const out = document.getElementById(cfg.out);
      if (out) out.value = cfg.fmt(v);
    }
    const toggles = { 'set-bloom': 'bloom', 'set-mblur': 'motionBlur', 'set-fps': 'showFps', 'set-invert': 'invertY', 'set-toggleaim': 'toggleAim' };
    for (const [id, key] of Object.entries(toggles)) {
      const el = document.getElementById(id);
      if (el) el.checked = !!this.settings.get(key);
    }
    const n = $('#set-name');
    if (n) n.value = this.settings.get('callsign');

    const team = normalizeTeam(this.settings.get('team'));
    for (const button of $$('[data-team-choice]')) {
      const selected = button.dataset.teamChoice === team;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    }

    const count = normalizeBotCount(this.settings.get('botCount'));
    const deploySub = $('#deploy-sub');
    if (deploySub) deploySub.textContent = `INSTANT ACTION vs ${count} ${count === 1 ? 'BOT' : 'BOTS'}`;
    const down = $('#bot-count-down');
    const up = $('#bot-count-up');
    if (down) down.disabled = count <= BOT_COUNT_MIN;
    if (up) up.disabled = count >= BOT_COUNT_MAX;
  }

  buildLoadout() {
    const grid = $('#lo-grid');
    grid.innerHTML = '';
    const roles = {
      rifle: { cls: 'ASSAULT', desc: 'Balanced full-auto. Reliable at every range — the workhorse of Sector 07.', bars: { DMG: 55, RATE: 78, RANGE: 72, CTL: 66 } },
      shotgun: { cls: 'BREACHER', desc: 'Nine-pellet devastation up close. One-shot potential at point blank.', bars: { DMG: 92, RATE: 30, RANGE: 30, CTL: 50 } },
      railgun: { cls: 'MARKSMAN', desc: 'Hold to charge. Release for a piercing hyper-velocity slug. Aim for the head.', bars: { DMG: 95, RATE: 18, RANGE: 98, CTL: 80 } },
    };
    for (const id of ['rifle', 'shotgun', 'railgun']) {
      const def = WEAPONS[id];
      const info = roles[id];
      const card = document.createElement('button');
      card.className = 'wcard' + (this.settings.get('primary') === id ? ' sel' : '');
      card.dataset.weapon = id;
      card.innerHTML = `
        <div class="wc-badge">${id === 'rifle' ? 'AR' : id === 'shotgun' ? 'SG' : 'SR'}</div>
        <div class="wc-sel-mark">${this.settings.get('primary') === id ? '◆ EQUIPPED' : ''}</div>
        <div class="wc-name">${def.name}</div>
        <div class="wc-class">${info.cls}</div>
        <div class="wc-desc">${info.desc}</div>
        <div class="wc-stats">
          ${Object.entries(info.bars).map(([k, v]) => `<div class="wc-stat"><span>${k}</span><i style="--v:${v}%"></i></div>`).join('')}
        </div>`;
      card.addEventListener('click', () => {
        this.settings.set('primary', id);
        this.audio.uiClick();
        this.buildLoadout();
      });
      card.addEventListener('mouseenter', () => this.audio.uiHover());
      grid.appendChild(card);
    }
  }

  refreshProfile() {
    const s = this.settings;
    const st = s.data.stats;
    const rank = s.rank();
    $('#pc-name').textContent = s.get('callsign');
    $('#pc-rank').textContent = rank.name.slice(0, 3);
    $('#pc-level').textContent = rank.level;
    $('#pc-xp-fill').style.width = `${Math.round(rank.progress * 100)}%`;
    $('#pc-xp-text').textContent = `${rank.xp} / ${rank.next} XP`;
    $('#st-kills').textContent = st.kills;
    $('#st-deaths').textContent = st.deaths;
    $('#st-kd').textContent = (st.deaths ? st.kills / st.deaths : st.kills).toFixed(2);
    $('#st-best').textContent = st.bestStreak;
    const pc = $('#pc-avatar');
    if (pc) pc.textContent = (s.get('callsign') || 'V')[0];
  }

  showMenu(show) {
    this.menu.style.display = show ? '' : 'none';
    if (show) {
      this.refreshProfile();
      this.game.hud.show(false);
      this.game.mode = 'menu';
      this.game.input.enabled = false;
    }
  }

  setOnlineStatus(text) {
    const element = $('#online-status');
    if (element) element.textContent = text;
  }

  openPanel(which) {
    this.audio.uiOpen?.();
    this.overlay.classList.remove('hidden');
    for (const p of $$('.panel-page')) p.classList.add('hidden');
    const page = document.getElementById(`page-${which}`);
    if (page) page.classList.remove('hidden');
    if (which === 'loadout') this.buildLoadout();
    this.syncInputs();
    if (this.game.mode === 'playing') {
      if (this.game.onlineMode) this.game.pause();
      else { this.game.mode = 'paused'; this.game.input.exitLock(); }
    }
  }

  closePanel() {
    this.overlay.classList.add('hidden');
    if (this.game.mode === 'paused' && $('#pause').classList.contains('hidden')) {
      // opening settings from pause: keep paused but return to pause card
      $('#pause').classList.remove('hidden');
    }
  }

  hidePanels() {
    this.overlay.classList.add('hidden');
  }
}
