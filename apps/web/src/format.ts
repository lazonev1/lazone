import { useI18n } from './i18n';

const TIME_ZONE = 'Africa/Porto-Novo';

// Dates in Benin time, amounts and sizes, in the page's language.
export function useFormat() {
  const { language } = useI18n();
  const locale = language === 'fr' ? 'fr-BJ' : 'en-GB';
  return {
    date: (date: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short', timeZone: TIME_ZONE }).format(date),
    shortDate: (date: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE }).format(date),
    day: (date: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: TIME_ZONE }).format(date),
    time: (date: Date) => new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: TIME_ZONE }).format(date),
    isToday: (date: Date) => {
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });
      return day.format(date) === day.format(new Date());
    },
    // "48 hours", "7 days": whole days from three on.
    duration: (hours: number) => {
      const days = hours >= 72 && hours % 24 === 0;
      return new Intl.NumberFormat(locale, { style: 'unit', unit: days ? 'day' : 'hour', unitDisplay: 'long' }).format(days ? hours / 24 : hours);
    },
    amount: (xof: number) => new Intl.NumberFormat(locale).format(xof),
    // "850 KB", "2.4 MB": the unit follows the size.
    size: (bytes: number) => new Intl.NumberFormat(locale, {
      style: 'unit', unit: bytes < 1024 * 1024 ? 'kilobyte' : 'megabyte', unitDisplay: 'short', maximumFractionDigits: 1,
    }).format(bytes < 1024 * 1024 ? Math.max(bytes / 1024, 0.1) : bytes / (1024 * 1024)),
  };
}
