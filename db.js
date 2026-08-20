const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'db.json');

const RANKS = [
  { emoji: '🧡', name: 'Jefatura Vision', id: '1409535481418350612', order: 0 },
  { emoji: '💚', name: 'UnderBoss', id: '1409535466562256958', order: 1 },
  { emoji: '🌸', name: 'Comandante', id: '1505654579394515085', order: 2 },
  { emoji: '🎀', name: 'Super Nenas', id: '1525313362009915552', order: 3 },
  { emoji: '❤️', name: 'Visionario', id: '1413980349242933432', order: 4 },
  { emoji: '🩵', name: 'Vision.Text', id: '1409535524640919724', order: 5 }
];

const DEFAULT_DB = {
  config: {
    PREFIX: '+',
    CANAL_JEFATURA: '1435349769596833946',
    CANAL_AVISOS: '1486092642042384404',
    CANAL_ASCENSOS: '1409535696854847528',
    CATEGORIA_AFOROS: '1483610707722240093',
    DIAS_ALERTA: 3,
    MAX_AVISOS_PARA_ASCENSO: 1
  },
  activity: {},
  warnings: {},
  inactivity: {},
  aforos: {},
  pendingPromotions: [],
  auditLog: []
};

class Database {
  constructor() {
    this.data = JSON.parse(JSON.stringify(DEFAULT_DB));
    this.init();
  }

  init() {
    try {
      if (fs.existsSync(DB_PATH)) {
        const content = fs.readFileSync(DB_PATH, 'utf-8');
        const loaded = JSON.parse(content);
        this.data.config = { ...DEFAULT_DB.config, ...loaded.config };
        this.data.activity = loaded.activity || {};
        this.data.warnings = loaded.warnings || {};
        this.data.inactivity = loaded.inactivity || {};
        this.data.aforos = loaded.aforos || {};
        this.data.pendingPromotions = loaded.pendingPromotions || [];
        this.data.auditLog = loaded.auditLog || [];
      }
    } catch (e) {
      console.error('Error loading DB:', e.message);
    }
  }

  save() {
    try {
      fs.writeFileSync(DB_PATH, JSON.stringify(this.data, null, 2));
    } catch (e) {
      console.error('Error saving DB:', e.message);
    }
  }

  getConfig(key) {
    return this.data.config[key];
  }

  setConfig(key, value) {
    this.data.config[key] = value;
    this.save();
  }

  getAllConfig() {
    return { ...this.data.config };
  }

  getRanks() {
    return RANKS;
  }

  getRankById(roleId) {
    return RANKS.find(r => r.id === roleId);
  }

  getHighestRank(member) {
    let highest = null;
    for (const rank of RANKS) {
      if (member.roles.cache.has(rank.id)) {
        if (!highest || rank.order < highest.order) {
          highest = rank;
        }
      }
    }
    return highest;
  }

  logActivity(userId, text, hours = 0, operativeName = '') {
    if (!this.data.activity[userId]) {
      this.data.activity[userId] = { entries: [], totalScore: 0, streak: 0, lastEntryDate: null };
    }

    const today = new Date().toISOString().split('T')[0];
    const entry = {
      date: today,
      text,
      hours,
      operative: operativeName,
      timestamp: Date.now()
    };

    this.data.activity[userId].entries.push(entry);
    this.data.activity[userId].lastEntryDate = today;
    this.updateScore(userId);
    this.save();

    return this.data.activity[userId];
  }

  updateScore(userId) {
    const user = this.data.activity[userId];
    if (!user) return;

    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    weekStart.setHours(0, 0, 0, 0);

    const weekEntries = user.entries.filter(e => new Date(e.date) >= weekStart);
    const daysActive = new Set(weekEntries.map(e => e.date)).size;
    const operativeCount = weekEntries.filter(e => e.operative).length;
    const totalHours = weekEntries.reduce((sum, e) => sum + (e.hours || 0), 0);
    const streak = this.calculateStreak(userId);

    const score = Math.min(100,
      (daysActive / 7) * 25 +
      (operativeCount / 3) * 25 +
      (totalHours / 15) * 25 +
      (streak / 7) * 25
    );

    user.totalScore = Math.round(score);
    user.streak = streak;
  }

  calculateStreak(userId) {
    const user = this.data.activity[userId];
    if (!user || !user.entries.length) return 0;

    const dates = [...new Set(user.entries.map(e => e.date))].sort().reverse();
    let streak = 0;
    let checkDate = new Date();
    checkDate.setHours(0, 0, 0, 0);

    for (const dateStr of dates) {
      const entryDate = new Date(dateStr + 'T00:00:00');
      const diffDays = Math.floor((checkDate - entryDate) / 86400000);

      if (diffDays === 0) {
        streak++;
        checkDate.setDate(checkDate.getDate() - 1);
      } else if (diffDays === 1 && streak > 0) {
        checkDate = new Date(entryDate);
        streak++;
        checkDate.setDate(checkDate.getDate() - 1);
      } else if (diffDays > 1) {
        break;
      }
    }

    return streak;
  }

