'use client';

import { useTranslations } from 'next-intl';

import type { OrderStatus } from '@resto/shared';

import { Badge } from '@/components/ui/Badge';
import type { BadgeTone } from '@/components/ui/Badge';

const TONE: Record<OrderStatus, BadgeTone> = {
  PENDING_PAYMENT: 'neutral',
  PLACED: 'new',
  ACCEPTED: 'preparing',
  PREPARING: 'preparing',
  READY: 'ready',
  SERVED: 'neutral',
  COMPLETED: 'neutral',
  CANCELLED: 'danger',
};

export interface OrderStatusBadgeProps {
  status: OrderStatus;
  className?: string;
}

export function OrderStatusBadge({ status, className }: OrderStatusBadgeProps) {
  const t = useTranslations('common.orderStatus');
  return (
    <Badge tone={TONE[status]} className={className}>
      {t(status)}
    </Badge>
  );
}
