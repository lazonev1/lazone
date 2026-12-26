import { getCategoryById } from '@/constants/categories';
import type { ProviderViewModel } from '@/types/provider';

/** Translate known stored IDs at render time; never translate a custom title. */
export function getProviderCategoryLabel(provider: Pick<ProviderViewModel, 'profession' | 'categoryName'>): string {
  const profession = typeof provider.profession === 'string' ? provider.profession.trim() : '';
  const categoryName = typeof provider.categoryName === 'string' ? provider.categoryName.trim() : '';
  const category = getCategoryById(profession || categoryName);
  return category?.name ?? profession;
}
