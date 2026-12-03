'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { API_ERROR_CODES, loginRequestSchema } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useRouter } from '@/i18n/navigation';
import { api, ApiError, NETWORK_ERROR_CODE } from '@/lib/api-client';

import { ROLE_HOME } from './role-home';
import { CURRENT_USER_KEY } from './useCurrentUser';

type FormErrorKey = 'invalidCredentials' | 'rateLimited' | 'network' | 'generic';

function toFormError(error: unknown): FormErrorKey {
  if (!(error instanceof ApiError)) return 'generic';
  if (error.code === API_ERROR_CODES.invalidCredentials) return 'invalidCredentials';
  if (error.code === API_ERROR_CODES.rateLimited) return 'rateLimited';
  if (error.code === NETWORK_ERROR_CODE) return 'network';
  return 'generic';
}

export function LoginForm() {
  const t = useTranslations('common');
  const router = useRouter();
  const queryClient = useQueryClient();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: boolean; password?: boolean }>({});

  const login = useMutation({
    mutationFn: api.auth.login,
    onSuccess: (session) => {
      queryClient.setQueryData(CURRENT_USER_KEY, session);
      router.replace(ROLE_HOME[session.user.role]);
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = loginRequestSchema.safeParse({
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!parsed.success) {
      const invalid = new Set(parsed.error.issues.map((issue) => issue.path[0]));
      const errors = { email: invalid.has('email'), password: invalid.has('password') };
      setFieldErrors(errors);
      (errors.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    setFieldErrors({});
    login.mutate(parsed.data);
  }

  const formError = login.isError ? toFormError(login.error) : null;

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      {formError ? (
        <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
          {formError === 'network' || formError === 'generic'
            ? t(`errors.${formError}`)
            : t(`auth.login.errors.${formError}`)}
        </p>
      ) : null}
      <Input
        ref={emailRef}
        name="email"
        type="email"
        autoComplete="username"
        inputMode="email"
        required
        label={t('auth.login.email')}
        error={fieldErrors.email ? t('auth.login.errors.emailInvalid') : undefined}
      />
      <Input
        ref={passwordRef}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        label={t('auth.login.password')}
        error={fieldErrors.password ? t('auth.login.errors.passwordRequired') : undefined}
      />
      <Button type="submit" size="lg" disabled={login.isPending || login.isSuccess}>
        {login.isPending ? t('auth.login.submitting') : t('auth.login.submit')}
      </Button>
    </form>
  );
}
