import request from 'supertest';
import { randomUUID } from 'crypto';
import app from '../src/app';
import { prisma } from '../src/services/db.service';
import { bearer, createStaff, TestStaff } from './helpers/auth';
import { bookableSlot } from './helpers/time';

jest.mock('../src/services/google-calendar.service');
jest.mock('../src/services/sms.service');
jest.mock('../src/services/email.service');

describe('Clinic work from assignment through weekly reporting', () => {
  const tenantId = randomUUID();
  const otherId = randomUUID();
  const generalId = randomUUID();
  let admin: TestStaff, doctor: TestStaff, colleague: TestStaff, other: TestStaff, loose: TestStaff, general: TestStaff;
  let employeeId: string;
  let appointmentId: string;
  const report = (who: TestStaff, query = '') => request(app).get('/api/v1/clinic/work?start=2024-10-28' + query).set(bearer(who));
  const outcome = (who: TestStaff, body: object) => request(app).patch('/api/v1/clinic/visits/' + appointmentId + '/outcome').set(bearer(who)).send(body);
  const finish = (who: TestStaff) => request(app).patch('/api/v1/clinic/visits/' + appointmentId + '/follow-up').set(bearer(who));

  beforeAll(async () => {
    await prisma.tenant.createMany({ data: [
      { id: tenantId, name: 'Test clinic', industry: 'HEALTHCARE' },
      { id: otherId, name: 'Other clinic', industry: 'HEALTHCARE' },
      { id: generalId, name: 'Other industry', industry: 'GENERAL' },
    ] });
    admin = await createStaff(tenantId);
    other = await createStaff(otherId);
    general = await createStaff(generalId);
    [doctor, colleague, loose] = await Promise.all(Array.from({ length: 3 }, () => createStaff(tenantId, 'PROVIDER')));
    const linked = await Promise.all([doctor, colleague].map(async (user, i) => {
      const employee = await prisma.employee.create({ data: { tenantId, code: 'TEST-' + i, fullName: 'Test doctor ' + i, isBookable: true } });
      await prisma.user.updateMany({ where: { id: user.id, tenantId }, data: { employeeId: employee.id } });
      return employee.id;
    }));
    employeeId = linked[0];
  });
  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, otherId, generalId] } } });
  });

  it('books a visit through the staff API and scopes its outcome, follow-up and drill-down to the assignee', async () => {
    const booked = await request(app).post('/api/v1/appointments').set(bearer(admin)).send({
      dateTime: bookableSlot().toISOString(), customerName: 'Test patient', customerPhone: '5550101234', employeeId,
    });
    expect(booked.status).toBe(201);
    appointmentId = booked.body.data.id;
    expect((await outcome(doctor, { status: 'COMPLETED' })).status).toBe(409);
    // Move the test visit into a known past week to simulate the appointment taking place.
    await prisma.appointment.updateMany({ where: { id: appointmentId, tenantId }, data: { appointmentDateTime: new Date('2024-11-01T15:00:00Z') } });
    expect((await report(doctor)).body.data.visits[0].id).toBe(appointmentId);
    const mix = await report(admin, '&service=uncategorized');
    expect(mix.body.data.services).toEqual([{ id: 'uncategorized', name: 'Uncategorized', total: 1 }]);
    expect(mix.body.data.total).toBe(1);
    expect((await report(admin, '&service=' + randomUUID())).body.data.total).toBe(0);
    for (const user of [colleague, other, loose]) {
      const hidden = await report(user, '&employeeId=' + employeeId);
      expect(hidden.body.data.total).toBe(0);
      expect(hidden.body.data.services).toEqual([]);
      expect((await outcome(user, { status: 'NO_SHOW' })).status).toBe(409);
    }
    expect((await request(app).get('/api/v1/calendar/feed-links').set(bearer(loose))).body.data.links).toEqual([]);
    expect((await outcome(doctor, { status: 'COMPLETED', followUp: { title: 'Call back', due: '2024-11-04' } })).status).toBe(200);
    expect((await outcome(doctor, { status: 'NO_SHOW' })).status).toBe(409);
    const adminView = await report(admin, '&filter=COMPLETED&day=2024-11-01');
    expect(adminView.body.data.days.find((d: { date: string }) => d.date === '2024-11-01').completed).toBe(1);
    expect(adminView.body.data.visits.map((v: { id: string }) => v.id)).toEqual([appointmentId]);
    const nextWeek = await request(app).get('/api/v1/clinic/work?start=2024-11-04&filter=FOLLOW_UP').set(bearer(doctor));
    expect(nextWeek.body.data.total).toBe(1);
    expect(nextWeek.body.data.visits[0].followUpTitle).toBe('Call back');
    for (const user of [colleague, other]) {
      expect((await report(user, '&filter=FOLLOW_UP')).body.data.openTasks).toBe(0);
      expect((await finish(user)).status).toBe(409);
    }
    expect((await finish(doctor)).status).toBe(200);
    expect((await report(admin, '&filter=FOLLOW_UP')).body.data.total).toBe(0);
    expect((await report(admin, '&filter=COMPLETED')).body.data.total).toBe(1);
  });

  it('validates filters and outcomes, and limits the workspace to healthcare', async () => {
    expect((await report(admin, '&page=0')).status).toBe(400);
    expect((await report(admin, '&day=2024-11-20')).status).toBe(400);
    expect((await outcome(doctor, { status: 'SCHEDULED' })).status).toBe(400);
    expect((await request(app).patch('/api/v1/clinic/visits/invalid/follow-up').set(bearer(admin))).status).toBe(400);
    expect((await report(general)).status).toBe(404);
  });
});
