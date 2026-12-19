import mongoose from '../config/mongoose.js';

const RETENTION_SECONDS = 400 * 24 * 60 * 60;

/**
 * One small document per monitor per UTC day, updated on every check. Long-range
 * uptime reads these instead of thousands of raw check results.
 */
const dailyStatSchema = new mongoose.Schema({
  monitor: { type: mongoose.Schema.Types.ObjectId, ref: 'Monitor', required: true },
  day: { type: String, required: true }, // 'YYYY-MM-DD'
  checks: { type: Number, default: 0 },
  okChecks: { type: Number, default: 0 },
  // Of successful checks only: a timeout says nothing about normal speed.
  latencySum: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

dailyStatSchema.index({ monitor: 1, day: 1 }, { unique: true });
dailyStatSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

export const DailyStat = mongoose.model('DailyStat', dailyStatSchema);
