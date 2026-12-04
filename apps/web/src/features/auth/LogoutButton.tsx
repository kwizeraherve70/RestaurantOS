'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/Button';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';

export function LogoutButton() {
  const t = useTranslations('common.actions');
  const router = useRouter();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: api.auth.logout,
    onSettled: () => {
      queryClient.clear();
      router.replace('/login');
    },
  });

  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => logout.mutate()}
      disabled={logout.isPending}
    >
      {t('signOut')}
    </Button>
  );
}
