'use client';

import { useTranslations } from 'next-intl';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

import type { ManagedTable } from '@resto/shared';

import { Dialog } from '@/components/ui/Dialog';

export interface QrDialogProps {
  table: ManagedTable | null;
  onClose: () => void;
}

/** Link printed on the table. No locale prefix: the guest's browser language is used. */
export function tableUrl(origin: string, qrToken: string): string {
  return `${origin}/t/${encodeURIComponent(qrToken)}`;
}

export function QrDialog({ table, onClose }: QrDialogProps) {
  const t = useTranslations('admin.tables');
  const tCommon = useTranslations('common.actions');
  const [image, setImage] = useState<{ token: string; dataUrl: string } | null>(null);
  const url = table ? tableUrl(window.location.origin, table.qrToken) : '';

  useEffect(() => {
    if (!table) return;
    let cancelled = false;
    void QRCode.toDataURL(url, { width: 768, margin: 2, errorCorrectionLevel: 'M' }).then(
      (dataUrl) => {
        if (!cancelled) setImage({ token: table.qrToken, dataUrl });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [table, url]);

  const dataUrl = image && table && image.token === table.qrToken ? image.dataUrl : null;

  return (
    <Dialog
      open={table !== null}
      onClose={onClose}
      title={t('qrTitle', { label: table?.label ?? '' })}
      closeLabel={tCommon('close')}
    >
      <div className="flex flex-col items-center gap-4">
        {dataUrl ? (
          // Generated locally as a data URL; next/image adds nothing here.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dataUrl}
            alt={t('qrAlt', { label: table?.label ?? '' })}
            className="size-64 rounded-xl border border-line"
          />
        ) : (
          <div
            role="status"
            className="flex size-64 items-center justify-center rounded-xl border border-line text-ink-muted"
          >
            …
          </div>
        )}
        <p className="text-center font-mono text-sm break-all text-ink-muted">{url}</p>
        <p className="text-center text-sm">{t('qrHelp')}</p>
        {dataUrl ? (
          <a
            href={dataUrl}
            download={`table-${table?.label ?? 'qr'}.png`}
            className="inline-flex min-h-11 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-contrast hover:bg-brand-strong focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            {t('download')}
          </a>
        ) : null}
      </div>
    </Dialog>
  );
}