  getActivity(userId) {
    return this.data.activity[userId] || { entries: [], totalScore: 0, streak: 0, lastEntryDate: null };
  }

  getTodayActivity(userId) {
    const user = this.data.activity[userId];
    if (!user) return null;
    const today = new Date().toISOString().split('T')[0];
    return user.entries.find(e => e.date === today) || null;
  }

  getWeekActivity(userId) {
    const user = this.data.activity[userId];
    if (!user) return [];

    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    weekStart.setHours(0, 0, 0, 0);

    return user.entries.filter(e => new Date(e.date) >= weekStart);
  }

  getAllActivity() {
    return this.data.activity;
  }

  addWarning(userId, reason, givenBy) {
    if (!this.data.warnings[userId]) {
      this.data.warnings[userId] = [];
    }

    this.data.warnings[userId].push({
      date: new Date().toISOString(),
      reason,
      givenBy,
      active: true
    });

    this.save();
    return this.data.warnings[userId];
  }

  getWarnings(userId) {
    return this.data.warnings[userId] || [];
  }

  getActiveWarnings(userId) {
    return (this.data.warnings[userId] || []).filter(w => w.active);
  }

  hasActiveWarnings(userId) {
    return this.getActiveWarnings(userId).length > 0;
  }

  removeLastWarning(userId) {
    const warnings = this.data.warnings[userId];
    if (!warnings || !warnings.length) return false;

    const activeIndex = warnings.findLastIndex(w => w.active);
    if (activeIndex === -1) return false;

    warnings[activeIndex].active = false;
    this.save();
    return true;
  }

  getAllActiveWarnings() {
    const result = [];
    for (const [userId, warnings] of Object.entries(this.data.warnings)) {
      const active = warnings.filter(w => w.active);
      if (active.length > 0) {
        result.push({ userId, count: active.length, warnings: active });
      }
    }
    return result;
  }

  setInactive(userId, days, reason = '') {
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + days);

    this.data.inactivity[userId] = {
      startDate: new Date().toISOString(),
      endDate: endDate.toISOString(),
      reason,
      days
    };

    this.save();
    return this.data.inactivity[userId];
  }

  setActive(userId) {
    delete this.data.inactivity[userId];
    this.save();
  }

  isInactive(userId) {
    const inactive = this.data.inactivity[userId];
    if (!inactive) return false;

    if (new Date() > new Date(inactive.endDate)) {
      this.setActive(userId);
      return false;
    }

    return true;
  }

  getInactiveMembers() {
    const result = [];
    for (const [userId, data] of Object.entries(this.data.inactivity)) {
      if (new Date() <= new Date(data.endDate)) {
        const remaining = Math.ceil((new Date(data.endDate) - new Date()) / 86400000);
        result.push({ userId, ...data, remainingDays: remaining });
      }
    }
    return result;
  }

  setAforo(userId, channelId, rankEmoji, rankName) {
    this.data.aforos[userId] = { channelId, rankEmoji, rankName };
    this.save();
  }

  getAforo(userId) {
    return this.data.aforos[userId] || null;
  }

  removeAforo(userId) {
    delete this.data.aforos[userId];
    this.save();
  }

  getAllAforos() {
    return this.data.aforos;
  }

  setPendingPromotions(promotions) {
    this.data.pendingPromotions = promotions;
    this.save();
  }

  getPendingPromotions() {
    return this.data.pendingPromotions;
  }

  removePendingPromotion(index) {
    this.data.pendingPromotions.splice(index, 1);
    this.save();
  }

  clearPendingPromotions() {
    this.data.pendingPromotions = [];
    this.save();
  }

  addAuditLog(action, details, userId = 'system', username = 'Sistema') {
    this.data.auditLog.push({
      action,
      details,
      userId,
      username,
      timestamp: new Date().toISOString()
    });

    if (this.data.auditLog.length > 1000) {
      this.data.auditLog = this.data.auditLog.slice(-1000);
    }

    this.save();
  }

  getAuditLog() {
    return this.data.auditLog;
  }

  resetWeeklyScores() {
    for (const userId of Object.keys(this.data.activity)) {
      this.data.activity[userId].entries = [];
      this.data.activity[userId].totalScore = 0;
      this.data.activity[userId].streak = 0;
    }
    this.save();
  }
}

module.exports = new Database();
