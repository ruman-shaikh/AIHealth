import { z } from 'zod';
const day = z.string().date();
export const task = z.object({
  patient: z.string(),
  title: z.string().trim().min(1).max(120),
  due: day,
  priority: z.enum(['High', 'Normal', 'Low']),
});
export const visit = z.object({
  patient: z.string(),
  reason: z.string().trim().min(1).max(60),
  date: day,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export const visitStatus = z.object({ status: z.enum(['Checked in', 'Completed', 'Cancelled']) });
