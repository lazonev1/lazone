import i18n from '@/localization';
import { isValidCfaAmount, MARKETPLACE_LIMITS } from '@/constants/Marketplace';

export type ValidationError = {
  field: string;
  message: string;
};

// Validation rules
const validateRequired = (value: any): string | null => {
  if (!value || (typeof value === 'string' && value.trim() === '')) {
    return i18n.t('common:validation.required');
  }
  return null;
};

const validatePrice = (value: string): string | null => {
  if (!isValidCfaAmount(value)) {
    return i18n.t('common:validation.invalidPrice');
  }
  return null;
};

// Validation functions for each form
export const validateBusinessInfo = (data: any) => {
  const errors: Record<string, string> = {};

  if (!data.businessName) errors.businessName = validateRequired(data.businessName) ?? i18n.t('common:validation.required');
  if (!data.serviceCategory) errors.serviceCategory = validateRequired(data.serviceCategory) ?? i18n.t('common:validation.required');
  if (!data.description) errors.description = validateRequired(data.description) ?? i18n.t('common:validation.required');
  
  // Location validation
  if (!data.location || !data.location.country) {
    errors.country = validateRequired(data?.location?.country) ?? i18n.t('common:validation.required');
  }
  if (!data.location || !data.location.city) {
    errors.city = validateRequired(data?.location?.city) ?? i18n.t('common:validation.required');
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
};

export const validateService = (service: any) => {
  const errors: Record<string, string> = {};

  if (!service.name?.trim()) errors.name = validateRequired(service.name) ?? i18n.t('common:validation.required');
  else if (service.name.trim().length > MARKETPLACE_LIMITS.maxServiceNameLength) errors.name = i18n.t('common:validation.tooLong');
  if ((service.description?.trim?.() ?? '').length > MARKETPLACE_LIMITS.maxServiceDescriptionLength) {
    errors.description = i18n.t('common:validation.tooLong');
  }
  const priceError = validatePrice(service.price?.trim?.() ?? '');
  if (priceError) errors.price = priceError;

  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
};
