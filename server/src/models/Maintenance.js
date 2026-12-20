import mongoose from '../config/mongoose.js';

const { ObjectId } = mongoose.Schema.Types;

const maintenanceSchema = new mongoose.Schema(
  {
    monitors: [{ type: ObjectId, ref: 'Monitor' }],
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    note: { type: String, default: '' },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

maintenanceSchema.index({ monitors: 1, endsAt: 1 });

export const Maintenance = mongoose.model('Maintenance', maintenanceSchema);
