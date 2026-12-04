import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import bcrypt from 'bcryptjs';
import { config as loadEnv } from 'dotenv';

import { restaurantConfigSchema } from '@resto/shared';
import type { Role } from '@resto/shared';

import { createPrismaClient } from '../src/client';
import { demoMenu, demoModifierGroups, demoTables } from './demo-menu';

// Seeds the fictional "Demo Bistro". Safe to run repeatedly: everything is upserted and
// existing staff passwords and table QR tokens are never overwritten.

loadEnv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

const BCRYPT_COST = 12;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required to run the seed`);
  return value;
}

async function main(): Promise<void> {
  const databaseUrl = requireEnv('DATABASE_URL');
  const staffPassword = requireEnv('SEED_STAFF_PASSWORD');
  const configPath = fileURLToPath(new URL('./demo-bistro/config.json', import.meta.url));
  const restaurantConfig = restaurantConfigSchema.parse(
    JSON.parse(await readFile(configPath, 'utf8')),
  );

  const prisma = createPrismaClient(databaseUrl);
  try {
    await prisma.restaurant.upsert({
      where: { slug: restaurantConfig.slug },
      create: {
        slug: restaurantConfig.slug,
        name: restaurantConfig.name,
        currency: restaurantConfig.currency,
        timezone: restaurantConfig.timezone,
      },
      update: {
        name: restaurantConfig.name,
        currency: restaurantConfig.currency,
        timezone: restaurantConfig.timezone,
      },
    });

    const passwordHash = await bcrypt.hash(staffPassword, BCRYPT_COST);
    const staff: { name: string; email: string; role: Role }[] = [
      { name: 'Demo Owner', email: 'owner@demo-bistro.test', role: 'owner' },
      { name: 'Demo Manager', email: 'manager@demo-bistro.test', role: 'manager' },
      { name: 'Demo Kitchen', email: 'kitchen@demo-bistro.test', role: 'kitchen' },
      { name: 'Demo Waiter', email: 'waiter@demo-bistro.test', role: 'waiter' },
    ];
    const users = new Map<string, string>();
    for (const member of staff) {
      const user = await prisma.user.upsert({
        where: { email: member.email },
        create: { ...member, passwordHash },
        update: { name: member.name, role: member.role },
      });
      users.set(member.role, user.id);
    }

    for (const table of demoTables) {
      await prisma.table.upsert({
        where: { label: table.label },
        create: {
          ...table,
          qrToken: randomBytes(18).toString('base64url'),
          assignedWaiterId: users.get('waiter') ?? null,
        },
        update: { zone: table.zone, seats: table.seats },
      });
    }

    for (const [index, group] of demoModifierGroups.entries()) {
      const data = {
        name: group.name,
        minSelect: group.minSelect,
        maxSelect: group.maxSelect,
        sortOrder: index,
      };
      await prisma.modifierGroup.upsert({
        where: { id: group.id },
        create: { id: group.id, ...data },
        update: data,
      });
      for (const [modIndex, modifier] of group.modifiers.entries()) {
        const modData = {
          name: modifier.name,
          priceDelta: modifier.priceDelta,
          sortOrder: modIndex,
        };
        await prisma.modifier.upsert({
          where: { id: modifier.id },
          create: { id: modifier.id, groupId: group.id, ...modData },
          update: modData,
        });
      }
    }

    for (const [catIndex, category] of demoMenu.entries()) {
      await prisma.category.upsert({
        where: { id: category.id },
        create: { id: category.id, name: category.name, sortOrder: catIndex },
        update: { name: category.name, sortOrder: catIndex },
      });
      for (const [itemIndex, item] of category.items.entries()) {
        const itemData = {
          categoryId: category.id,
          name: item.name,
          description: item.description,
          price: item.price,
          tags: item.tags,
          allergens: item.allergens,
          prepStation: item.prepStation,
          sortOrder: itemIndex,
        };
        await prisma.menuItem.upsert({
          where: { id: item.id },
          create: { id: item.id, ...itemData },
          update: itemData,
        });
        for (const [groupIndex, groupId] of (item.modifierGroupIds ?? []).entries()) {
          await prisma.menuItemModifierGroup.upsert({
            where: {
              menuItemId_modifierGroupId: { menuItemId: item.id, modifierGroupId: groupId },
            },
            create: { menuItemId: item.id, modifierGroupId: groupId, sortOrder: groupIndex },
            update: { sortOrder: groupIndex },
          });
        }
      }
    }

    const existingAiConfig = await prisma.aiConfig.findFirst();
    if (!existingAiConfig) {
      await prisma.aiConfig.create({
        data: {
          enabled: restaurantConfig.features.aiAssistant,
          languages: restaurantConfig.locales.enabled,
          persona: `the friendly host of ${restaurantConfig.name}`,
          tone: 'warm, brief and helpful',
        },
      });
    }

    console.log(
      `Seeded ${restaurantConfig.name}: ${staff.length} staff, ${demoTables.length} tables.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
