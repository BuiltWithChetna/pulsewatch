import mongoose from '../config/mongoose.js';

export const METHODS = ['GET', 'HEAD', 'POST'];

const { ObjectId } = mongoose.Schema.Types;

const monitorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    method: { type: String, enum: METHODS, default: 'GET' },
    // A list rather than a Map, because Map keys cannot contain dots.
    headers: [{ _id: false, name: String, value: String }],
    expectedStatus: {
      min: { type: Number, default: 200 },
      max: { type: Number, default: 299 },
    },
    keyword: { type: String, default: '' },
    intervalSec: { type: Number, default: 60 },
    timeoutMs: { type: Number, default: 10_000 },
    failThreshold: { type: Number, default: 2 },
    recoverThreshold: { type: Number, default: 1 },
    tags: [String],
    channels: [{ type: ObjectId, ref: 'Channel' }],
    createdBy: { type: ObjectId, ref: 'User' },

    paused: { type: Boolean, default: false },

    // Everything below is written by the check engine, never by the API.
    state: { type: String, enum: ['pending', 'up', 'down'], default: 'pending' },
    consecutiveFails: { type: Number, default: 0 },
    consecutiveOks: { type: Number, default: 0 },
    // Time of the first failure in the current run of failures.
    failingSince: Date,
    lastCheckedAt: Date,
    lastLatencyMs: Number,
    lastError: String,
    nextCheckAt: { type: Date, default: Date.now },
    sslCheckedAt: Date,
    sslExpiresAt: Date,
  },
  {
    timestamps: true,
    // save() fails if someone else saved the monitor since it was loaded. Rules
    // that span several fields, such as which site may receive the saved headers,
    // would otherwise be checked against values that are already outdated.
    // The check engine is not affected: it uses atomic updates, not save().
    optimisticConcurrency: true,
  },
);

// Serves the scheduler's question: "which running monitor is due next?"
monitorSchema.index({ paused: 1, nextCheckAt: 1 });

export const Monitor = mongoose.model('Monitor', monitorSchema);
