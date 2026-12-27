import { Prisma } from '@prisma/client';
import { prisma } from './db.service';
import type { AuthContext } from './auth.service';
import type { ClinicReportQuery, VisitOutcome } from '../schemas/clinic.schema';
import { dayBoundsUtc, todayIn } from './availability.service';
import { TenantScheduleService } from './tenant-schedule.service';
import { AdminError } from './admin/admin-error';

const pageSize = 25;
const detailFields = {
  id: true, customerName: true, appointmentDateTime: true, status: true,
  completedAt: true, followUpTitle: true, followUpDue: true, followUpDoneAt: true,
  employee: { select: { id: true, fullName: true } }, category: { select: { name: true } },
} satisfies Prisma.AppointmentSelect;

function plusDays(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function scope(auth: AuthContext): Promise<Prisma.AppointmentWhereInput> {
  const tenant = await prisma.tenant.findUnique({ where: { id: auth.tenantId }, select: { industry: true } });
  if (tenant?.industry !== 'HEALTHCARE') throw new AdminError('Clinic workspace unavailable.', 404);
  if (!auth.permissions.includes('appointments.own_only')) return { tenantId: auth.tenantId };
  if (!auth.employeeId) return { tenantId: auth.tenantId, id: { in: [] } };
  return { tenantId: auth.tenantId, employeeId: auth.employeeId };
}

export class ClinicService {
  static async report(auth: AuthContext, query: ClinicReportQuery) {
    const access = await scope(auth);
    const { timeZone } = await TenantScheduleService.get(auth.tenantId);
    const last = plusDays(query.start, 6);
    if (query.day && (query.day < query.start || query.day > last)) throw new AdminError('Day is outside this week.');
    const doctorScope: Prisma.AppointmentWhereInput = {
      tenantId: auth.tenantId, AND: [access, query.employeeId ? { employeeId: query.employeeId } : {}],
    };
    const base = { ...doctorScope, ...(query.service ? { categoryId: query.service === 'uncategorized' ? null : query.service } : {}) };
    const week = { gte: dayBoundsUtc(query.start, timeZone).start, lt: dayBoundsUtc(last, timeZone).end };
    const period = query.day ? dayBoundsUtc(query.day, timeZone) : null;
    const outstanding = { ...base, status: 'COMPLETED', followUpDue: { not: null }, followUpDoneAt: null };
    const where = query.filter === 'FOLLOW_UP' ? outstanding : {
      ...base, appointmentDateTime: period ? { gte: period.start, lt: period.end } : week,
      ...(query.filter === 'ALL' ? {} : { status: query.filter }),
    };
    const weeklyGroups = prisma.appointment.groupBy({
      by: ['appointmentDateTime', 'status'], where: { ...base, appointmentDateTime: week }, _count: { _all: true },
    });
    const serviceGroups = prisma.appointment.groupBy({
      by: ['categoryId'], where: { ...doctorScope, appointmentDateTime: week }, _count: { _all: true },
    });
    const [groups, openTasks, total, visits, serviceTotals, categories] = await prisma.$transaction([
      weeklyGroups,
      prisma.appointment.count({ where: { ...outstanding, tenantId: auth.tenantId } }),
      prisma.appointment.count({ where: { ...where, tenantId: auth.tenantId } }),
      prisma.appointment.findMany({
        where: { ...where, tenantId: auth.tenantId }, select: detailFields, take: pageSize, skip: (query.page - 1) * pageSize,
        orderBy: query.filter === 'FOLLOW_UP' ? [{ followUpDue: 'asc' }, { id: 'asc' }] : [{ appointmentDateTime: 'asc' }, { id: 'asc' }],
      }),
      serviceGroups,
      prisma.serviceCategory.findMany({
        where: { tenantId: auth.tenantId, appointments: { some: { ...doctorScope, appointmentDateTime: week } } },
        select: { id: true, name: true },
      }),
    ], { isolationLevel: 'RepeatableRead' });
    const days = Array.from({ length: 7 }, (_, offset) => ({
      date: plusDays(query.start, offset), total: 0, completed: 0, scheduled: 0, noShow: 0, cancelled: 0,
    }));
    for (const group of groups) {
      const date = todayIn(timeZone, group.appointmentDateTime);
      const day = days.find(d => d.date === date);
      if (!day) continue;
      const n = group._count._all;
      day.total += n;
      if (group.status === 'COMPLETED') day.completed += n;
      if (group.status === 'SCHEDULED') day.scheduled += n;
      if (group.status === 'NO_SHOW') day.noShow += n;
      if (group.status === 'CANCELLED') day.cancelled += n;
    }
    const names = new Map(categories.map(category => [category.id, category.name]));
    const services = serviceTotals.map(group => ({
      id: group.categoryId ?? 'uncategorized',
      name: (group.categoryId && names.get(group.categoryId)) || 'Uncategorized',
      total: group._count._all,
    })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    return { timeZone, days, services, openTasks, total, pageSize, visits };
  }

  static async record(auth: AuthContext, id: string, outcome: VisitOutcome) {
    const access = await scope(auth);
    const now = new Date();
    const followUp = outcome.status === 'COMPLETED' ? outcome.followUp : undefined;
    const result = await prisma.appointment.updateMany({
      where: { tenantId: auth.tenantId, AND: [access], id, status: 'SCHEDULED',
        appointmentDateTime: { lte: now }, ...(followUp ? { employeeId: { not: null } } : {}) },
      data: { status: outcome.status, completedAt: outcome.status === 'COMPLETED' ? now : null,
        followUpTitle: followUp?.title, followUpDue: followUp ? new Date(followUp.due + 'T00:00:00Z') : undefined },
    });
    if (!result.count) throw new AdminError('Visit unavailable. Choose a scheduled visit that has started and assign a doctor before adding a follow-up.', 409);
  }

  static async finishFollowUp(auth: AuthContext, id: string) {
    const access = await scope(auth);
    const result = await prisma.appointment.updateMany({
      where: { tenantId: auth.tenantId, AND: [access], id, status: 'COMPLETED', followUpDue: { not: null }, followUpDoneAt: null },
      data: { followUpDoneAt: new Date() },
    });
    if (!result.count) throw new AdminError('This follow-up is unavailable or already finished.', 409);
  }
}
