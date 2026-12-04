'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { REALTIME_EVENTS } from '@resto/shared';

import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { Tabs } from '@/components/ui/Tabs';
import { useCurrentUser } from '@/features/auth/useCurrentUser';
import { useAlertSound } from '@/lib/useAlertSound';
import { useNow } from '@/lib/useNow';

import { OrdersPanel } from './OrdersPanel';
import { RequestsPanel } from './RequestsPanel';
import { TablesPanel } from './TablesPanel';
import { WaiterAlerts } from './WaiterAlerts';
import type { WaiterAlert } from './WaiterAlerts';
import { useWaiterData } from './useWaiterData';

type Tab = 'tables' | 'requests' | 'orders';
const MAX_ALERTS = 5;

function readPayload(payload: unknown): Record<string, unknown> {
  return typeof payload === 'object' && payload !== null
    ? (payload as Record<string, unknown>)
    : {};
}

/** Waiter dashboard body; rendered inside StaffShell (needs its realtime connection). */
export function WaiterScreen() {
  const t = useTranslations('waiter');
  const tCommon = useTranslations('common');
  const { data: me } = useCurrentUser();
  const myId = me?.user.id ?? '';
  const isWaiter = me?.user.role === 'waiter';
  const now = useNow();
  const { tables, orders, requests } = useWaiterData();
  const sound = useAlertSound('resto-waiter-sound');
  const [tab, setTab] = useState<Tab>('requests');
  const [onlyMine, setOnlyMine] = useState(isWaiter);
  const [alerts, setAlerts] = useState<WaiterAlert[]>([]);

  function pushAlert(alert: WaiterAlert) {
    sound.play();
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(200);
    setAlerts((current) =>
      [alert, ...current.filter((a) => a.id !== alert.id)].slice(0, MAX_ALERTS),
    );
  }

  useRealtimeEvent(REALTIME_EVENTS.orderReady, (payload) => {
    const data = readPayload(payload);
    const table = readPayload(data.table);
    pushAlert({
      id: `ready-${String(data.orderId)}`,
      kind: 'ready',
      text: t('alerts.ready', { number: Number(data.number), table: String(table.label ?? '') }),
    });
  });
  useRealtimeEvent(REALTIME_EVENTS.assistanceRequested, (payload) => {
    const data = readPayload(payload);
    const table = readPayload(data.table);
    const type =
      data.type === 'BILL' || data.type === 'HELP' || data.type === 'AI_HANDOFF'
        ? data.type
        : 'CALL_WAITER';
    pushAlert({
      id: `request-${String(data.id)}`,
      kind: 'request',
      text: t('alerts.request', {
        table: String(table.label ?? ''),
        type: t(`requests.types.${type}`),
      }),
    });
  });

  // "Mine" = assigned to me, or unassigned (anyone may take those).
  const tableOwner = new Map(
    (tables.data?.tables ?? []).map((table) => [table.id, table.assignedWaiter?.id ?? null]),
  );
  const isMine = (tableId: string) => {
    const owner = tableOwner.get(tableId);
    return owner === undefined || owner === null || owner === myId;
  };
  const visibleTables = (tables.data?.tables ?? []).filter(
    (table) => !onlyMine || isMine(table.id),
  );
  const visibleOrders = (orders.data?.orders ?? []).filter(
    (order) => !onlyMine || isMine(order.table.id),
  );
  const visibleRequests = (requests.data?.requests ?? []).filter(
    (request) => !onlyMine || isMine(request.table.id),
  );
  const readyCount = visibleOrders.filter((order) => order.status === 'READY').length;
  const openRequests = visibleRequests.filter((request) => request.status === 'OPEN').length;

  const loading = tables.isPending || orders.isPending || requests.isPending;
  const failed = tables.error ?? orders.error ?? requests.error;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Switch checked={onlyMine} onChange={setOnlyMine} label={t('onlyMine')} />
        <Switch checked={sound.enabled} onChange={sound.setEnabled} label={t('sound')} />
      </div>
      <WaiterAlerts
        alerts={alerts}
        onDismiss={(id) => setAlerts((current) => current.filter((alert) => alert.id !== id))}
      />
      <Tabs
        idPrefix="waiter"
        label={t('title')}
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'requests', label: t('tabs.requests'), count: openRequests },
          { key: 'orders', label: t('tabs.orders'), count: readyCount },
          { key: 'tables', label: t('tabs.tables') },
        ]}
      />
      <div role="tabpanel" id={`waiter-panel-${tab}`} aria-labelledby={`waiter-tab-${tab}`}>
        {loading ? (
          <p role="status" className="text-ink-muted">
            {tCommon('states.loading')}
          </p>
        ) : failed ? (
          <div role="alert" className="flex flex-col items-start gap-3">
            <p>{tCommon('errors.generic')}</p>
            <Button
              variant="secondary"
              onClick={() => {
                void tables.refetch();
                void orders.refetch();
                void requests.refetch();
              }}
            >
              {tCommon('actions.retry')}
            </Button>
          </div>
        ) : tab === 'requests' ? (
          <RequestsPanel requests={visibleRequests} now={now} />
        ) : tab === 'orders' ? (
          <OrdersPanel orders={visibleOrders} now={now} />
        ) : (
          <TablesPanel
            tables={visibleTables}
            orders={orders.data?.orders ?? []}
            requests={requests.data?.requests ?? []}
            myId={myId}
            now={now}
          />
        )}
      </div>
    </div>
  );
}
