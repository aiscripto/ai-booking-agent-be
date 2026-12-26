import crypto from 'crypto';
import { config } from '../config';
import { prisma } from './db.service';
import { SLOT_MINUTES } from './appointment.service';
import { dayBoundsUtc, todayIn } from './availability.service';
import { TenantScheduleService } from './tenant-schedule.service';
import { ConsultantService } from './consultants/consultant.service';

/**
 * Signed, read-only calendar feed tokens and RFC 5545 (.ics) builder.
 *
 * Token format: base64url(JSON { t: tenantId, e?: employeeId }).base64url(HMAC-SHA256)
 * Derived key uses JWT_SECRET so no database schema change is required.
 */

export interface CalendarFeedPayload {
  tenantId: string;
  employeeId: string | null;
}

export interface CalendarFeedLink {
  label: string;
  employeeId: string | null;
  icsUrl: string;
  webUrl: string;
}

function signingKey(): Buffer {
  return crypto.createHash('sha256').update(`calendar-feed:${config.JWT_SECRET}`).digest();
}

function hmac(input: string): Buffer {
  return crypto.createHmac('sha256', signingKey()).update(input).digest();
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export class CalendarFeedService {
  /** Creates a signed, URL-safe token scoped to one tenant and optional consultant. */
  public static signToken(tenantId: string, employeeId: string | null = null): string {
    const body: { t: string; e?: string } = employeeId ? { t: tenantId, e: employeeId } : { t: tenantId };
    const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    const sig = hmac(encoded).toString('base64url');
    return `${encoded}.${sig}`;
  }

  /** Verifies a signed token and returns its scope, or null when tampered/invalid. */
  public static verifyToken(token: string): CalendarFeedPayload | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sigRaw] = parts;
    if (!encoded || !sigRaw) return null;

    let given: Buffer;
    try {
      given = Buffer.from(sigRaw, 'base64url');
    } catch {
      return null;
    }
    const expected = hmac(encoded);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!parsed || typeof parsed !== 'object') return null;
      const obj = parsed as { t?: unknown; e?: unknown };
      if (typeof obj.t !== 'string' || !obj.t) return null;
      if (obj.e !== undefined && typeof obj.e !== 'string') return null;
      return { tenantId: obj.t, employeeId: obj.e ?? null };
    } catch {
      return null;
    }
  }

  /** Builds the real subscribe (.ics) and read-only web share links for the signed-in user's tenant. */
  public static async getFeedLinks(
    tenantId: string,
    baseUrl: string,
    ownEmployeeId: string | null = null
  ): Promise<CalendarFeedLink[]> {
    const origin = baseUrl.replace(/\/+$/, '');
    const build = (label: string, employeeId: string | null): CalendarFeedLink => {
      const token = this.signToken(tenantId, employeeId);
      return {
        label,
        employeeId,
        icsUrl: `${origin}/api/v1/calendar/feed/${token}.ics`,
        webUrl: `${origin}/#calendar-share=${token}`,
      };
    };

    if (ownEmployeeId) {
      const me = await prisma.employee.findFirst({
        where: { id: ownEmployeeId, tenantId, isActive: true },
        select: { id: true, fullName: true },
      });
      return me ? [build(`${me.fullName} (My calendar)`, me.id)] : [];
    }

    const links: CalendarFeedLink[] = [build('All bookings (Clinic calendar)', null)];
    const consultants = await ConsultantService.list(tenantId);
    for (const c of consultants) {
      links.push(build(c.fullName, c.id));
    }
    return links;
  }

  /** Builds an RFC 5545 (.ics) feed of real scheduled appointments (no phone/email PII). */
  public static async buildIcs(tenantId: string, employeeId: string | null = null): Promise<{ filename: string; content: string } | null> {
    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId },
      select: { name: true },
    });
    if (!tenant) return null;

    let calName = tenant.name;
    let filenameSlug = 'clinic-calendar';
    if (employeeId) {
      const emp = await prisma.employee.findFirst({
        where: { id: employeeId, tenantId },
        select: { fullName: true },
      });
      if (!emp) return null;
      calName = `${tenant.name} - ${emp.fullName}`;
      filenameSlug = emp.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'consultant-calendar';
    }

    const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const to = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    const rows = await prisma.appointment.findMany({
      where: {
        tenantId,
        status: 'SCHEDULED',
        appointmentDateTime: { gte: from, lte: to },
        ...(employeeId ? { employeeId } : {}),
      },
      orderBy: { appointmentDateTime: 'asc' },
      take: 1000,
      select: {
        id: true,
        appointmentDateTime: true,
        status: true,
        employee: { select: { fullName: true } },
        category: { select: { name: true } },
      },
    });

    const nowStamp = formatIcsUtc(new Date());
    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//VoiceAgent Booking//Calendar Feed//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText(calName)}`,
      'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
      'X-PUBLISHED-TTL:PT15M',
    ];

    for (const row of rows) {
      const start = row.appointmentDateTime;
      const end = new Date(start.getTime() + SLOT_MINUTES * 60000);
      const who = row.employee?.fullName ? ` - ${row.employee.fullName}` : '';
      const what = row.category?.name ?? 'Appointment';
      const summary = `${what}${who} (Booked)`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${row.id}@voice-agent-booking`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART:${formatIcsUtc(start)}`,
        `DTEND:${formatIcsUtc(end)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `STATUS:${row.status === 'SCHEDULED' ? 'CONFIRMED' : 'TENTATIVE'}`,
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR', '');
    return {
      filename: `${filenameSlug}.ics`,
      content: lines.join('\r\n'),
    };
  }

  /**
   * Read-only public schedule for one day (safe to open from any browser).
   * Returns only time, status, consultant name, and service name — never customer PII.
   */
  public static async getPublicSchedule(
    tenantId: string,
    employeeId: string | null = null,
    date?: string
  ): Promise<{
    businessName: string;
    scopeName: string;
    date: string;
    timeZone: string;
    appointments: Array<{
      id: string;
      startIso: string;
      endIso: string;
      status: string;
      consultantName: string | null;
      serviceName: string | null;
    }>;
  } | null> {
    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId },
      select: { name: true },
    });
    if (!tenant) return null;

    let scopeName = 'All consultants';
    if (employeeId) {
      const emp = await prisma.employee.findFirst({
        where: { id: employeeId, tenantId },
        select: { fullName: true },
      });
      if (!emp) return null;
      scopeName = emp.fullName;
    }

    const schedule = await TenantScheduleService.get(tenantId);
    const targetDate = date || todayIn(schedule.timeZone);
    const { start, end } = dayBoundsUtc(targetDate, schedule.timeZone);

    const rows = await prisma.appointment.findMany({
      where: {
        tenantId,
        status: 'SCHEDULED',
        appointmentDateTime: { gte: start, lt: end },
        ...(employeeId ? { employeeId } : {}),
      },
      orderBy: { appointmentDateTime: 'asc' },
      take: 500,
      select: {
        id: true,
        appointmentDateTime: true,
        status: true,
        employee: { select: { fullName: true } },
        category: { select: { name: true } },
      },
    });

    return {
      businessName: tenant.name,
      scopeName,
      date: targetDate,
      timeZone: schedule.timeZone,
      appointments: rows.map((row) => ({
        id: row.id,
        startIso: row.appointmentDateTime.toISOString(),
        endIso: new Date(row.appointmentDateTime.getTime() + SLOT_MINUTES * 60000).toISOString(),
        status: row.status,
        consultantName: row.employee?.fullName ?? null,
        serviceName: row.category?.name ?? null,
      })),
    };
  }
}
