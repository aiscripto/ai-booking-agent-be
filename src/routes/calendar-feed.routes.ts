import { Router } from 'express';
import { CalendarFeedController } from '../controllers/calendar-feed.controller';
import { requireAuth, requirePermission } from '../middlewares/auth.middleware';

const router = Router();

// Authenticated: get copyable .ics subscription URLs and read-only web calendar links
router.get('/feed-links', requireAuth, requirePermission('appointments.view'), CalendarFeedController.getFeedLinks);

// Public (protected by HMAC-signed token): iCal subscription feed for Google/Apple/Outlook
router.get('/feed/:token.ics', CalendarFeedController.getIcsFeed);

// Public (protected by HMAC-signed token): read-only day schedule JSON (no customer PII)
router.get('/public/:token', CalendarFeedController.getPublicSchedule);

export const calendarFeedRouter = router;
