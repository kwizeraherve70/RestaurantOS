import { useTranslations } from 'next-intl';

import { API_ERROR_CODES } from '@resto/shared';

import { ApiError } from '@/lib/api-client';

/** Maps an API error to a translated sentence for admin forms. */
export function useApiErrorMessage() {
  const t = useTranslations('admin.errors');
  const tCommon = useTranslations('common.errors');
  return (error: unknown): string | null => {
    if (!error) return null;
    if (error instanceof ApiError) {
      if (error.code === API_ERROR_CODES.conflict) return t('conflict', { message: error.message });
      if (error.code === API_ERROR_CODES.validation) return t('validation');
      if (error.code === API_ERROR_CODES.notFound) return t('notFound');
      if (error.code === API_ERROR_CODES.forbidden) return t('forbidden');
      if (error.status === 0) return tCommon('network');
    }
    return tCommon('generic');
  };
}
