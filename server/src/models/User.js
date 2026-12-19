import mongoose from '../config/mongoose.js';

export const ROLES = ['admin', 'member'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'member' },
    // Part of every login token. Raising it signs the user out everywhere.
    tokenVersion: { type: Number, default: 0 },
    // Set only on the account created by first-time setup.
    bootstrap: { type: Boolean },
  },
  { timestamps: true },
);

// Only one document may have bootstrap: true, so two people who open a fresh
// install at the same moment cannot both become admin.
userSchema.index(
  { bootstrap: 1 },
  { unique: true, partialFilterExpression: { bootstrap: true } },
);

export const User = mongoose.model('User', userSchema);
