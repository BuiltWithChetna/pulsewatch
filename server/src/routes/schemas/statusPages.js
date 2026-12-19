import { z } from 'zod';
import { objectId } from '../../middleware/validate.js';
import { PHASES } from '../../models/StatusUpdate.js';

const pageFields = z.object({
  slug: z
    .string()
    .trim()
    .min(3, 'Use at least 3 characters')
    .max(50, 'Use at most 50 characters')
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single dashes'),
  title: z.string().trim().min(1, 'Enter a title').max(100, 'Use at most 100 characters'),
  description: z.string().trim().max(300, 'Use at most 300 characters'),
  monitors: z
    .array(objectId)
    .max(100, 'Use at most 100 monitors')
    .transform((ids) => [...new Set(ids)]),
  published: z.boolean(),
});

export const createStatusPageBody = pageFields
  .partial({ description: true, published: true })
  .required({ monitors: true });
export const updateStatusPageBody = pageFields.partial();

const updateFields = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(100, 'Use at most 100 characters'),
  message: z.string().trim().min(1, 'Enter a message').max(2000, 'Use at most 2000 characters'),
  phase: z.enum(PHASES, 'Choose a phase'),
});

export const createUpdateBody = updateFields;
export const editUpdateBody = updateFields.partial();
export const updateParams = z.object({ id: objectId, updateId: objectId });
