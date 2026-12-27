import { z } from 'zod';

/**
 * Per-tenant regional & localization settings.
 * Stored as JSON on Tenant.localization; missing or null fields safely fall back to DEFAULT_LOCALIZATION.
 */

export const SUPPORTED_LOCALES = [
  'en-US',
  'en-GB',
  'en-PK',
  'ar-SA',
  'ar-AE',
  'es-ES',
  'fr-FR',
  'de-DE',
  'ur-PK',
] as const;

export const DATE_FORMATS = ['MMM D, YYYY', 'MM/DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'] as const;
export const TIME_FORMATS = ['12h', '24h'] as const;
export const FIRST_DAY_OF_WEEK = ['monday', 'sunday', 'saturday'] as const;
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'PKR', 'SAR', 'AED', 'CAD', 'AUD'] as const;
export const CURRENCY_DISPLAYS = ['symbol', 'code'] as const;
export const NUMBER_FORMATS = ['dot', 'comma'] as const;

export const localizationSchema = z.object({
  locale: z.enum(SUPPORTED_LOCALES).default('en-US'),
  dateFormat: z.enum(DATE_FORMATS).default('MMM D, YYYY'),
  timeFormat: z.enum(TIME_FORMATS).default('12h'),
  firstDayOfWeek: z.enum(FIRST_DAY_OF_WEEK).default('monday'),
  currency: z.enum(CURRENCIES).default('USD'),
  currencyDisplay: z.enum(CURRENCY_DISPLAYS).default('symbol'),
  numberFormat: z.enum(NUMBER_FORMATS).default('dot'),
  phoneCountryCode: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{0,3}$/, 'Use a country calling code like +1, +44, +92, or +966.')
    .default('+1'),
});

export type LocalizationSettings = z.infer<typeof localizationSchema>;

export const DEFAULT_LOCALIZATION: LocalizationSettings = {
  locale: 'en-US',
  dateFormat: 'MMM D, YYYY',
  timeFormat: '12h',
  firstDayOfWeek: 'monday',
  currency: 'USD',
  currencyDisplay: 'symbol',
  numberFormat: 'dot',
  phoneCountryCode: '+1',
};

/** Parses stored JSON safely, returning defaults for any missing or invalid values. */
export function normalizeLocalization(raw: unknown): LocalizationSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LOCALIZATION };
  const parsed = localizationSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_LOCALIZATION };
}
