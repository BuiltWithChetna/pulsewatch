import mongoose from '../config/mongoose.js';

const RETENTION_SECONDS = 30 * 24 * 60 * 60;

const checkResultSchema = new mongoose.Schema({
  monitor: { type: mongoose.Schema.Types.ObjectId, ref: 'Monitor', required: true },
  at: { type: Date, required: true },
  ok: { type: Boolean, required: true },
  statusCode: Number,
  latencyMs: Number,
  error: String,
  // Made during a maintenance window, so it does not count towards uptime.
  maintenance: { type: Boolean, default: false },
});

checkResultSchema.index({ monitor: 1, at: -1 });
// MongoDB deletes raw results by itself after 30 days. DailyStat keeps the history.
checkResultSchema.index({ at: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

export const CheckResult = mongoose.model('CheckResult', checkResultSchema);
