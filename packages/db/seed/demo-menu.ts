import type { LocalizedText } from '@resto/shared';

// Fictional demo data for "Demo Bistro". RW and FR strings are drafts pending native review.

export interface DemoModifierGroup {
  id: string;
  name: LocalizedText;
  minSelect: number;
  maxSelect: number;
  modifiers: { id: string; name: LocalizedText; priceDelta: number }[];
}

export interface DemoItem {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  price: number;
  tags: string[];
  allergens: string[];
  prepStation: string;
  modifierGroupIds?: string[];
}

export interface DemoCategory {
  id: string;
  name: LocalizedText;
  items: DemoItem[];
}

export const demoModifierGroups: DemoModifierGroup[] = [
  {
    id: 'demo_mg_size',
    name: { en: 'Size', rw: 'Ingano', fr: 'Taille' },
    minSelect: 1,
    maxSelect: 1,
    modifiers: [
      {
        id: 'demo_mod_regular',
        name: { en: 'Regular', rw: 'Isanzwe', fr: 'Normal' },
        priceDelta: 0,
      },
      { id: 'demo_mod_large', name: { en: 'Large', rw: 'Nini', fr: 'Grand' }, priceDelta: 1000 },
    ],
  },
  {
    id: 'demo_mg_cooking',
    name: { en: 'Cooking level', rw: 'Uko bitekwa', fr: 'Cuisson' },
    minSelect: 1,
    maxSelect: 1,
    modifiers: [
      { id: 'demo_mod_medium', name: { en: 'Medium', rw: 'Hagati', fr: 'À point' }, priceDelta: 0 },
      {
        id: 'demo_mod_well',
        name: { en: 'Well done', rw: 'Bihiye neza', fr: 'Bien cuit' },
        priceDelta: 0,
      },
    ],
  },
];

