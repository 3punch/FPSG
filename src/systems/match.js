/* DUSK PROTOCOL — match state: score, timers, spawns, kill feed events */
import { SKILL_TITLES } from '../entities/bot.js';
import { areTeammates, otherTeam } from '../core/teams.js';

export const TEAMS = {
  blue: { name: 'ALPHA', color: '#45a8ff', botCount: 3 },
  red: { name: 'VANGUARD', color: '#ff4b5c', botCount: 4 },
};

export class Match {
  constructor({ audio, hud, effects, settings, player }) {
    this.audio = audio;
    this.hud = hud;
    this.effects = effects;
    this.settings = settings;
    this.player = player;

    this.timeLeft = 360; // 6 minutes
    this.scoreTarget = 30;
    this.scores = { blue: 0, red: 0 };
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerHeadshots = 0;
    this.playerStreak = 0;
    this.playerBestStreak = 0;
    this.state = 'idle'; // idle | warmup | live | over
    this.time = 0;
    this.lastKillLog = [];
    this.multiKillT = 0;
    this.multiKillCount = 0;
    this.hsCount = 0;
  }

  get playerTeam() { return this.player?.team || 'blue'; }

  start() {
    this.state = 'warmup';
    this.time = 0;
    this.timeLeft = 360;
    this.scores = { blue: 0, red: 0 };
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerHeadshots = 0;
    this.playerStreak = 0;
    this.playerBestStreak = 0;
    this.hsCount = 0;
    this.multiKillCount = 0;
    this.multiKillT = 0;
    this.lastKillLog = [];
  }

  beginLive() { this.state = 'live'; this.hud?.banner('ENGAGE', 'FIGHT', 'first to 30 — 6 minutes'); }

  update(dt) {
    if (this.state === 'idle' || this.state === 'over') return;
    this.time += dt;
    if (this.multiKillT > 0) {
      this.multiKillT -= dt;
      if (this.multiKillT <= 0) this.multiKillCount = 0;
    }
    if (this.state === 'warmup') {
      if (this.time > 3.6) this.beginLive();
      return;
    }
    if (this.state === 'live') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.end('time');
      } else if (this.scores.blue >= this.scoreTarget || this.scores.red >= this.scoreTarget) {
        this.end('score');
      }
    }
  }

  registerPlayerKill(bot, headshot) {
    if (this.state !== 'live' || areTeammates(this.player, bot)) return;
    const team = this.playerTeam;
    this.scores[team]++;
    this.playerKills++;
    if (headshot) this.playerHeadshots++;
    this.playerStreak++;
    this.playerBestStreak = Math.max(this.playerBestStreak, this.playerStreak);

    this.multiKillCount++;
    this.multiKillT = 2.6;
    const mkNames = ['DOUBLE KILL', 'TRIPLE KILL', 'MULTI KILL', 'RAMPAGE', 'UNSTOPPABLE'];
    if (this.multiKillCount >= 2) {
      this.hud?.centerMsg(mkNames[Math.min(mkNames.length - 1, this.multiKillCount - 2)], 'kill');
    }

    // streak rewards
    const msgs = {
      3: ['ON A STREAK', '3 kills — reload speed up'],
      5: ['KILLING SPREE', 'Ammo restock incoming'],
      7: ['DOMINATING', 'Power surge detected'],
    };
    if (msgs[this.playerStreak]) {
      this.hud?.reward(msgs[this.playerStreak][0]);
      this.hud?.streakBadge(this.playerStreak);
    }
    if (this.playerStreak === 3) this.hud?.reloadSpeedBoost();
    if (this.playerStreak === 5) this.onAmmoRestock?.();
    if (this.playerStreak === 7) this.onPowerSurge?.();

    this.hud?.killfeed(this.settings.get('callsign'), bot.name, team, otherTeam(team), headshot, this._weaponLabel(bot));
  }

  registerPlayerDeath(attackerName, attacker = null) {
    if (this.state !== 'live' || (attacker && areTeammates(this.player, attacker))) return;
    this.playerDeaths++;
    this.playerStreak = 0;
    const team = attacker?.team || otherTeam(this.playerTeam);
    this.scores[team]++;
    this.hud?.killfeed(attackerName || 'VANGUARD', this.settings.get('callsign'), team, this.playerTeam, false, 'AR');
  }

  registerBotKill(attacker, victim, headshot) {
    if (this.state !== 'live' || (attacker && victim && areTeammates(attacker, victim))) return;
    const team = attacker?.team || 'red';
    if (team === 'blue') this.scores.blue++;
    if (team === 'red') this.scores.red++;
    const aName = attacker === 'player' || !attacker?.name ? this.settings.get('callsign') : attacker.name;
    const vName = victim?.name || 'UNIT';
    this.hud?.killfeed(aName, vName, team, team === 'blue' ? 'red' : 'blue', headshot, 'AR');
  }

  _weaponLabel() { return 'AR'; }

  end(reason) {
    if (this.state === 'over') return;
    this.state = 'over';
    this.endReason = reason;
    const playerScore = this.scores[this.playerTeam] || 0;
    const enemyScore = this.scores[otherTeam(this.playerTeam)] || 0;
    const win = playerScore > enemyScore ? 'win' : playerScore < enemyScore ? 'lose' : 'draw';
    this.result = win;
    this.audio.init?.();
    this.onEnd?.(win);
  }

  scoreboardData(playerName, bots) {
    const rows = [];
    rows.push({ name: playerName, team: this.playerTeam, kills: this.playerKills, deaths: this.playerDeaths, streak: this.playerStreak, me: true, ping: 12 });
    for (const b of bots) {
      rows.push({
        name: b.name, team: b.team,
        kills: b.kills || 0, deaths: b.deaths || 0, streak: b.streak || 0,
        me: false, ping: 18 + (b.id * 7) % 40,
        tierLabel: SKILL_TITLES[b.skillLevel ?? 0] || null,
      });
    }
    rows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    return rows;
  }
}
