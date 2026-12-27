import type { RequestHandler } from 'express';
import { clinicReportQuery, visitOutcome, visitParams } from '../schemas/clinic.schema';
import { ClinicService } from '../services/clinic.service';

export const clinicReport: RequestHandler = async (req, res, next) => {
  const input = clinicReportQuery.safeParse(req.query);
  if (!input.success) { res.status(400).json({ status: 'error', message: 'Invalid report filters.' }); return; }
  try {
    const data = await ClinicService.report(req.auth!, input.data);
    res.json({ status: 'success', data });
  } catch (err) { next(err); }
};

export const recordVisit: RequestHandler = async (req, res, next) => {
  res.locals.audit = { entityType: 'appointment', details: {} };
  const params = visitParams.safeParse(req.params);
  const input = visitOutcome.safeParse(req.body);
  if (!params.success || !input.success) { res.status(400).json({ status: 'error', message: 'Invalid visit outcome or follow-up.' }); return; }
  try {
    await ClinicService.record(req.auth!, params.data.id, input.data);
    res.locals.audit.details = { outcome: input.data.status };
    res.json({ status: 'success', data: null });
  } catch (err) { next(err); }
};

export const finishFollowUp: RequestHandler = async (req, res, next) => {
  const params = visitParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ status: 'error', message: 'Invalid visit.' }); return; }
  try {
    await ClinicService.finishFollowUp(req.auth!, params.data.id);
    res.json({ status: 'success', data: null });
  } catch (err) { next(err); }
};
