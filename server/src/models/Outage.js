import mongoose from '../config/mongoose.js';

const outageSchema = new mongoose.Schema({
  monitor: { type: mongoose.Schema.Types.ObjectId, ref: 'Monitor', required: true },
  startedAt: { type: Date, required: true },
  resolvedAt: Date,
  firstError: String,
  failedChecks: { type: Number, default: 0 },
  // true while ongoing, removed once resolved.
  open: { type: Boolean },
});

// At most one open outage per monitor. This index, not application code, is what
// decides the winner when two checks cross the failure threshold together.
outageSchema.index(
  { monitor: 1 },
  { unique: true, partialFilterExpression: { open: true } },
);
outageSchema.index({ monitor: 1, startedAt: -1 });

export const Outage = mongoose.model('Outage', outageSchema);
