import type { CurrencyCode } from '../types/planner';

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  label: string;
  rateFromUsd: number;
  locale: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  INR: { code: 'INR', symbol: '₹', label: '₹ INR', rateFromUsd: 85, locale: 'en-IN' },
  USD: { code: 'USD', symbol: '$', label: '$ USD', rateFromUsd: 1, locale: 'en-US' },
  EUR: { code: 'EUR', symbol: '€', label: '€ EUR', rateFromUsd: 0.92, locale: 'de-DE' },
  GBP: { code: 'GBP', symbol: '£', label: '£ GBP', rateFromUsd: 0.79, locale: 'en-GB' },
  AED: { code: 'AED', symbol: 'AED ', label: 'AED', rateFromUsd: 3.67, locale: 'en-AE' },
  SGD: { code: 'SGD', symbol: 'S$', label: 'SGD', rateFromUsd: 1.34, locale: 'en-SG' },
  JPY: { code: 'JPY', symbol: '¥', label: 'JPY', rateFromUsd: 152, locale: 'ja-JP' },
};

export const CURRENCY_LIST: CurrencyConfig[] = Object.values(CURRENCIES);

export function convertUsdToCurrency(amountUsd: number, targetCurrency: CurrencyCode): number {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return 0;
  const rate = CURRENCIES[targetCurrency].rateFromUsd;
  const raw = amountUsd * rate;
  if (targetCurrency === 'JPY' || targetCurrency === 'INR') {
    return Math.round(raw / 100) * 100 || Math.round(raw);
  }
  return Math.round(raw);
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const config = CURRENCIES[currency];
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = new Intl.NumberFormat(config.locale, {
    maximumFractionDigits: 0,
  }).format(safeAmount);
  return `${config.symbol}${formatted}`;
}

export function formatVenueRentalDisplay(
  costUsd: number,
  selectedCurrency: CurrencyCode
): { primary: string; secondary?: string } {
  if (costUsd <= 0) {
    return { primary: 'Free' };
  }
  const converted = convertUsdToCurrency(costUsd, selectedCurrency);
  if (selectedCurrency === 'USD') {
    return { primary: `~${formatMoney(costUsd, 'USD')}` };
  }
  return {
    primary: `~${formatMoney(converted, selectedCurrency)}`,
    secondary: `~$${costUsd.toLocaleString('en-US')} USD`,
  };
}
