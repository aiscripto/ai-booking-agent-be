import { DEFAULT_LOCALIZATION, localizationSchema, normalizeLocalization } from '../src/config/localization';

describe('localization settings', () => {
  it('returns defaults for null or invalid stored JSON', () => {
    expect(normalizeLocalization(null)).toEqual(DEFAULT_LOCALIZATION);
    expect(normalizeLocalization(undefined)).toEqual(DEFAULT_LOCALIZATION);
    expect(normalizeLocalization({ locale: 'invalid-locale' })).toEqual(DEFAULT_LOCALIZATION);
  });

  it('accepts valid regional settings', () => {
    const parsed = localizationSchema.parse({
      locale: 'en-PK',
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
      firstDayOfWeek: 'sunday',
      currency: 'PKR',
      currencyDisplay: 'code',
      numberFormat: 'dot',
      phoneCountryCode: '+92',
    });
    expect(parsed.currency).toBe('PKR');
    expect(parsed.timeFormat).toBe('24h');
    expect(parsed.phoneCountryCode).toBe('+92');
  });

  it('rejects malformed phone country codes', () => {
    const res = localizationSchema.safeParse({ ...DEFAULT_LOCALIZATION, phoneCountryCode: '92' });
    expect(res.success).toBe(false);
  });
});
