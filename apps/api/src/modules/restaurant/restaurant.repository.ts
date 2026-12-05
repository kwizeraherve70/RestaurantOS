import { Prisma } from '@resto/db';
import type { PrismaClient } from '@resto/db';
import { openingHoursSchema } from '@resto/shared';
import type { OpeningHours, PricingSettings } from '@resto/shared';

export interface StoredSettings {
  pricing: PricingSettings;
  openingHours: OpeningHours | null;
}

export interface SettingsChange {
  taxRateBps?: number;
  serviceChargeBps?: number;
  pricesIncludeTax?: boolean;
  openingHours?: OpeningHours | null;
}

export interface SettingsAuditEntry {
  actorId: string;
  /** Only the fields that change, JSON-safe. */
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface RestaurantRepository {
  /** Settings of the instance's single restaurant row, or null before provisioning. */
  findPricingSettings(): Promise<PricingSettings | null>;
  findSettings(): Promise<StoredSettings | null>;
  /** Updates the row and writes `restaurant.settings_updated` in one transaction. */
  updateSettings(change: SettingsChange, audit: SettingsAuditEntry): Promise<StoredSettings>;
}

const settingsSelect = {
  id: true,
  taxRateBps: true,
  serviceChargeBps: true,
  pricesIncludeTax: true,
  openingHours: true,
} as const satisfies Prisma.RestaurantSelect;

type SettingsRow = Prisma.RestaurantGetPayload<{ select: typeof settingsSelect }>;

function toStored(row: SettingsRow): StoredSettings {
  // Stored JSON written by older code or by hand is ignored rather than crashing the screen.
  const hours = openingHoursSchema.safeParse(row.openingHours);
  return {
    pricing: {
      taxRateBps: row.taxRateBps,
      serviceChargeBps: row.serviceChargeBps,
      pricesIncludeTax: row.pricesIncludeTax,
    },
    openingHours: hours.success ? hours.data : null,
  };
}

export function createRestaurantRepository(prisma: PrismaClient): RestaurantRepository {
  return {
    findPricingSettings: () =>
      prisma.restaurant.findFirst({
        select: { taxRateBps: true, serviceChargeBps: true, pricesIncludeTax: true },
      }),

    async findSettings() {
      const row = await prisma.restaurant.findFirst({ select: settingsSelect });
      return row ? toStored(row) : null;
    },

    async updateSettings({ openingHours, ...rest }, audit) {
      return prisma.$transaction(async (tx) => {
        const current = await tx.restaurant.findFirstOrThrow({ select: { id: true } });
        const row = await tx.restaurant.update({
          where: { id: current.id },
          data: {
            ...rest,
            ...(openingHours === undefined ? {} : { openingHours: openingHours ?? Prisma.DbNull }),
          },
          select: settingsSelect,
        });
        await tx.auditLog.create({
          data: {
            actorId: audit.actorId,
            action: 'restaurant.settings_updated',
            entityType: 'Restaurant',
            entityId: row.id,
            before: audit.before as Prisma.InputJsonObject,
            after: audit.after as Prisma.InputJsonObject,
          },
        });
        return toStored(row);
      });
    },
  };
}
