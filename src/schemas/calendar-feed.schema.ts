import { z } from 'zod';
import { isRealDate } from '../services/availability.service';

export const calendarTokenParamSchema = z.object({
  token: z.string().min(10, { message: 'Invalid calendar token.' }).max(512),
});

export const publicCalendarQuerySchema = z.object({
  date: z
    .string()
    .optional()
    .refine((d) => d === undefined || isRealDate(d), { message: 'date must be a real date written YYYY-MM-DD.' }),
});

export type CalendarTokenParam = z.infer<typeof calendarTokenParamSchema>;
export type PublicCalendarQuery = z.infer<typeof publicCalendarQuerySchema>;
