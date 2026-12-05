import type { z } from 'zod';

import {
  aiConfigResponseSchema,
  aiConversationDetailSchema,
  aiConversationListResponseSchema,
  API_ERROR_CODES,
  apiErrorResponseSchema,
  assistanceRequestListResponseSchema,
  assistanceRequestSchema,
  authSessionResponseSchema,
  categorySchema,
  guestChatResponseSchema,
  guestChatStateSchema,
  guestCheckoutResponseSchema,
  guestPaymentSchema,
  guestSessionResponseSchema,
  managedStaffListResponseSchema,
  managedStaffSchema,
  managedTableListResponseSchema,
  managedTableSchema,
  menuItemSchema,
  menuResponseSchema,
  modifierGroupSchema,
  modifierSchema,
  orderHistoryResponseSchema,
  orderListResponseSchema,
  orderPaymentsResponseSchema,
  orderSchema,
  paymentListResponseSchema,
  paymentSchema,
  publicRestaurantSchema,
  reconciliationResponseSchema,
  restaurantSettingsSchema,
  staffListResponseSchema,
  staffTableListResponseSchema,
} from '@resto/shared';
import type {
  AuthSessionResponse,
  ChangeOrderStatusInput,
  CreateAssistanceRequestInput,
  CreateCategoryInput,
  CreateMenuItemInput,
  CreateModifierGroupInput,
  CreateModifierInput,
  CreateStaffInput,
  CreateTableInput,
  GuestChatInput,
  ListPaymentsQuery,
  LoginRequest,
  OrderHistoryQuery,
  OrderStatus,
  PaymentReasonInput,
  PlaceOrderInput,
  RecordPaymentInput,
  ResetStaffPasswordInput,
  Role,
  StartCheckoutInput,
  UpdateAiConfigInput,
  UpdateCategoryInput,
  UpdateMenuItemInput,
  UpdateModifierGroupInput,
  UpdateModifierInput,
  UpdateRestaurantSettingsInput,
  UpdateStaffInput,
  UpdateTableInput,
} from '@resto/shared';

/** Thrown for any non-2xx response or network failure. `code` matches API_ERROR_CODES. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const NETWORK_ERROR_CODE = 'NETWORK_ERROR';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
}

async function send(path: string, options: RequestOptions = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR_CODE, 'Network request failed');
  }
  if (!response.ok) {
    const json: unknown = await response.json().catch(() => null);
    const parsed = apiErrorResponseSchema.safeParse(json);
    throw parsed.success
      ? new ApiError(
          response.status,
          parsed.data.error.code,
          parsed.data.error.message,
          parsed.data.error.details,
        )
      : new ApiError(response.status, API_ERROR_CODES.internal, response.statusText);
  }
  return response;
}

async function request<S extends z.ZodType>(
  path: string,
  schema: S,
  options?: RequestOptions,
): Promise<z.infer<S>> {
  const response = await send(path, options);
  return schema.parse(await response.json());
}

/** Query string from the defined, non-empty values only. */
function queryString(query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams(
    Object.entries(query)
      .filter(
        (entry): entry is [string, string | number] => entry[1] !== undefined && entry[1] !== '',
      )
      .map(([key, value]) => [key, String(value)]),
  ).toString();
  return params ? `?${params}` : '';
}

async function sendOnly(path: string, options: RequestOptions): Promise<void> {
  await send(path, options);
}

const id = (value: string) => encodeURIComponent(value);

