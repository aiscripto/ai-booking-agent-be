import { z } from 'zod';
import { isRealDate } from '../services/availability.service';

const calendarDate = z.string().refine(isRealDate, 'Choose a real calendar date.');
export const clinicReportQuery = z.object({
  start: calendarDate,
  day: calendarDate.optional(),
  service: z.union([z.string().uuid(), z.literal('uncategorized')]).optional(),
  employeeId: z.string().uuid().optional(),
  filter: z.enum(['ALL', 'SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'FOLLOW_UP']).default('ALL'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
}).strict();
export type ClinicReportQuery = z.infer<typeof clinicReportQuery>;

export const visitParams = z.object({ id: z.string().uuid() });
export const visitOutcome = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('COMPLETED'),
    followUp: z.object({ title: z.string().trim().min(1).max(160), due: calendarDate }).strict().optional(),
  }).strict(),
  z.object({ status: z.literal('NO_SHOW') }).strict(),
]);
export type VisitOutcome = z.infer<typeof visitOutcome>;
