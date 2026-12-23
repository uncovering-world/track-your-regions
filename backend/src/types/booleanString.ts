import { z } from 'zod/v4';

/** A flag in a query string, where it arrives as the word: false where it is not named. */
export const booleanStringSchema = z.enum(['true', 'false']).default('false');
