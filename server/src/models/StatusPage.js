import mongoose from '../config/mongoose.js';

const statusPageSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    // Shown on the page in this order.
    monitors: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Monitor' }],
    published: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const StatusPage = mongoose.model('StatusPage', statusPageSchema);
