import { Router } from 'express';
import { clinicReport, finishFollowUp, recordVisit } from '../controllers/clinic.controller';
import { requireAuth, requirePermission } from '../middlewares/auth.middleware';
import { auditRequests } from '../middlewares/audit.middleware';

export const clinicRouter = Router();
clinicRouter.use(requireAuth, requirePermission('dashboard.view', 'appointments.view'), auditRequests);
clinicRouter.get('/work', clinicReport);
clinicRouter.patch('/visits/:id/outcome', requirePermission('clinic.work'), recordVisit);
clinicRouter.patch('/visits/:id/follow-up', requirePermission('clinic.work'), finishFollowUp);
