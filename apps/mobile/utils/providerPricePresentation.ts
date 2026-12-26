import { isValidCfaAmount } from '../constants/Marketplace';
import { getStartingPrice } from './providerSearch';
import type { ProviderViewModel } from '../types/provider';

export function formatProviderServicePrice(price: unknown, locale: string) {
  return (typeof price === 'string' || typeof price === 'number') && isValidCfaAmount(price)
    ? `${Number(price).toLocaleString(locale)} CFA`
    : undefined;
}

export function formatProviderStartingPrice(provider: Pick<ProviderViewModel, 'services'>, locale: string) {
  const price = getStartingPrice(provider);
  return price === undefined ? undefined : price.toLocaleString(locale);
}
