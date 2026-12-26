import { CalendarFeedService } from '../src/services/calendar-feed.service';

describe('CalendarFeedService token signing', () => {
  const tenantId = '9eb441c7-f788-4137-8043-d4d7c3080879';
  const employeeId = '186c08d8-fc76-4a8a-9069-38eb7cbd251c';

  it('signs and verifies a clinic-level token', () => {
    const token = CalendarFeedService.signToken(tenantId);
    const parsed = CalendarFeedService.verifyToken(token);
    expect(parsed).toEqual({ tenantId, employeeId: null });
  });

  it('signs and verifies a consultant-scoped token', () => {
    const token = CalendarFeedService.signToken(tenantId, employeeId);
    const parsed = CalendarFeedService.verifyToken(token);
    expect(parsed).toEqual({ tenantId, employeeId });
  });

  it('rejects tampered tokens', () => {
    const token = CalendarFeedService.signToken(tenantId);
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    expect(CalendarFeedService.verifyToken(tampered)).toBeNull();
  });

  it('rejects malformed tokens', () => {
    expect(CalendarFeedService.verifyToken('not-a-valid-token')).toBeNull();
    expect(CalendarFeedService.verifyToken('')).toBeNull();
  });
});
