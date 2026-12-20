import mongoose from '../config/mongoose.js';

export const PHASES = ['investigating', 'identified', 'monitoring', 'resolved'];

/** A note an admin writes for visitors of a status page. */
const statusUpdateSchema = new mongoose.Schema(
  {
    page: { type: mongoose.Schema.Types.ObjectId, ref: 'StatusPage', required: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    phase: { type: String, enum: PHASES, required: true },
  },
  { timestamps: true },
);

statusUpdateSchema.index({ page: 1, createdAt: -1 });

export const StatusUpdate = mongoose.model('StatusUpdate', statusUpdateSchema);
