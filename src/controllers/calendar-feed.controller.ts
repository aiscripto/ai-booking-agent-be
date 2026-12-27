import { Request, Response, NextFunction } from 'express';
import { calendarTokenParamSchema, publicCalendarQuerySchema } from '../schemas/calendar-feed.schema';
import { CalendarFeedService } from '../services/calendar-feed.service';
import { isOwnOnly } from '../middlewares/audit.middleware';

export class CalendarFeedController {
  /** Authenticated: returns real .ics and read-only web share links for this tenant. */
  public static async getFeedLinks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tenantId = req.auth!.tenantId;
      const ownEmployeeId = isOwnOnly(req.auth!.permissions) ? req.auth!.employeeId ?? null : null;
      if (isOwnOnly(req.auth!.permissions) && !ownEmployeeId) {
        res.json({ status: 'success', data: { links: [] } });
        return;
      }
      const protocol = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : req.protocol;
      const host = req.get('x-forwarded-host') || req.get('host') || 'localhost';
      const baseUrl = `${protocol}://${host}`;

      const links = await CalendarFeedService.getFeedLinks(tenantId, baseUrl, ownEmployeeId);
      res.status(200).json({ status: 'success', data: { links } });
    } catch (error) {
      next(error);
    }
  }

  /** Public (signed token): serves an RFC 5545 .ics calendar feed. */
  public static async getIcsFeed(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const paramValidation = calendarTokenParamSchema.safeParse(req.params);
      if (!paramValidation.success) {
        res.status(400).json({ status: 'error', message: 'Invalid calendar token.' });
        return;
      }

      const payload = CalendarFeedService.verifyToken(paramValidation.data.token);
      if (!payload) {
        res.status(404).json({ status: 'error', message: 'Calendar feed not found.' });
        return;
      }

      const feed = await CalendarFeedService.buildIcs(payload.tenantId, payload.employeeId);
      if (!feed) {
        res.status(404).json({ status: 'error', message: 'Calendar feed not found.' });
        return;
      }

      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', `inline; filename="${feed.filename}"`);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.status(200).send(feed.content);
    } catch (error) {
      next(error);
    }
  }

  /** Public (signed token): serves a read-only JSON schedule for one day (no customer PII). */
  public static async getPublicSchedule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const paramValidation = calendarTokenParamSchema.safeParse(req.params);
      if (!paramValidation.success) {
        res.status(400).json({ status: 'error', message: 'Invalid calendar token.' });
        return;
      }
      const queryValidation = publicCalendarQuerySchema.safeParse(req.query);
      if (!queryValidation.success) {
        res.status(400).json({ status: 'error', message: 'Invalid date.', errors: queryValidation.error.format() });
        return;
      }

      const payload = CalendarFeedService.verifyToken(paramValidation.data.token);
      if (!payload) {
        res.status(404).json({ status: 'error', message: 'Calendar link not found.' });
        return;
      }

      const schedule = await CalendarFeedService.getPublicSchedule(
        payload.tenantId,
        payload.employeeId,
        queryValidation.data.date
      );
      if (!schedule) {
        res.status(404).json({ status: 'error', message: 'Calendar link not found.' });
        return;
      }

      res.status(200).json({ status: 'success', data: schedule });
    } catch (error) {
      next(error);
    }
  }
}