/** Typed client for the Express API. The web app has no other data source. */
export const api = {
  auth: {
    login: (input: LoginRequest): Promise<AuthSessionResponse> =>
      request('/auth/login', authSessionResponseSchema, { method: 'POST', body: input }),
    me: (): Promise<AuthSessionResponse> => request('/auth/me', authSessionResponseSchema),
    logout: () => sendOnly('/auth/logout', { method: 'POST' }),
  },

  restaurant: {
    get: () => request('/restaurant', publicRestaurantSchema),
    settings: () => request('/restaurant/settings', restaurantSettingsSchema),
    updateSettings: (input: UpdateRestaurantSettingsInput) =>
      request('/restaurant/settings', restaurantSettingsSchema, { method: 'PUT', body: input }),
  },

  staff: {
    list: (role?: Role) =>
      request(role ? `/staff?role=${role}` : '/staff', staffListResponseSchema),
    manage: () => request('/staff/manage', managedStaffListResponseSchema),
    create: (input: CreateStaffInput) =>
      request('/staff', managedStaffSchema, { method: 'POST', body: input }),
    update: (staffId: string, input: UpdateStaffInput) =>
      request(`/staff/${id(staffId)}`, managedStaffSchema, { method: 'PATCH', body: input }),
    resetPassword: (staffId: string, input: ResetStaffPasswordInput) =>
      sendOnly(`/staff/${id(staffId)}/password`, { method: 'POST', body: input }),
  },

  menu: {
    /** Guest view: visible items only, sold-out items flagged. */
    get: () => request('/menu', menuResponseSchema),
    manage: () => request('/menu/manage', menuResponseSchema),
    setItemAvailability: (itemId: string, available: boolean) =>
      request(`/menu/items/${id(itemId)}/availability`, menuItemSchema, {
        method: 'PUT',
        body: { available },
      }),
    setModifierAvailability: (modifierId: string, available: boolean) =>
      request(`/menu/modifiers/${id(modifierId)}/availability`, modifierSchema, {
        method: 'PUT',
        body: { available },
      }),
    createCategory: (input: CreateCategoryInput) =>
      request('/menu/categories', categorySchema, { method: 'POST', body: input }),
    updateCategory: (categoryId: string, input: UpdateCategoryInput) =>
      request(`/menu/categories/${id(categoryId)}`, categorySchema, {
        method: 'PATCH',
        body: input,
      }),
    deleteCategory: (categoryId: string) =>
      sendOnly(`/menu/categories/${id(categoryId)}`, { method: 'DELETE' }),
    createItem: (input: CreateMenuItemInput) =>
      request('/menu/items', menuItemSchema, { method: 'POST', body: input }),
    updateItem: (itemId: string, input: UpdateMenuItemInput) =>
      request(`/menu/items/${id(itemId)}`, menuItemSchema, { method: 'PATCH', body: input }),
    deleteItem: (itemId: string) => sendOnly(`/menu/items/${id(itemId)}`, { method: 'DELETE' }),
    createModifierGroup: (input: CreateModifierGroupInput) =>
      request('/menu/modifier-groups', modifierGroupSchema, { method: 'POST', body: input }),
    updateModifierGroup: (groupId: string, input: UpdateModifierGroupInput) =>
      request(`/menu/modifier-groups/${id(groupId)}`, modifierGroupSchema, {
        method: 'PATCH',
        body: input,
      }),
    deleteModifierGroup: (groupId: string) =>
      sendOnly(`/menu/modifier-groups/${id(groupId)}`, { method: 'DELETE' }),
    createModifier: (groupId: string, input: CreateModifierInput) =>
      request(`/menu/modifier-groups/${id(groupId)}/modifiers`, modifierSchema, {
        method: 'POST',
        body: input,
      }),
    updateModifier: (modifierId: string, input: UpdateModifierInput) =>
      request(`/menu/modifiers/${id(modifierId)}`, modifierSchema, {
        method: 'PATCH',
        body: input,
      }),
    deleteModifier: (modifierId: string) =>
      sendOnly(`/menu/modifiers/${id(modifierId)}`, { method: 'DELETE' }),
  },

  tables: {
    /** Joins (or opens) the table's session; sets the guest cookie. */
    join: (qrToken: string) =>
      request(`/tables/by-token/${id(qrToken)}/session`, guestSessionResponseSchema, {
        method: 'POST',
      }),
    list: () => request('/tables', staffTableListResponseSchema),
    manage: () => request('/tables/manage', managedTableListResponseSchema),
    create: (input: CreateTableInput) =>
      request('/tables', managedTableSchema, { method: 'POST', body: input }),
    update: (tableId: string, input: UpdateTableInput) =>
      request(`/tables/${id(tableId)}`, managedTableSchema, { method: 'PATCH', body: input }),
    rotateQr: (tableId: string) =>
      request(`/tables/${id(tableId)}/rotate-qr`, managedTableSchema, { method: 'POST' }),
    remove: (tableId: string) => sendOnly(`/tables/${id(tableId)}`, { method: 'DELETE' }),
    closeSession: (tableId: string) =>
      sendOnly(`/tables/${id(tableId)}/close-session`, { method: 'POST' }),
  },

  orders: {
    place: (input: PlaceOrderInput) =>
      request('/orders/guest', orderSchema, { method: 'POST', body: input }),
    listMine: () => request('/orders/guest', orderListResponseSchema),
    cancelMine: (orderId: string) =>
      request(`/orders/guest/${id(orderId)}/cancel`, orderSchema, { method: 'POST', body: {} }),
    list: (statuses?: readonly OrderStatus[]) =>
      request(
        statuses ? `/orders?status=${statuses.join(',')}` : '/orders',
        orderListResponseSchema,
      ),
    history: (query: Partial<Omit<OrderHistoryQuery, 'status'>> & { status?: string } = {}) =>
      request(`/orders/history${queryString(query)}`, orderHistoryResponseSchema),
    get: (orderId: string) => request(`/orders/${id(orderId)}`, orderSchema),
    changeStatus: (orderId: string, input: ChangeOrderStatusInput) =>
      request(`/orders/${id(orderId)}/status`, orderSchema, { method: 'POST', body: input }),
  },

  service: {
    create: (input: CreateAssistanceRequestInput) =>
      request('/service/guest/requests', assistanceRequestSchema, { method: 'POST', body: input }),
    listMine: () => request('/service/guest/requests', assistanceRequestListResponseSchema),
    list: () => request('/service/requests', assistanceRequestListResponseSchema),
    acknowledge: (requestId: string) =>
      request(`/service/requests/${id(requestId)}/acknowledge`, assistanceRequestSchema, {
        method: 'POST',
      }),
    resolve: (requestId: string) =>
      request(`/service/requests/${id(requestId)}/resolve`, assistanceRequestSchema, {
        method: 'POST',
      }),
  },

  ai: {
    /** The table's assistant conversation and whether the assistant is on. */
    chatState: () => request('/ai/guest/chat', guestChatStateSchema),
    send: (input: GuestChatInput) =>
      request('/ai/guest/chat', guestChatResponseSchema, { method: 'POST', body: input }),
    getConfig: () => request('/ai/config', aiConfigResponseSchema),
    updateConfig: (input: UpdateAiConfigInput) =>
      request('/ai/config', aiConfigResponseSchema, { method: 'PUT', body: input }),
    listConversations: (before?: string) =>
      request(
        before ? `/ai/conversations?before=${encodeURIComponent(before)}` : '/ai/conversations',
        aiConversationListResponseSchema,
      ),
    getConversation: (conversationId: string) =>
      request(`/ai/conversations/${id(conversationId)}`, aiConversationDetailSchema),
  },

  payments: {
    /** Opens the gateway's checkout for what the order still owes. */
    startCheckout: (input: StartCheckoutInput) =>
      request('/payments/guest/checkout', guestCheckoutResponseSchema, {
        method: 'POST',
        body: input,
      }),
    /** Re-checks one of the guest's payments with the gateway (after the redirect back). */
    guestStatus: (paymentId: string) =>
      request(`/payments/guest/${id(paymentId)}`, guestPaymentSchema),
    forOrder: (orderId: string) =>
      request(`/payments/orders/${id(orderId)}`, orderPaymentsResponseSchema),
    record: (orderId: string, input: RecordPaymentInput) =>
      request(`/payments/orders/${id(orderId)}`, paymentSchema, { method: 'POST', body: input }),
    list: (query: Partial<Omit<ListPaymentsQuery, 'limit'>> = {}) => {
      const params = new URLSearchParams(
        Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1])),
      ).toString();
      return request(params ? `/payments?${params}` : '/payments', paymentListResponseSchema);
    },
    reconciliation: () => request('/payments/reconciliation', reconciliationResponseSchema),
    sync: (paymentId: string) =>
      request(`/payments/${id(paymentId)}/sync`, paymentSchema, { method: 'POST' }),
    void: (paymentId: string, input: PaymentReasonInput) =>
      request(`/payments/${id(paymentId)}/void`, paymentSchema, { method: 'POST', body: input }),
    refund: (paymentId: string, input: PaymentReasonInput) =>
      request(`/payments/${id(paymentId)}/refund`, paymentSchema, { method: 'POST', body: input }),
  },
};

