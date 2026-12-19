import { z } from 'zod';

const isHttpUrl = (value) => ['http:', 'https:'].includes(URL.parse(value)?.protocol);
const hasCredentials = (value) => Boolean(URL.parse(value)?.username || URL.parse(value)?.password);

export const httpUrl = z
  .string()
  .trim()
  .max(2000, 'This URL is too long')
  .refine(isHttpUrl, 'Enter a full address starting with http:// or https://')
  .refine((value) => !hasCredentials(value), 'A URL with a username or password is not supported');

export const requiredName = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(100, 'Use at most 100 characters');
