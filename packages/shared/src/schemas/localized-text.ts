import { z } from 'zod';

/** Menu content stored per locale. `en` is required and is the fallback. */
export const localizedTextSchema = z.object({
  en: z.string().trim().min(1),
  rw: z.string().trim().min(1).optional(),
  fr: z.string().trim().min(1).optional(),
});

export type LocalizedText = z.infer<typeof localizedTextSchema>;