/** Query keys, so mutations and socket events invalidate the right caches. */
export const queryKeys = {
  restaurant: ['restaurant'] as const,
  menu: ['menu', 'customer'] as const,
  menuManage: ['menu', 'manage'] as const,
  guestOrders: ['orders', 'guest'] as const,
  guestRequests: ['service', 'guest'] as const,
  orders: ['orders', 'staff'] as const,
  tables: ['tables', 'staff'] as const,
  tablesManage: ['tables', 'manage'] as const,
  requests: ['service', 'staff'] as const,
  guestChat: ['ai', 'guest-chat'] as const,
  aiConfig: ['ai', 'config'] as const,
  aiConversations: ['ai', 'conversations'] as const,
  aiConversation: (conversationId: string) => ['ai', 'conversations', conversationId] as const,
  staff: (role?: Role) => ['staff', role ?? 'all'] as const,
  staffManage: ['staff', 'manage'] as const,
  restaurantSettings: ['restaurant', 'settings'] as const,
  /** Prefix of every order-history query. */
  orderHistory: ['orders', 'history'] as const,
  orderHistoryPage: (filters: object) => ['orders', 'history', filters] as const,
  order: (orderId: string) => ['orders', 'detail', orderId] as const,
  /** Prefix of every payments query; invalidate this on `payment.updated`. */
  payments: ['payments'] as const,
  paymentList: (filters: object) => ['payments', 'list', filters] as const,
  reconciliation: ['payments', 'reconciliation'] as const,
  orderPayments: (orderId: string) => ['payments', 'order', orderId] as const,
  guestPayment: (paymentId: string) => ['payments', 'guest', paymentId] as const,
};