export const demoMenu: DemoCategory[] = [
  {
    id: 'demo_cat_starters',
    name: { en: 'Starters', rw: 'Ibyo gutangiriraho', fr: 'Entrées' },
    items: [
      {
        id: 'demo_item_samosas',
        name: { en: 'Vegetable samosas', rw: 'Sambusa z’imboga', fr: 'Samoussas aux légumes' },
        description: {
          en: 'Three crisp pastries filled with spiced vegetables.',
          rw: 'Sambusa eshatu zuzuye imboga zirimo ibirungo.',
          fr: 'Trois feuilletés croustillants aux légumes épicés.',
        },
        price: 3000,
        tags: ['vegetarian'],
        allergens: ['gluten'],
        prepStation: 'cold',
      },
      {
        id: 'demo_item_avocado_salad',
        name: { en: 'Avocado salad', rw: 'Salade y’avoka', fr: 'Salade d’avocat' },
        description: {
          en: 'Avocado, tomato and red onion with lime.',
          rw: 'Avoka, inyanya n’igitunguru gitukura n’indimu.',
          fr: 'Avocat, tomate et oignon rouge au citron vert.',
        },
        price: 4500,
        tags: ['vegan'],
        allergens: [],
        prepStation: 'cold',
      },
    ],
  },
  {
    id: 'demo_cat_mains',
    name: { en: 'Mains', rw: 'Amafunguro nyamukuru', fr: 'Plats' },
    items: [
      {
        id: 'demo_item_tilapia',
        name: { en: 'Grilled tilapia', rw: 'Tilapia yokeje', fr: 'Tilapia grillé' },
        description: {
          en: 'Whole grilled tilapia with chips or plantain.',
          rw: 'Tilapia yose yokeje hamwe n’ifiriti cyangwa ibitoki.',
          fr: 'Tilapia entier grillé, frites ou banane plantain.',
        },
        price: 12000,
        tags: [],
        allergens: ['fish'],
        prepStation: 'grill',
      },
      {
        id: 'demo_item_brochettes',
        name: { en: 'Beef brochettes', rw: 'Burusheti z’inka', fr: 'Brochettes de bœuf' },
        description: {
          en: 'Two beef skewers with grilled vegetables.',
          rw: 'Burusheti ebyiri z’inka n’imboga zokeje.',
          fr: 'Deux brochettes de bœuf et légumes grillés.',
        },
        price: 9000,
        tags: [],
        allergens: [],
        prepStation: 'grill',
        modifierGroupIds: ['demo_mg_cooking'],
      },
      {
        id: 'demo_item_isombe',
        name: { en: 'Isombe with rice', rw: 'Isombe n’umuceri', fr: 'Isombe et riz' },
        description: {
          en: 'Cassava leaves stewed slowly, served with rice.',
          rw: 'Isombe itetse buhoro, iherekejwe n’umuceri.',
          fr: 'Feuilles de manioc mijotées, servies avec du riz.',
        },
        price: 7000,
        tags: ['vegan'],
        allergens: [],
        prepStation: 'hot',
      },
    ],
  },
  {
    id: 'demo_cat_drinks',
    name: { en: 'Drinks', rw: 'Ibinyobwa', fr: 'Boissons' },
    items: [
      {
        id: 'demo_item_passion_juice',
        name: {
          en: 'Fresh passion juice',
          rw: 'Umutobe wa marakuja',
          fr: 'Jus de fruit de la passion',
        },
        description: {
          en: 'Freshly pressed passion fruit juice.',
          rw: 'Umutobe mushya wa marakuja.',
          fr: 'Jus de fruit de la passion pressé.',
        },
        price: 2500,
        tags: ['vegan'],
        allergens: [],
        prepStation: 'bar',
        modifierGroupIds: ['demo_mg_size'],
      },
      {
        id: 'demo_item_african_tea',
        name: { en: 'African tea', rw: 'Icyayi cy’amata', fr: 'Thé africain' },
        description: {
          en: 'Black tea brewed with milk and spices.',
          rw: 'Icyayi gitetswe mu mata n’ibirungo.',
          fr: 'Thé noir infusé au lait et aux épices.',
        },
        price: 2000,
        tags: ['vegetarian'],
        allergens: ['milk'],
        prepStation: 'bar',
      },
      {
        id: 'demo_item_water',
        name: { en: 'Mineral water', rw: 'Amazi', fr: 'Eau minérale' },
        description: { en: '50 cl bottle.', rw: 'Icupa rya cl 50.', fr: 'Bouteille de 50 cl.' },
        price: 1000,
        tags: ['vegan'],
        allergens: [],
        prepStation: 'bar',
      },
    ],
  },
  {
    id: 'demo_cat_desserts',
    name: { en: 'Desserts', rw: 'Ibyo gusoza', fr: 'Desserts' },
    items: [
      {
        id: 'demo_item_fruit_salad',
        name: { en: 'Fruit salad', rw: 'Salade y’imbuto', fr: 'Salade de fruits' },
        description: {
          en: 'Seasonal fruit, freshly cut.',
          rw: 'Imbuto z’igihe, zikase vuba.',
          fr: 'Fruits de saison fraîchement coupés.',
        },
        price: 3500,
        tags: ['vegan'],
        allergens: [],
        prepStation: 'cold',
      },
      {
        id: 'demo_item_chocolate_cake',
        name: { en: 'Chocolate cake', rw: 'Gato ya shokola', fr: 'Gâteau au chocolat' },
        description: {
          en: 'A slice of dark chocolate cake.',
          rw: 'Agace ka gato ya shokola.',
          fr: 'Une part de gâteau au chocolat noir.',
        },
        price: 4500,
        tags: ['vegetarian'],
        allergens: ['gluten', 'eggs', 'milk'],
        prepStation: 'cold',
      },
    ],
  },
];

export const demoTables = [
  { label: 'T1', zone: 'Inside', seats: 2 },
  { label: 'T2', zone: 'Inside', seats: 4 },
  { label: 'T3', zone: 'Inside', seats: 4 },
  { label: 'T4', zone: 'Terrace', seats: 4 },
  { label: 'T5', zone: 'Terrace', seats: 6 },
  { label: 'T6', zone: 'Terrace', seats: 2 },
] as const;
