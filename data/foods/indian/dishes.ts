/**
 * The Indian dish set (lifestyle D-3, owner's O-1 (b)): 300 home dishes, staples, snacks and fasting
 * foods, and 50 restaurant and delivery dishes, each written as a recipe of open-table ingredients by
 * weight (data/foods/indian/ingredients.ts), with the names people search by (English, Hinglish,
 * Hindi) and household portions. scripts/foods/build.ts computes each dish's values from its
 * ingredients (lifestyle 2.6 recipe arithmetic) and cites every ingredient row in its source note.
 *
 * Weights are for one pot in grams; `yield` is the cooked weight when cooking loses water (fried and
 * griddled doughs and batters), else the pot weighs the sum of its parts after cooking: the staples
 * are cooked rows, and the raw ingredients it cooks take their published yields and retention factors
 * (data/foods/cooking.ts). Portion weights are per dish. Every recipe, yield and portion weight is written by us and is
 * on the nutritionist review list (data/foods/README.md, "Nutritionist review list"): the owner arranges that review.
 */
import type { IngredientKey } from './ingredients.ts';

export type DishGroup = 'dal' | 'sabzi' | 'paneer' | 'nonveg' | 'egg' | 'bread' | 'rice' | 'breakfast' | 'snack' | 'sweet' | 'side' | 'drink' | 'fasting';
export type Ing = Partial<Record<IngredientKey, number>>;
export type Portion = { measure: 'katori' | 'bowl' | 'plate' | 'half_plate' | 'piece' | 'glass' | 'cup' | 'roti' | 'paratha' | 'tablespoon' | 'ladle'; grams: number; label?: string };

export interface Dish {
  slug: string;
  name: string;
  aliases: string[];
  group: DishGroup;
  setting: 'home' | 'restaurant';
  ing: Ing;
  /** Cooked weight (g) when cooking loses water; default: the sum of the ingredients. */
  yield?: number;
  portions: Portion[];
  fasting?: boolean;
}

// ── building blocks (grams per pot) ───────────────────────────────────────────

const masala: Ing = { turmeric: 0.5, chilli: 1, coriander_seed: 1, salt: 2 };
const garam: Ing = { cardamom: 0.3, cinnamon: 0.3, cloves: 0.2, pepper: 0.2 };
const tadka = (fat: 'ghee' | 'oil' | 'mustard_oil' = 'ghee', g = 5): Ing => ({ [fat]: g, cumin: 1, garlic: 3, green_chilli: 2 });
const onionTomato: Ing = { onion: 40, tomato: 50, ginger: 3, garlic: 3 };
const add = (...parts: Ing[]): Ing => {
  const out: Ing = {};
  for (const p of parts) for (const [k, v] of Object.entries(p) as [IngredientKey, number][]) out[k] = (out[k] ?? 0) + v;
  // A part can take some of the base away (less tomato in a spinach gravy); nothing below zero is kept.
  for (const k of Object.keys(out) as IngredientKey[]) if (!(out[k]! > 0)) delete out[k];
  return out;
};

const katori = (g = 150): Portion => ({ measure: 'katori', grams: g });
const pieces = (g: number, label?: string): Portion => ({ measure: 'piece', grams: g, label });
const glass = (g = 250): Portion => ({ measure: 'glass', grams: g });
const plates = (full: number, half: number): Portion[] => [
  { measure: 'plate', grams: full },
  { measure: 'half_plate', grams: half },
];

const home = (slug: string, name: string, aliases: string[], group: DishGroup, ing: Ing, portions: Portion[], o: { yield?: number; fasting?: boolean } = {}): Dish => ({
  slug,
  name,
  aliases,
  group,
  setting: 'home',
  ing,
  portions,
  ...o,
});
const resto = (slug: string, name: string, aliases: string[], group: DishGroup, ing: Ing, portions: Portion[], o: { yield?: number } = {}): Dish => ({
  slug: `${slug}-restaurant`,
  name: `${name} (restaurant)`,
  aliases,
  group,
  setting: 'restaurant',
  ing,
  portions,
  ...o,
});

// ── dals and legumes (home) ───────────────────────────────────────────────────

const dal = (slug: string, name: string, aliases: string[], pulse: Ing, extra: Ing = {}) =>
  home(slug, name, aliases, 'dal', add(pulse, { water: 60, onion: 15, tomato: 25, turmeric: 0.5, salt: 2 }, tadka(), extra), [katori()]);

const DALS: Dish[] = [
  dal('dal-tadka', 'Dal tadka', ['tadka dal', 'yellow dal', 'dal', 'daal'], { toor: 150 }),
  dal('dal-fry', 'Dal fry', ['daal fry', 'dal fried'], { toor: 100, masoor: 50 }, { oil: 3 }),
  dal('toor-dal', 'Toor dal', ['arhar dal', 'tuvar dal', 'tur dal', 'arhar ki dal'], { toor: 150 }),
  dal('masoor-dal', 'Masoor dal', ['red lentil dal', 'lal masoor', 'masur dal'], { masoor: 150 }),
  dal('moong-dal', 'Moong dal', ['mung dal', 'yellow moong dal', 'moong ki dal'], { moong: 150 }),
  dal('chana-dal', 'Chana dal', ['chane ki dal', 'bengal gram dal'], { chana: 150 }),
  dal('urad-dal', 'Urad dal', ['maa ki dal', 'kali dal', 'black gram dal'], { urad: 150 }),
  dal('dal-palak', 'Dal palak', ['palak dal', 'spinach dal'], { toor: 110, spinach: 60 }),
  dal('panchmel-dal', 'Panchmel dal', ['panchratna dal', 'mixed dal'], { toor: 40, moong: 30, chana: 30, masoor: 30, urad: 30 }),
  dal('dal-makhani-home', 'Dal makhani', ['dal makhni', 'maa ki dal makhani'], { urad: 120, rajma: 30 }, { butter: 8, cream: 10, ...onionTomato }),
  dal('moong-masoor-dal', 'Moong masoor dal', ['mixed lentil dal'], { moong: 75, masoor: 75 }),
  dal('amti', 'Amti', ['maharashtrian dal', 'katachi amti'], { toor: 150 }, { jaggery: 5, tamarind: 3 }),
  dal('dalma', 'Dalma', ['odia dalma'], { toor: 100, pumpkin: 30, eggplant: 20, raw_banana: 20 }),
  dal('khatti-dal', 'Khatti dal', ['sour dal', 'hyderabadi khatti dal'], { toor: 150 }, { tamarind: 5 }),
  dal('dal-dhokli', 'Dal dhokli', ['dal dhokri'], { toor: 120 }, { atta: 30, jaggery: 5, peanuts: 5 }),
  home('rajma', 'Rajma', ['rajma masala', 'kidney bean curry', 'rajmah'], 'dal', add({ rajma: 150, water: 50 }, onionTomato, masala, garam, { oil: 10 }), [katori()]),
  home('chole', 'Chole', ['chana masala', 'chhole', 'chickpea curry', 'pindi chole'], 'dal', add({ chana: 150, water: 50 }, onionTomato, masala, garam, { oil: 10 }), [katori()]),
  home('kala-chana', 'Kala chana curry', ['black chana', 'kale chane', 'kala chana masala'], 'dal', add({ chana: 150, water: 50 }, onionTomato, masala, { oil: 8 }), [katori()]),
  home('lobia', 'Lobia curry', ['black eyed peas curry', 'chawli', 'rongi'], 'dal', add({ lobia: 150, water: 50 }, onionTomato, masala, { oil: 8 }), [katori()]),
  home('matar-usal', 'Matar usal', ['vatana usal', 'dried pea curry'], 'dal', add({ matar_dry: 150, water: 40, coconut: 10 }, onionTomato, masala, { oil: 8 }), [katori()]),
  home('sprouts-usal', 'Sprouts usal', ['moong sprouts sabzi', 'matki usal'], 'dal', add({ sprouts: 150 }, onionTomato, masala, { oil: 6, coconut: 10 }), [katori(120)]),
  home('sambar', 'Sambar', ['sambhar', 'sambaar'], 'dal', add({ toor: 80, water: 120, tomato: 30, onion: 20, eggplant: 20, carrot: 20, pumpkin: 20, tamarind: 5 }, masala, { oil: 5, mustard_seed: 0.5, fenugreek_seed: 0.3 }), [katori(), { measure: 'ladle', grams: 60 }]),
  home('rasam', 'Rasam', ['saaru', 'tomato rasam', 'chaaru'], 'dal', add({ toor: 30, water: 200, tomato: 50, tamarind: 5, pepper: 0.5, cumin: 1 }, { ghee: 3, mustard_seed: 0.5, salt: 2, coriander: 3 }), [katori(), glass(200)]),
  home('kadhi', 'Kadhi', ['kadhi chawal kadhi', 'punjabi kadhi', 'besan kadhi'], 'dal', add({ curd: 100, besan: 20, water: 120, turmeric: 0.5, salt: 2 }, tadka('oil', 6), { fenugreek_seed: 0.3 }), [katori()]),
  home('kadhi-pakora', 'Kadhi pakora', ['pakode wali kadhi'], 'dal', add({ curd: 100, besan: 35, water: 110, onion: 15, turmeric: 0.5, salt: 2 }, tadka('oil', 12)), [katori()]),
  home('gujarati-kadhi', 'Gujarati kadhi', ['meethi kadhi'], 'dal', add({ curd: 100, besan: 15, water: 120, sugar: 6, salt: 2 }, tadka('ghee', 4)), [katori()]),
  home('chana-sundal', 'Chana sundal', ['sundal', 'kondakadalai sundal'], 'dal', add({ chana: 150, coconut: 15 }, { oil: 5, mustard_seed: 0.5, green_chilli: 2, salt: 1.5 }), [katori(100)]),
  home('moong-sprouts-salad', 'Moong sprouts salad', ['sprouts chaat', 'ankurit moong'], 'dal', add({ sprouts: 120, onion: 20, tomato: 20, cucumber: 20, lemon: 5, coriander: 3, salt: 1 }), [katori(100)]),
  home('chana-chaat', 'Chana chaat', ['chole chaat', 'kabuli chana chaat'], 'dal', add({ chana: 120, onion: 20, tomato: 20, lemon: 5, coriander: 3, chilli: 0.5, salt: 1.5 }), [katori(100)]),
  home('dal-baati-dal', 'Panchkuti dal', ['rajasthani dal', 'dal for baati'], 'dal', add({ toor: 50, chana: 40, moong: 30, urad: 30, water: 50 }, tadka('ghee', 10), masala), [katori()]),
];

// ── sabzis (home) ─────────────────────────────────────────────────────────────

/**
 * A sabzi's vegetables are stewed in the pan with the masala, not boiled and drained: they are the raw
 * rows, with the stewed yield and retention of data/foods/cooking.ts where Bognár gives a yield for
 * them; the other vegetables stay the tables' boiled rows.
 */
const STEWED: Partial<Record<IngredientKey, IngredientKey>> = {
  cauliflower: 'cauliflower_raw',
  cabbage: 'cabbage_raw',
  peas: 'peas_raw',
  potato: 'potato_raw',
  spinach: 'spinach_raw',
  carrot: 'carrot_raw',
  beans: 'beans_raw',
  eggplant: 'eggplant_raw',
};
const stewed = (veg: Ing): Ing => Object.fromEntries(Object.entries(veg).map(([k, g]) => [STEWED[k as IngredientKey] ?? k, g]));

const dry = (slug: string, name: string, aliases: string[], veg: Ing, extra: Ing = {}) =>
  home(slug, name, aliases, 'sabzi', add(stewed(veg), { oil: 10, onion: 20, cumin: 1, turmeric: 0.5, chilli: 0.5, coriander_seed: 1, salt: 2, coriander: 2 }, extra), [katori(100)]);
const curry = (slug: string, name: string, aliases: string[], veg: Ing, extra: Ing = {}) =>
  home(slug, name, aliases, 'sabzi', add(stewed(veg), onionTomato, masala, { oil: 12, water: 50 }, extra), [katori()]);

const SABZIS: Dish[] = [
  dry('aloo-gobi', 'Aloo gobi', ['aloo gobhi', 'gobi aloo', 'potato cauliflower'], { potato: 100, cauliflower: 120 }),
  dry('aloo-jeera', 'Jeera aloo', ['aloo jeera', 'jeera aaloo', 'cumin potatoes'], { potato: 200 }, { cumin: 2 }),
  curry('aloo-matar', 'Aloo matar', ['matar aloo', 'aloo mutter', 'potato peas curry'], { potato: 120, peas: 80 }),
  dry('bhindi-masala', 'Bhindi masala', ['bhindi sabzi', 'okra masala', 'bhindi'], { okra: 200 }, { oil: 4 }),
  dry('bhindi-fry', 'Bhindi fry', ['kurkuri bhindi', 'fried okra'], { okra: 200 }, { oil: 12 }),
  dry('bhindi-do-pyaza', 'Bhindi do pyaza', ['bhindi dopyaza'], { okra: 160, onion: 60 }, { oil: 4 }),
  home('baingan-bharta', 'Baingan bharta', ['baingan ka bharta', 'bharta', 'vangyache bharit'], 'sabzi', add({ eggplant: 220 }, onionTomato, masala, { oil: 10, coriander: 3 }), [katori()]),
  curry('baingan-masala', 'Baingan masala', ['brinjal curry', 'baingan ki sabzi'], { eggplant: 200 }),
  dry('aloo-baingan', 'Aloo baingan', ['baingan aloo', 'potato brinjal'], { potato: 100, eggplant: 120 }),
  dry('lauki-sabzi', 'Lauki sabzi', ['ghiya sabzi', 'doodhi sabzi', 'bottle gourd sabzi'], { lauki: 220 }, { tomato: 20 }),
  home('lauki-chana-dal', 'Lauki chana dal', ['ghiya chana dal', 'doodhi chana'], 'sabzi', add({ lauki: 120, chana: 80, water: 30 }, tadka('oil', 6), masala), [katori()]),
  dry('karela-fry', 'Karela fry', ['karela sabzi', 'bitter gourd fry', 'pavakkai'], { karela: 180 }, { oil: 8 }),
  dry('tori-sabzi', 'Tori sabzi', ['turai sabzi', 'ridge gourd sabzi', 'turiya'], { tori: 220 }, { tomato: 20 }),
  dry('kaddu-sabzi', 'Kaddu sabzi', ['khatta meetha kaddu', 'pumpkin sabzi', 'sitaphal sabzi'], { pumpkin: 220 }, { jaggery: 5 }),
  dry('patta-gobi', 'Patta gobi sabzi', ['cabbage sabzi', 'band gobhi'], { cabbage: 220 }),
  dry('cabbage-matar', 'Cabbage matar', ['patta gobi matar', 'cabbage peas'], { cabbage: 160, peas: 60 }),
  dry('gajar-matar', 'Gajar matar', ['carrot peas sabzi', 'matar gajar'], { carrot: 120, peas: 100 }),
  dry('beans-sabzi', 'Beans sabzi', ['french beans sabzi', 'green beans sabzi'], { beans: 220 }),
  home('beans-poriyal', 'Beans poriyal', ['beans thoran', 'beans palya'], 'sabzi', add({ beans: 200, coconut: 20 }, { coconut_oil: 6, mustard_seed: 0.5, urad: 3, green_chilli: 2, salt: 1.5 }), [katori(100)]),
  home('cabbage-thoran', 'Cabbage thoran', ['cabbage poriyal', 'muttaikose poriyal'], 'sabzi', add({ cabbage: 200, coconut: 25 }, { coconut_oil: 6, mustard_seed: 0.5, green_chilli: 2, turmeric: 0.3, salt: 1.5 }), [katori(100)]),
  home('carrot-poriyal', 'Carrot poriyal', ['carrot thoran', 'gajar poriyal'], 'sabzi', add({ carrot: 200, coconut: 20 }, { coconut_oil: 6, mustard_seed: 0.5, green_chilli: 2, salt: 1.5 }), [katori(100)]),
  home('beetroot-poriyal', 'Beetroot poriyal', ['beetroot thoran', 'chukandar sabzi'], 'sabzi', add({ beetroot: 200, coconut: 20 }, { coconut_oil: 6, mustard_seed: 0.5, salt: 1.5 }), [katori(100)]),
  curry('mix-veg', 'Mix veg', ['mixed vegetable sabzi', 'mixed veg curry', 'mix vegetable'], { potato: 50, carrot: 40, beans: 40, peas: 40, cauliflower: 40 }),
  dry('mix-veg-dry', 'Mixed vegetable sukhi sabzi', ['sukhi mix veg'], { potato: 60, carrot: 50, beans: 50, peas: 40 }),
  home('avial', 'Avial', ['aviyal'], 'sabzi', add({ raw_banana: 40, carrot: 40, beans: 40, pumpkin: 40, eggplant: 30, curd: 40, coconut: 30 }, { coconut_oil: 8, green_chilli: 2, cumin: 0.5, salt: 2 }), [katori()]),
  home('kootu', 'Kootu', ['koottu', 'poricha kootu'], 'sabzi', add({ moong: 60, lauki: 80, carrot: 40, coconut: 20, water: 30 }, { coconut_oil: 5, mustard_seed: 0.5, cumin: 0.5, salt: 2 }), [katori()]),
  curry('aloo-tamatar', 'Aloo tamatar', ['aloo tamatar ki sabzi', 'potato tomato curry', 'aloo rasedar'], { potato: 180, tomato: 40 }),
  home('dum-aloo', 'Dum aloo', ['kashmiri dum aloo', 'dum aaloo'], 'sabzi', add({ potato: 200, curd: 50 }, onionTomato, masala, garam, { oil: 15, fennel: 0.5, ginger: 2 }), [katori()]),
  dry('aloo-bhujia', 'Aloo bhujia sabzi', ['sukhe aloo', 'aloo ki sukhi sabzi', 'aloo fry'], { potato: 220 }),
  dry('aloo-shimla-mirch', 'Aloo shimla mirch', ['aloo capsicum', 'shimla mirch aloo'], { potato: 120, capsicum: 100 }),
  dry('besan-shimla-mirch', 'Besan shimla mirch', ['capsicum besan', 'bharwa shimla mirch dry'], { capsicum: 180, besan: 25 }),
  home('bharwa-shimla-mirch', 'Bharwa shimla mirch', ['stuffed capsicum'], 'sabzi', add({ capsicum: 150, potato: 100 }, masala, { oil: 10, onion: 20 }), [pieces(90, 'Stuffed capsicum')]),
  home('bharwa-baingan', 'Bharwa baingan', ['stuffed brinjal', 'bharli vangi', 'ennai kathirikai'], 'sabzi', add({ eggplant: 200, peanuts: 15, coconut: 10, onion: 20 }, masala, { oil: 15, jaggery: 3 }), [katori()]),
  home('bharwa-bhindi', 'Bharwa bhindi', ['stuffed okra', 'bharli bhendi'], 'sabzi', add({ okra: 200, besan: 10, coriander_seed: 2 }, masala, { oil: 12 }), [katori(100)]),
  curry('mushroom-masala', 'Mushroom masala', ['mushroom curry', 'khumb masala'], { mushroom: 200 }),
  curry('matar-mushroom', 'Matar mushroom', ['mushroom matar', 'peas mushroom'], { mushroom: 120, peas: 80 }),
  dry('mushroom-dry', 'Mushroom sukha', ['mushroom fry', 'dry mushroom sabzi'], { mushroom: 220 }),
  dry('gobi-matar', 'Gobi matar', ['cauliflower peas', 'matar gobhi'], { cauliflower: 150, peas: 70 }),
  curry('gobi-masala', 'Gobi masala', ['cauliflower curry', 'phool gobi masala'], { cauliflower: 200 }),
  dry('arbi-fry', 'Arbi fry', ['arbi masala', 'colocasia fry', 'seppankizhangu'], { arbi: 200 }, { oil: 6, lemon: 4 }),
  dry('kachche-kele-sabzi', 'Kachche kele ki sabzi', ['raw banana sabzi', 'vazhakkai poriyal', 'kela sabzi'], { raw_banana: 200 }),
  curry('kathal-sabzi', 'Kathal ki sabzi', ['jackfruit curry', 'kathal masala', 'raw jackfruit sabzi'], { jackfruit: 200 }),
  dry('shakarkandi-sabzi', 'Shakarkandi sabzi', ['sweet potato sabzi', 'ratalu'], { sweet_potato: 200 }),
  curry('chana-palak', 'Chana palak', ['palak chole', 'chickpeas spinach'], { chana: 110, spinach: 100 }),
  home('aloo-palak', 'Aloo palak', ['palak aloo', 'spinach potato'], 'sabzi', add({ potato: 100, spinach: 130 }, { onion: 20, garlic: 4, tomato: 20, oil: 10, cumin: 1, salt: 2, chilli: 0.5 }), [katori()]),
  home('sarson-ka-saag', 'Sarson ka saag', ['saag', 'sarson da saag', 'mustard greens'], 'sabzi', add({ sarson: 180, spinach: 60, makki_flour: 10, ghee: 12, onion: 20, garlic: 4, ginger: 3, green_chilli: 2, salt: 2 }), [katori()]),
  home('palak-saag', 'Palak saag', ['spinach saag', 'saag aloo palak'], 'sabzi', add({ spinach: 220, onion: 20, garlic: 4, oil: 10, salt: 2 }), [katori()]),
  dry('mooli-sabzi', 'Mooli sabzi', ['radish sabzi', 'mooli ki bhurji'], { mooli: 220 }),
  curry('kofta-lauki', 'Lauki kofta', ['ghiya kofta', 'doodhi kofta curry'], { lauki: 120, besan: 30 }, { oil: 15 }),
  curry('veg-korma-home', 'Veg korma', ['vegetable korma', 'veg kurma'], { potato: 50, carrot: 40, beans: 40, peas: 40, cashew: 10, coconut: 15, curd: 30 }, garam),
  curry('soya-chunks-curry', 'Soya chunks curry', ['soya badi', 'meal maker curry', 'nutrela curry'], { soy_chunks: 40, water: 140, potato: 50 }),
  dry('soya-bhurji', 'Soya bhurji', ['soya keema', 'soya granules'], { soy_chunks: 40, water: 100, peas: 40, tomato: 30 }),
  curry('tofu-curry', 'Tofu curry', ['tofu masala'], { tofu: 200 }),
  curry('corn-capsicum', 'Corn capsicum masala', ['makai shimla mirch', 'sweet corn sabzi'], { corn: 120, capsicum: 80 }),
  dry('tori-chana', 'Tori chana', ['turai chana dal'], { tori: 150, chana: 50 }),
  curry('aloo-rasila', 'Aloo ka jhol', ['aloo jhol', 'potato gravy'], { potato: 180, water: 60 }),
  curry('brinjal-gojju', 'Brinjal gojju', ['badanekayi gojju', 'kathirikai gothsu'], { eggplant: 180, tamarind: 6, jaggery: 5 }),
];

// ── paneer, tofu, soya (home) ────────────────────────────────────────────────

const paneerCurry = (slug: string, name: string, aliases: string[], extra: Ing) => home(slug, name, aliases, 'paneer', add({ paneer: 120 }, onionTomato, masala, { oil: 12, water: 40 }, extra), [katori()]);

const PANEER: Dish[] = [
  paneerCurry('palak-paneer', 'Palak paneer', ['saag paneer', 'paneer palak', 'spinach paneer'], { spinach: 150, tomato: -30, cream: 10 }),
  paneerCurry('matar-paneer', 'Matar paneer', ['mutter paneer', 'paneer matar'], { peas: 80 }),
  paneerCurry('kadai-paneer-home', 'Kadai paneer', ['karahi paneer', 'kadhai paneer'], { capsicum: 60, coriander_seed: 1 }),
  paneerCurry('shahi-paneer-home', 'Shahi paneer', ['paneer shahi korma'], { cashew: 10, cream: 15, curd: 20 }),
  paneerCurry('paneer-do-pyaza', 'Paneer do pyaza', ['paneer dopyaza'], { onion: 50 }),
  paneerCurry('paneer-butter-masala-home', 'Paneer butter masala', ['paneer makhani', 'pbm', 'paneer makhanwala'], { butter: 10, cream: 15, cashew: 8 }),
  home('paneer-bhurji', 'Paneer bhurji', ['bhurji paneer', 'scrambled paneer'], 'paneer', add({ paneer: 150, onion: 30, tomato: 30, capsicum: 20, oil: 8, turmeric: 0.5, chilli: 0.5, salt: 1.5 }), [katori(100)]),
  home('paneer-tikka-home', 'Paneer tikka', ['tandoori paneer', 'paneer tikka dry'], 'paneer', add({ paneer: 200, curd: 40, capsicum: 40, onion: 40, oil: 8, besan: 5 }, masala), [pieces(30, 'Tikka piece'), { measure: 'plate', grams: 200 }], { yield: 310 }),
  home('chilli-paneer-home', 'Chilli paneer', ['paneer chilli', 'chilly paneer'], 'paneer', add({ paneer: 150, capsicum: 50, onion: 40, cornstarch: 10, soy_sauce: 10, ketchup: 10, oil: 15, garlic: 5 }), [katori(150)]),
  home('paneer-kathi-roll', 'Paneer kathi roll', ['paneer roll', 'paneer frankie'], 'paneer', add({ paratha: 80, paneer: 60, onion: 20, capsicum: 15, ketchup: 8, oil: 5 }, masala), [pieces(185, 'Roll')]),
  home('paneer-sandwich', 'Paneer sandwich', ['paneer grilled sandwich'], 'paneer', add({ bread: 60, paneer: 40, onion: 15, tomato: 15, butter: 6 }), [pieces(136, 'Sandwich')]),
  home('soya-chaap', 'Soya chaap masala', ['malai chaap', 'chaap'], 'paneer', add({ soy_chunks: 50, maida: 20, water: 120, curd: 30, oil: 12 }, onionTomato, masala), [katori()]),
];

// ── chicken, mutton, fish, eggs (home) ───────────────────────────────────────

const meatCurry = (slug: string, name: string, aliases: string[], meat: Ing, extra: Ing = {}) =>
  home(slug, name, aliases, 'nonveg', add(meat, onionTomato, masala, garam, { oil: 14, water: 60 }, extra), [katori()]);

const NONVEG: Dish[] = [
  meatCurry('chicken-curry', 'Chicken curry', ['murgh curry', 'chicken gravy', 'desi chicken curry'], { chicken_thigh: 180 }),
  meatCurry('chicken-masala', 'Chicken masala', ['chicken bhuna', 'bhuna murgh'], { chicken_thigh: 180 }, { water: -30 }),
  meatCurry('butter-chicken-home', 'Butter chicken', ['murgh makhani', 'chicken makhani', 'makhan murgh'], { chicken: 180 }, { butter: 12, cream: 20, cashew: 8, oil: -8 }),
  meatCurry('chicken-korma-home', 'Chicken korma', ['murgh korma'], { chicken_thigh: 180 }, { curd: 40, cashew: 10 }),
  meatCurry('chicken-kadai', 'Kadai chicken', ['karahi chicken', 'chicken kadhai'], { chicken_thigh: 180 }, { capsicum: 50 }),
  meatCurry('chicken-do-pyaza', 'Chicken do pyaza', ['murgh do pyaza'], { chicken_thigh: 180 }, { onion: 60 }),
  meatCurry('chicken-saagwala', 'Chicken saagwala', ['palak chicken', 'saag chicken'], { chicken_thigh: 160, spinach: 100 }),
  meatCurry('chicken-stew', 'Chicken stew', ['kerala chicken stew', 'chicken ishtu'], { chicken: 160, potato: 60, carrot: 30, coconut_milk: 80 }, { tomato: -50, chilli: -1, water: -40 }),
  meatCurry('chettinad-chicken', 'Chicken chettinad', ['chettinad chicken'], { chicken_thigh: 180, coconut: 20 }, { pepper: 1, fennel: 0.5 }),
  home('tandoori-chicken-home', 'Tandoori chicken', ['tandoori murgh', 'chicken tandoori'], 'nonveg', add({ chicken_thigh: 250, curd: 50, lemon: 10, oil: 8, ginger: 5, garlic: 5 }, masala, garam), [pieces(120, 'Leg piece'), { measure: 'plate', grams: 250 }], { yield: 300 }),
  home('chicken-tikka-home', 'Chicken tikka', ['murgh tikka', 'chicken tikka dry'], 'nonveg', add({ chicken: 250, curd: 50, lemon: 10, oil: 8 }, masala, garam), [pieces(30, 'Tikka piece'), { measure: 'plate', grams: 200 }], { yield: 300 }),
  home('chilli-chicken-home', 'Chilli chicken', ['chicken chilli', 'chilly chicken'], 'nonveg', add({ chicken: 180, capsicum: 50, onion: 40, cornstarch: 15, egg: 10, soy_sauce: 12, ketchup: 10, oil: 18, garlic: 5 }), [katori(150)]),
  home('chicken-65', 'Chicken 65', ['chicken sixty five'], 'nonveg', add({ chicken: 200, cornstarch: 15, egg: 15, curd: 20, oil: 25 }, masala), [katori(120)], { yield: 250 }),
  home('chicken-soup', 'Chicken soup', ['chicken shorba', 'murgh shorba'], 'nonveg', add({ chicken: 60, water: 250, onion: 15, carrot: 15, garlic: 3, pepper: 0.5, salt: 1.5, butter: 3 }), [katori(200)]),
  home('chicken-kathi-roll', 'Chicken kathi roll', ['chicken roll', 'chicken frankie'], 'nonveg', add({ paratha: 80, chicken: 70, onion: 20, ketchup: 8, oil: 5 }, masala), [pieces(185, 'Roll')]),
  home('grilled-chicken', 'Grilled chicken breast', ['chicken breast', 'boiled chicken', 'grilled chicken'], 'nonveg', add({ chicken: 200, oil: 3, salt: 1, pepper: 0.5 }), [pieces(150, 'Breast')]),
  meatCurry('mutton-curry', 'Mutton curry', ['gosht curry', 'mutton gravy', 'bakre ka gosht'], { mutton: 180 }),
  meatCurry('rogan-josh-home', 'Rogan josh', ['mutton rogan josh', 'kashmiri rogan josh'], { mutton: 180, curd: 40 }, { fennel: 0.5, ginger: 2 }),
  meatCurry('mutton-korma-home', 'Mutton korma', ['gosht korma'], { mutton: 180, curd: 40, cashew: 10 }),
  meatCurry('keema-matar', 'Keema matar', ['matar keema', 'keema mutter', 'mince peas'], { keema: 150, peas: 60 }),
  meatCurry('mutton-keema', 'Mutton keema', ['keema', 'kheema', 'qeema'], { keema: 180 }, { water: -30 }),
  meatCurry('fish-curry', 'Fish curry', ['machli curry', 'macher jhol', 'meen kulambu'], { fish: 160 }, { tamarind: 4 }),
  home('fish-fry', 'Fish fry', ['tawa fish', 'machli fry', 'meen varuval'], 'nonveg', add({ fish: 200, besan: 10, oil: 15, lemon: 5 }, masala), [pieces(80, 'Fish piece')]),
  meatCurry('mustard-fish', 'Shorshe maach', ['sarson wali machli', 'mustard fish curry'], { fish: 160, mustard_seed: 6 }, { oil: -14, mustard_oil: 15, tomato: -50 }),
  meatCurry('fish-moilee', 'Fish moilee', ['meen molee', 'fish molee'], { fish: 160, coconut_milk: 80 }, { tomato: -30, chilli: -1, water: -40, coconut_oil: 5, oil: -5 }),
  meatCurry('prawn-curry', 'Prawn curry', ['jhinga curry', 'chingri malai', 'shrimp curry'], { prawns: 160, coconut_milk: 40 }),
  meatCurry('prawn-masala-home', 'Prawn masala', ['jhinga masala', 'prawns fry masala'], { prawns: 180 }, { water: -40 }),
  meatCurry('chicken-ghee-roast', 'Chicken ghee roast', ['mangalorean ghee roast'], { chicken_thigh: 180 }, { oil: -10, ghee: 20, tamarind: 3, water: -40 }),
];

const EGGS: Dish[] = [
  home('boiled-egg', 'Boiled egg', ['anda', 'ubla anda', 'egg boiled', 'hard boiled egg'], 'egg', { egg_boiled: 50 }, [pieces(50, 'Egg')]),
  home('omelette', 'Omelette', ['anda omelette', 'plain omelette', 'omlet'], 'egg', add({ egg: 100, oil: 5, salt: 0.5 }), [pieces(100, 'Two-egg omelette')], { yield: 100 }),
  home('masala-omelette', 'Masala omelette', ['masala omlet', 'desi omelette'], 'egg', add({ egg: 100, onion: 20, tomato: 15, green_chilli: 2, coriander: 2, oil: 6, salt: 0.5 }), [pieces(140, 'Two-egg omelette')], { yield: 140 }),
  home('egg-bhurji', 'Egg bhurji', ['anda bhurji', 'scrambled eggs indian'], 'egg', add({ egg: 150, onion: 30, tomato: 30, oil: 8, turmeric: 0.3, chilli: 0.5, salt: 1 }), [katori(120)], { yield: 200 }),
  home('egg-curry', 'Egg curry', ['anda curry', 'egg masala', 'mutta curry'], 'egg', add({ egg_boiled: 150 }, onionTomato, masala, { oil: 12, water: 60 }), [katori()]),
  home('egg-roll', 'Egg roll', ['anda roll', 'kolkata egg roll'], 'egg', add({ paratha: 80, egg: 50, onion: 20, ketchup: 8, oil: 6 }), [pieces(160, 'Roll')], { yield: 160 }),
  home('anda-paratha', 'Anda paratha', ['egg paratha', 'mughlai paratha home'], 'egg', add({ paratha: 80, egg: 50, oil: 6, onion: 10 }), [pieces(140, 'Paratha')], { yield: 140 }),
  home('egg-sandwich', 'Egg sandwich', ['anda sandwich'], 'egg', add({ bread: 60, egg_boiled: 50, butter: 6, onion: 10 }), [pieces(126, 'Sandwich')]),
];

// ── breads (home) ─────────────────────────────────────────────────────────────

const BREADS: Dish[] = [
  home('roti', 'Roti', ['chapati', 'chapatti', 'phulka', 'rotli', 'fulka'], 'bread', { chapati: 100 }, [{ measure: 'roti', grams: 40, label: 'Roti' }]),
  home('ghee-roti', 'Roti with ghee', ['ghee chapati', 'chupadi roti'], 'bread', { chapati: 100, ghee: 8 }, [{ measure: 'roti', grams: 43, label: 'Roti with ghee' }]),
  home('tawa-paratha', 'Plain paratha', ['paratha', 'parantha', 'tawa paratha', 'parotta home'], 'bread', { paratha: 100 }, [{ measure: 'paratha', grams: 80, label: 'Paratha' }]),
  home('aloo-paratha', 'Aloo paratha', ['aloo parantha', 'potato paratha', 'alu paratha'], 'bread', add({ paratha: 70, potato: 50, ghee: 6, onion: 5, green_chilli: 1, coriander: 1, salt: 0.5 }), [{ measure: 'paratha', grams: 130, label: 'Aloo paratha' }]),
  home('gobi-paratha', 'Gobi paratha', ['gobhi paratha', 'cauliflower paratha'], 'bread', add({ paratha: 70, cauliflower: 50, ghee: 6, salt: 0.5 }), [{ measure: 'paratha', grams: 125, label: 'Gobi paratha' }]),
  home('paneer-paratha', 'Paneer paratha', ['paneer parantha'], 'bread', add({ paratha: 70, paneer: 40, ghee: 6, salt: 0.5 }), [{ measure: 'paratha', grams: 115, label: 'Paneer paratha' }]),
  home('mooli-paratha', 'Mooli paratha', ['radish paratha'], 'bread', add({ paratha: 70, mooli: 40, ghee: 6, salt: 0.5 }), [{ measure: 'paratha', grams: 115, label: 'Mooli paratha' }]),
  home('pyaz-paratha', 'Pyaz paratha', ['onion paratha', 'pyaaz parantha'], 'bread', add({ paratha: 70, onion: 30, ghee: 6, salt: 0.5 }), [{ measure: 'paratha', grams: 105, label: 'Pyaz paratha' }]),
  home('lachha-paratha-home', 'Lachha paratha', ['laccha paratha', 'lachedar paratha'], 'bread', add({ paratha: 90, ghee: 10 }), [{ measure: 'paratha', grams: 100, label: 'Lachha paratha' }]),
  home('puri', 'Puri', ['poori', 'luchi', 'puri bhaji puri'], 'bread', { puri: 100 }, [pieces(25, 'Puri')]),
  home('bhatura-home', 'Bhatura', ['bhature', 'batura'], 'bread', add({ maida: 100, curd: 20, oil: 25, sugar: 2, salt: 1 }), [pieces(70, 'Bhatura')], { yield: 140 }),
  home('naan-home', 'Naan', ['nan', 'plain naan'], 'bread', { naan: 100 }, [pieces(90, 'Naan')]),
  home('makki-roti', 'Makki di roti', ['makki ki roti', 'corn roti', 'makai roti'], 'bread', add({ makki_flour: 60, water: 40, ghee: 5 }), [{ measure: 'roti', grams: 70, label: 'Makki roti' }], { yield: 85 }),
  home('bajra-roti', 'Bajra roti', ['bajre ki roti', 'bajra rotla', 'bhakri bajra'], 'bread', add({ millet: 100, ghee: 4 }), [{ measure: 'roti', grams: 60, label: 'Bajra roti' }]),
  home('jowar-roti', 'Jowar roti', ['jowar bhakri', 'jolada rotti', 'jowar ki roti'], 'bread', add({ jowar_flour: 60, water: 40 }), [{ measure: 'roti', grams: 55, label: 'Jowar roti' }], { yield: 75 }),
  home('missi-roti', 'Missi roti', ['besan roti'], 'bread', add({ atta: 40, besan: 30, water: 40, ghee: 4, onion: 5 }), [{ measure: 'roti', grams: 55, label: 'Missi roti' }], { yield: 95 }),
  home('thepla', 'Thepla', ['gujarati thepla', 'methi thepla'], 'bread', add({ atta: 60, curd: 15, water: 20, oil: 6, turmeric: 0.3, salt: 1 }), [pieces(35, 'Thepla')], { yield: 85 }),
  home('rumali-roti', 'Rumali roti', ['roomali roti'], 'bread', add({ maida: 50, atta: 20, water: 40, oil: 2 }), [pieces(45, 'Rumali roti')], { yield: 90 }),
  home('kulcha', 'Kulcha', ['plain kulcha', 'amritsari kulcha home'], 'bread', add({ maida: 70, curd: 15, water: 20, butter: 6, salt: 1 }), [pieces(80, 'Kulcha')], { yield: 100 }),
  home('bread-butter', 'Bread butter', ['bread with butter', 'butter toast'], 'bread', add({ bread: 50, butter: 7 }), [pieces(28, 'Slice with butter')]),
  home('bread-slice', 'Bread slice', ['white bread', 'double roti'], 'bread', { bread: 100 }, [pieces(25, 'Slice')]),
  home('pav', 'Pav', ['ladi pav', 'pav bun'], 'bread', add({ bread: 100, butter: 3 }), [pieces(40, 'Pav')]),
  home('papad', 'Papad', ['papadum', 'poppadom', 'appalam'], 'bread', { papad: 100 }, [pieces(12, 'Papad')]),
  home('sattu-paratha', 'Sattu paratha', ['sattu ka paratha', 'bihari paratha'], 'bread', add({ paratha: 70, besan: 30, onion: 10, ghee: 6, salt: 0.5 }), [{ measure: 'paratha', grams: 110, label: 'Sattu paratha' }], { yield: 110 }),
  home('dal-paratha', 'Dal paratha', ['dal ki puri paratha', 'chana dal paratha'], 'bread', add({ paratha: 70, chana: 40, ghee: 6, salt: 0.5 }), [{ measure: 'paratha', grams: 115, label: 'Dal paratha' }]),
];

// ── rice (home) ───────────────────────────────────────────────────────────────

const rice = (slug: string, name: string, aliases: string[], ing: Ing, portions: Portion[] = [katori(), { measure: 'plate', grams: 300 }]) => home(slug, name, aliases, 'rice', ing, portions);

const RICE: Dish[] = [
  rice('plain-rice', 'Plain rice', ['chawal', 'steamed rice', 'boiled rice', 'white rice', 'bhaat', 'sadam', 'rice'], { rice: 100 }),
  rice('brown-rice', 'Brown rice', ['brown chawal'], { brown_rice: 100 }),
  rice('jeera-rice-home', 'Jeera rice', ['jeera chawal', 'cumin rice'], add({ rice: 200, ghee: 8, cumin: 2, salt: 1.5 })),
  rice('veg-pulao-home', 'Veg pulao', ['vegetable pulao', 'pulav', 'pilaf'], add({ rice: 200, peas: 30, carrot: 30, beans: 20, onion: 20, ghee: 8, salt: 2 }, garam)),
  rice('matar-pulao', 'Matar pulao', ['peas pulao', 'green peas rice'], add({ rice: 200, peas: 50, ghee: 8, cumin: 1, salt: 2 })),
  rice('chicken-biryani-home', 'Chicken biryani', ['biryani', 'murgh biryani', 'chicken biriyani'], add({ rice: 200, chicken_thigh: 120, curd: 30, onion: 40, ghee: 10, oil: 8, salt: 2.5 }, masala, garam, { mint: 3 })),
  rice('mutton-biryani-home', 'Mutton biryani', ['gosht biryani', 'mutton biriyani'], add({ rice: 200, mutton: 120, curd: 30, onion: 40, ghee: 12, oil: 8, salt: 2.5 }, masala, garam)),
  rice('veg-biryani-home', 'Veg biryani', ['vegetable biryani', 'veg biriyani'], add({ rice: 200, potato: 30, carrot: 30, peas: 30, beans: 20, curd: 30, onion: 30, ghee: 10, salt: 2 }, masala, garam)),
  rice('egg-biryani-home', 'Egg biryani', ['anda biryani', 'egg biriyani'], add({ rice: 200, egg_boiled: 100, curd: 20, onion: 40, ghee: 10, oil: 6, salt: 2 }, masala, garam)),
  rice('khichdi', 'Khichdi', ['moong dal khichdi', 'khichri', 'khichadi'], add({ rice: 120, moong: 100, water: 60, ghee: 8, turmeric: 0.5, cumin: 1, salt: 2 }), [katori(200)]),
  rice('masala-khichdi', 'Masala khichdi', ['vegetable khichdi'], add({ rice: 110, toor: 80, potato: 30, peas: 30, tomato: 20, water: 50, ghee: 8, salt: 2 }, masala), [katori(200)]),
  rice('bisi-bele-bath', 'Bisi bele bath', ['bisibele bhath', 'sambar rice karnataka'], add({ rice: 120, toor: 80, carrot: 20, beans: 20, peas: 20, tamarind: 5, water: 60, ghee: 10, salt: 2 }, masala), [katori(200)]),
  rice('curd-rice', 'Curd rice', ['dahi chawal', 'thayir sadam', 'mosaru anna'], add({ rice: 150, curd: 120, milk: 20, oil: 3, mustard_seed: 0.5, salt: 1.5 }), [katori(200)]),
  rice('lemon-rice', 'Lemon rice', ['chitranna', 'elumichai sadam', 'nimbu chawal'], add({ rice: 200, lemon: 15, peanuts: 10, oil: 8, mustard_seed: 0.5, turmeric: 0.5, salt: 2 })),
  rice('tamarind-rice', 'Tamarind rice', ['puliyogare', 'puliyodharai', 'imli chawal'], add({ rice: 200, tamarind: 10, peanuts: 10, sesame: 3, oil: 12, jaggery: 3, salt: 2 })),
  rice('coconut-rice', 'Coconut rice', ['thengai sadam', 'kobbari annam'], add({ rice: 200, coconut: 40, coconut_oil: 8, cashew: 5, salt: 2 })),
  rice('tomato-rice', 'Tomato rice', ['thakkali sadam', 'tomato bath'], add({ rice: 200, tomato: 80, onion: 20, oil: 10, salt: 2 }, masala)),
  rice('egg-fried-rice-home', 'Egg fried rice', ['anda fried rice'], add({ rice: 200, egg: 60, carrot: 20, capsicum: 20, oil: 12, soy_sauce: 8, salt: 1 })),
  rice('veg-fried-rice-home', 'Veg fried rice', ['vegetable fried rice', 'fried rice'], add({ rice: 200, carrot: 30, beans: 20, capsicum: 20, cabbage: 20, oil: 12, soy_sauce: 8, salt: 1 })),
  rice('dal-chawal', 'Dal chawal', ['dal rice', 'daal chawal'], add({ rice: 150, toor: 100, water: 30, ghee: 5, turmeric: 0.3, salt: 1.5 }), [{ measure: 'plate', grams: 300 }]),
  rice('rajma-chawal', 'Rajma chawal', ['rajma rice'], add({ rice: 150, rajma: 100, water: 30, onion: 20, tomato: 25, oil: 6, salt: 1.5 }, masala), [{ measure: 'plate', grams: 330 }]),
  rice('chole-chawal', 'Chole chawal', ['chana chawal', 'chole rice'], add({ chana: 100, rice: 150, onion: 20, tomato: 25, water: 30, oil: 6, salt: 1.5 }, masala), [{ measure: 'plate', grams: 330 }]),
  rice('kadhi-chawal', 'Kadhi chawal', ['kadhi rice'], add({ rice: 150, curd: 80, besan: 15, water: 80, oil: 5, salt: 1.5 }), [{ measure: 'plate', grams: 330 }]),
  rice('sambar-rice', 'Sambar rice', ['sambar sadam', 'sambar chawal'], add({ rice: 150, toor: 60, tomato: 20, eggplant: 15, tamarind: 3, water: 60, ghee: 4, salt: 2 }, masala), [{ measure: 'plate', grams: 300 }]),
  rice('rasam-rice', 'Rasam rice', ['rasam sadam'], add({ rice: 150, toor: 20, tomato: 30, tamarind: 3, water: 100, ghee: 3, salt: 1.5, pepper: 0.3 }), [{ measure: 'plate', grams: 300 }]),
  rice('pongal', 'Ven pongal', ['pongal', 'khara pongal'], add({ rice: 150, moong: 70, water: 40, ghee: 12, pepper: 0.8, cumin: 1, cashew: 5, salt: 2 }), [katori(200)]),
];

// ── breakfast (home) ──────────────────────────────────────────────────────────

const BREAKFAST: Dish[] = [
  home('poha', 'Poha', ['kanda poha', 'aloo poha', 'pohe', 'chivda poha'], 'breakfast', add({ poha: 60, water: 60, onion: 25, potato: 25, peanuts: 8, oil: 7, turmeric: 0.5, lemon: 4, salt: 1.5, coriander: 2 }), [katori(150), { measure: 'plate', grams: 200 }]),
  home('upma', 'Upma', ['rava upma', 'sooji upma', 'uppittu'], 'breakfast', add({ semolina: 60, water: 150, onion: 20, oil: 8, mustard_seed: 0.5, urad: 3, peas: 10, salt: 1.5 }), [katori(150), { measure: 'plate', grams: 200 }]),
  home('idli', 'Idli', ['idly', 'rice idli', 'idli sambar idli'], 'breakfast', add({ idli_batter: 100, salt: 0.8 }), [pieces(40, 'Idli')]),
  home('rava-idli', 'Rava idli', ['sooji idli'], 'breakfast', add({ semolina: 40, curd: 40, water: 15, oil: 3, salt: 0.8 }), [pieces(45, 'Idli')]),
  home('plain-dosa', 'Plain dosa', ['sada dosa', 'dosai', 'dose'], 'breakfast', add({ idli_batter: 120, oil: 5, salt: 0.8 }), [pieces(80, 'Dosa')], { yield: 80 }),
  home('masala-dosa-home', 'Masala dosa', ['masala dosai', 'masale dose'], 'breakfast', add({ idli_batter: 120, oil: 7, potato: 70, onion: 15, mustard_seed: 0.3, turmeric: 0.3, salt: 1.2 }), [pieces(170, 'Masala dosa')], { yield: 170 }),
  home('rava-dosa', 'Rava dosa', ['sooji dosa', 'rava dosai'], 'breakfast', add({ semolina: 30, rice_raw: 15, maida: 10, water: 90, oil: 8, onion: 10, salt: 0.8 }), [pieces(90, 'Rava dosa')], { yield: 90 }),
  home('onion-uttapam', 'Onion uttapam', ['uttapam', 'oothappam', 'uthappa'], 'breakfast', add({ idli_batter: 130, onion: 30, tomato: 15, oil: 7, salt: 1 }), [pieces(150, 'Uttapam')], { yield: 150 }),
  home('medu-vada', 'Medu vada', ['vada', 'uddina vade', 'ulundu vadai'], 'breakfast', add({ urad_raw: 50, water: 30, oil: 15, onion: 5, salt: 0.8 }), [pieces(45, 'Vada')], { yield: 90 }),
  home('besan-cheela', 'Besan cheela', ['besan chilla', 'gram flour pancake', 'pudla'], 'breakfast', add({ besan: 50, water: 60, onion: 15, tomato: 10, oil: 5, salt: 0.8 }), [pieces(80, 'Cheela')], { yield: 110 }),
  home('moong-dal-cheela', 'Moong dal cheela', ['moong chilla', 'pesarattu'], 'breakfast', add({ moong: 80, rice_raw: 10, water: 20, onion: 10, oil: 5, salt: 0.8 }), [pieces(80, 'Cheela')], { yield: 110 }),
  home('dhokla', 'Dhokla', ['khaman dhokla', 'khaman'], 'breakfast', add({ besan: 60, water: 60, curd: 10, sugar: 4, oil: 5, mustard_seed: 0.5, salt: 1 }), [pieces(30, 'Dhokla piece')], { yield: 130 }),
  home('sabudana-khichdi', 'Sabudana khichdi', ['sabudana khichadi', 'sago khichdi', 'sabakki'], 'fasting', add({ sabudana: 70, water: 50, potato: 40, peanuts: 20, ghee: 8, green_chilli: 2, salt: 1.5 }), [katori(150)], { fasting: true }),
  home('oats-porridge', 'Oats porridge', ['oats with milk', 'daliya oats', 'oatmeal'], 'breakfast', add({ oats: 40, milk: 200, sugar: 5 }), [katori(200)], { yield: 230 }),
  home('masala-oats', 'Masala oats', ['savoury oats'], 'breakfast', add({ oats: 40, water: 180, onion: 15, carrot: 15, peas: 10, oil: 4, salt: 1 }), [katori(200)], { yield: 240 }),
  home('dalia', 'Dalia', ['daliya', 'broken wheat porridge', 'lapsi namkeen'], 'breakfast', add({ atta: 40, water: 160, peas: 15, carrot: 15, ghee: 4, salt: 1 }), [katori(200)], { yield: 220 }),
  home('vermicelli-upma', 'Semiya upma', ['vermicelli upma', 'sevai upma'], 'breakfast', add({ noodles: 150, onion: 20, peas: 10, oil: 8, mustard_seed: 0.5, salt: 1.2 }), [katori(150)]),
  home('bread-omelette', 'Bread omelette', ['bread omlet'], 'breakfast', add({ bread: 50, egg: 100, onion: 15, oil: 6, salt: 0.5 }), [pieces(160, 'Bread omelette')], { yield: 165 }),
  home('aloo-puri', 'Puri bhaji', ['aloo puri', 'poori bhaji', 'puri sabzi'], 'breakfast', add({ puri: 100, potato: 120, onion: 15, oil: 8, turmeric: 0.3, salt: 1.5 }), [{ measure: 'plate', grams: 240 }]),
  home('appam', 'Appam', ['palappam', 'hoppers'], 'breakfast', add({ idli_batter: 100, coconut_milk: 20, sugar: 3 }), [pieces(60, 'Appam')], { yield: 100 }),
  home('puttu', 'Puttu', ['puttu kadala'], 'breakfast', add({ rice_raw: 60, water: 30, coconut: 20, salt: 0.5 }), [katori(110)], { yield: 110 }),
  home('misal-pav-home', 'Misal pav', ['misal', 'misal paav'], 'breakfast', add({ sprouts: 100, onion: 30, tomato: 20, oil: 12, water: 60, coconut: 10, bread: 80 }, masala), [{ measure: 'plate', grams: 300 }]),
  home('pav-bhaji-home', 'Pav bhaji', ['pao bhaji', 'bhaji pav'], 'breakfast', add({ potato: 80, cauliflower: 30, peas: 30, capsicum: 20, tomato: 50, onion: 30, butter: 15, bread: 80 }, masala), [{ measure: 'plate', grams: 320 }]),
  home('akuri', 'Akuri', ['parsi scrambled eggs'], 'breakfast', add({ egg: 150, onion: 30, tomato: 20, ghee: 8, green_chilli: 2, salt: 1 }), [katori(120)], { yield: 200 }),
  home('sabudana-vada', 'Sabudana vada', ['sago vada', 'sabudana wada'], 'fasting', add({ sabudana: 50, potato: 60, peanuts: 15, oil: 15, salt: 1 }), [pieces(40, 'Vada')], { yield: 120, fasting: true }),
];

// ── snacks (home) ─────────────────────────────────────────────────────────────

const SNACKS: Dish[] = [
  home('samosa-home', 'Samosa', ['aloo samosa', 'samosa chaat samosa', 'singara'], 'snack', add({ maida: 40, potato: 60, peas: 10, oil: 25, salt: 1 }, masala), [pieces(75, 'Samosa')], { yield: 125 }),
  home('kachori', 'Kachori', ['khasta kachori', 'dal kachori'], 'snack', add({ maida: 50, moong: 30, oil: 25, salt: 1 }, masala), [pieces(55, 'Kachori')], { yield: 100 }),
  home('onion-pakora', 'Onion pakora', ['pyaz pakoda', 'kanda bhaji', 'onion bhaji'], 'snack', add({ onion: 100, besan: 50, water: 30, oil: 30, salt: 1 }, masala), [pieces(20, 'Pakora'), katori(100)], { yield: 180 }),
  home('aloo-pakora', 'Aloo pakora', ['aloo bhajji', 'potato bhaji', 'batata bhaji'], 'snack', add({ potato: 100, besan: 50, water: 30, oil: 30, salt: 1 }), [pieces(25, 'Pakora')], { yield: 180 }),
  home('paneer-pakora', 'Paneer pakora', ['paneer pakoda'], 'snack', add({ paneer: 100, besan: 40, water: 25, oil: 25, salt: 1 }), [pieces(30, 'Pakora')], { yield: 170 }),
  home('mirchi-bajji', 'Mirchi bajji', ['mirchi bhajji', 'mirchi vada'], 'snack', add({ green_chilli: 60, besan: 50, water: 30, oil: 30, salt: 1 }), [pieces(40, 'Bajji')], { yield: 150 }),
  home('bread-pakora', 'Bread pakora', ['bread pakoda'], 'snack', add({ bread: 60, potato: 40, besan: 30, water: 20, oil: 25, salt: 1 }), [pieces(80, 'Bread pakora')], { yield: 160 }),
  home('vada-pav-home', 'Vada pav', ['wada pav', 'batata vada pav'], 'snack', add({ bread: 50, potato: 70, besan: 20, water: 15, oil: 18, garlic: 3, salt: 1 }), [pieces(150, 'Vada pav')], { yield: 150 }),
  home('dahi-vada', 'Dahi vada', ['dahi bhalla', 'thayir vadai'], 'snack', add({ urad_raw: 40, water: 30, oil: 12, curd: 100, sugar: 5, salt: 1, cumin: 0.5 }), [pieces(80, 'Dahi vada')], { yield: 200 }),
  home('pani-puri', 'Pani puri', ['golgappa', 'puchka', 'gol gappe'], 'snack', add({ puri: 60, potato: 40, chana: 20, water: 150, tamarind: 8, mint: 3, salt: 2 }), [{ measure: 'plate', grams: 180, label: 'Plate (6 puris)' }]),
  home('bhel-puri', 'Bhel puri', ['bhel', 'jhal muri bhel'], 'snack', add({ poha: 40, peanuts: 10, onion: 20, tomato: 20, potato: 20, tamarind: 5, coriander: 3, salt: 1 }), [katori(120)]),
  home('sev-puri', 'Sev puri', ['papdi chaat sev puri'], 'snack', add({ puri: 40, besan: 15, oil: 8, potato: 30, onion: 15, tamarind: 5, curd: 20, salt: 1 }), [{ measure: 'plate', grams: 130 }]),
  home('papdi-chaat', 'Papdi chaat', ['dahi papdi chaat', 'papri chaat'], 'snack', add({ puri: 40, chana: 30, potato: 30, curd: 60, tamarind: 8, sugar: 4, salt: 1 }), [{ measure: 'plate', grams: 180 }]),
  home('aloo-tikki', 'Aloo tikki', ['tikki', 'aloo patties'], 'snack', add({ potato: 120, peas: 15, bread: 10, oil: 15, salt: 1 }, masala), [pieces(50, 'Tikki')], { yield: 150 }),
  home('aloo-tikki-chaat', 'Aloo tikki chaat', ['tikki chaat', 'ragda pattice'], 'snack', add({ potato: 100, chana: 40, oil: 12, curd: 40, tamarind: 6, onion: 10, salt: 1 }), [{ measure: 'plate', grams: 200 }]),
  home('sprout-bhel', 'Corn chaat', ['sweet corn chaat', 'bhutta chaat'], 'snack', add({ corn: 150, butter: 5, lemon: 5, chilli: 0.5, salt: 1 }), [katori(120)]),
  home('roasted-chana', 'Roasted chana', ['bhuna chana', 'phutana'], 'snack', add({ chana: 100, salt: 0.5 }), [katori(30)], { yield: 45 }),
  home('masala-peanuts', 'Masala peanuts', ['masala moongfali', 'roasted peanuts', 'moongfali'], 'snack', add({ peanuts: 100, besan: 10, oil: 5, chilli: 1, salt: 1 }), [katori(30)]),
  home('murmura-chivda', 'Murmura chivda', ['puffed rice chivda', 'kurmura'], 'snack', add({ poha: 80, peanuts: 15, oil: 8, turmeric: 0.3, salt: 1 }), [katori(30)], { yield: 100 }),
  home('poha-chivda', 'Poha chivda', ['chivda', 'chiwda', 'namkeen chivda'], 'snack', add({ poha: 80, peanuts: 20, cashew: 5, raisins: 5, oil: 15, sugar: 3, salt: 1 }), [katori(30)]),
  home('mathri', 'Mathri', ['mathi', 'mathiya'], 'snack', add({ maida: 70, ghee: 10, oil: 20, water: 15, salt: 1 }), [pieces(15, 'Mathri')], { yield: 105 }),
  home('khakhra', 'Khakhra', ['khakra'], 'snack', add({ atta: 80, oil: 8, water: 25, salt: 1 }), [pieces(15, 'Khakhra')], { yield: 92 }),
  home('veg-sandwich', 'Veg sandwich', ['bombay sandwich', 'vegetable sandwich'], 'snack', add({ bread: 75, cucumber: 20, tomato: 20, potato: 25, butter: 7, mint: 2, salt: 0.5 }), [pieces(150, 'Sandwich')]),
  home('grilled-cheese-sandwich', 'Veg grilled sandwich', ['grilled sandwich'], 'snack', add({ bread: 75, capsicum: 15, onion: 15, tomato: 15, butter: 10, paneer: 20 }), [pieces(150, 'Sandwich')]),
  home('maggi', 'Masala noodles', ['maggi', 'instant noodles masala'], 'snack', add({ noodles: 180, oil: 8, onion: 10, peas: 10, salt: 1.5 }, masala), [katori(200)]),
  home('veg-momos-home', 'Veg momos', ['momo', 'vegetable dumplings'], 'snack', add({ maida: 60, water: 30, cabbage: 50, carrot: 20, onion: 15, oil: 4, soy_sauce: 3, salt: 0.5 }), [pieces(25, 'Momo')], { yield: 175 }),
  home('chicken-momos-home', 'Chicken momos', ['chicken momo', 'chicken dumplings'], 'snack', add({ maida: 60, water: 30, keema: 60, onion: 15, cabbage: 20, oil: 3, salt: 0.5 }), [pieces(28, 'Momo')], { yield: 185 }),
  home('hara-bhara-kabab', 'Hara bhara kabab', ['harabhara kebab', 'veg kabab'], 'snack', add({ spinach: 80, peas: 50, potato: 60, besan: 15, oil: 12, salt: 1 }), [pieces(35, 'Kabab')], { yield: 200 }),
  home('dhokla-snack-handvo', 'Handvo', ['handva', 'gujarati handvo'], 'snack', add({ rice_raw: 40, toor: 30, curd: 30, lauki: 40, water: 40, oil: 10, sesame: 2, salt: 1 }), [pieces(80, 'Handvo slice')], { yield: 170 }),
  home('khandvi', 'Khandvi', ['patuli', 'suralichi vadi'], 'snack', add({ besan: 40, curd: 60, water: 60, oil: 6, coconut: 5, mustard_seed: 0.5, salt: 1 }), [pieces(20, 'Khandvi roll')], { yield: 140 }),
  home('banana-chips', 'Banana chips', ['kele ke chips', 'nendran chips'], 'snack', add({ raw_banana: 100, coconut_oil: 30, salt: 1 }), [katori(30)], { yield: 75 }),
];

// ── sweets (home) ─────────────────────────────────────────────────────────────

const SWEETS: Dish[] = [
  home('kheer', 'Rice kheer', ['kheer', 'payasam', 'chawal ki kheer'], 'sweet', add({ milk: 500, rice: 60, sugar: 40, cardamom: 0.5, almonds: 5 }), [katori(150)], { yield: 450 }),
  home('seviyan-kheer', 'Seviyan kheer', ['sheer khurma', 'vermicelli kheer', 'semiya payasam'], 'sweet', add({ milk: 500, noodles: 60, sugar: 40, ghee: 5, almonds: 5, dates: 10 }), [katori(150)], { yield: 450 }),
  home('sooji-halwa', 'Sooji halwa', ['rava sheera', 'suji ka halwa', 'kesari'], 'sweet', add({ semolina: 60, ghee: 30, sugar: 60, water: 150, cashew: 5, raisins: 5 }), [katori(100)], { yield: 280 }),
  home('gajar-halwa', 'Gajar ka halwa', ['gajar halwa', 'carrot halwa'], 'sweet', add({ carrot: 300, milk: 200, sugar: 60, ghee: 20, khoa: 30, cashew: 5 }), [katori(100)], { yield: 380 }),
  home('moong-dal-halwa', 'Moong dal halwa', ['moong halwa'], 'sweet', add({ moong: 150, ghee: 50, sugar: 70, milk: 80, almonds: 5 }), [katori(80)], { yield: 300 }),
  home('aate-ka-halwa', 'Aate ka halwa', ['atta halwa', 'kada prasad'], 'sweet', add({ atta: 60, ghee: 50, sugar: 60, water: 150 }), [katori(80)], { yield: 280 }),
  home('besan-ladoo', 'Besan ladoo', ['besan laddu', 'besan ke laddoo'], 'sweet', add({ besan: 100, ghee: 50, sugar: 80, cardamom: 0.5 }), [pieces(35, 'Ladoo')]),
  home('motichoor-ladoo', 'Motichoor ladoo', ['boondi ladoo', 'motichur laddu'], 'sweet', add({ besan: 80, oil: 40, sugar: 100, water: 50 }), [pieces(40, 'Ladoo')], { yield: 230 }),
  home('rava-ladoo', 'Rava ladoo', ['sooji laddu'], 'sweet', add({ semolina: 100, ghee: 40, sugar: 80, coconut: 20, cashew: 5 }), [pieces(35, 'Ladoo')]),
  home('coconut-ladoo', 'Coconut ladoo', ['nariyal laddu', 'thengai laddu'], 'sweet', add({ coconut: 150, condensed_milk: 100, ghee: 5 }), [pieces(25, 'Ladoo')], { yield: 220 }),
  home('gulab-jamun-home', 'Gulab jamun', ['gulabjamun', 'jamun'], 'sweet', add({ khoa: 100, maida: 15, oil: 30, sugar: 150, water: 100 }), [pieces(40, 'Gulab jamun with syrup')], { yield: 340 }),
  home('jalebi', 'Jalebi', ['jilebi', 'jalabi'], 'sweet', add({ maida: 100, curd: 20, water: 80, oil: 40, sugar: 150 }), [pieces(25, 'Jalebi')], { yield: 330 }),
  home('rasgulla', 'Rasgulla', ['rosogolla', 'rasagola'], 'sweet', add({ paneer: 100, sugar: 120, water: 200 }), [pieces(40, 'Rasgulla with syrup')], { yield: 300 }),
  home('rasmalai-home', 'Rasmalai', ['ras malai'], 'sweet', add({ paneer: 100, milk: 300, sugar: 80, almonds: 5, cardamom: 0.5 }), [pieces(60, 'Rasmalai with milk')], { yield: 350 }),
  home('kaju-katli', 'Kaju katli', ['kaju barfi', 'kaju katri'], 'sweet', add({ cashew: 100, sugar: 70, water: 30, ghee: 3 }), [pieces(12, 'Piece')], { yield: 175 }),
  home('milk-barfi', 'Barfi', ['milk barfi', 'khoa barfi', 'burfi'], 'sweet', add({ khoa: 200, sugar: 60, cardamom: 0.5, almonds: 5 }), [pieces(25, 'Barfi')]),
  home('peda', 'Peda', ['pedha', 'mathura peda'], 'sweet', add({ khoa: 200, sugar: 60, cardamom: 0.5 }), [pieces(20, 'Peda')]),
  home('mysore-pak', 'Mysore pak', ['mysorepak'], 'sweet', add({ besan: 100, ghee: 120, sugar: 150, water: 50 }), [pieces(30, 'Piece')], { yield: 370 }),
  home('shrikhand', 'Shrikhand', ['amrakhand', 'matho'], 'sweet', add({ curd: 300, sugar: 60, cardamom: 0.5 }), [katori(100)], { yield: 210 }),
  home('kulfi-home', 'Kulfi', ['malai kulfi', 'matka kulfi'], 'sweet', add({ milk: 500, sugar: 50, khoa: 30, almonds: 10 }), [pieces(70, 'Kulfi')], { yield: 300 }),
  home('chikki', 'Chikki', ['peanut chikki', 'gur chikki', 'gajak'], 'sweet', add({ peanuts: 100, jaggery: 80, ghee: 3 }), [pieces(20, 'Piece')], { yield: 175 }),
  home('til-ladoo', 'Til ladoo', ['tilkut', 'ellu urundai', 'sesame ladoo'], 'sweet', add({ sesame: 100, jaggery: 80, ghee: 3 }), [pieces(20, 'Ladoo')], { yield: 175 }),
  home('malpua', 'Malpua', ['malpua with rabri'], 'sweet', add({ maida: 60, milk: 80, sugar: 70, ghee: 30, water: 40 }), [pieces(50, 'Malpua')], { yield: 240 }),
  home('rabri', 'Rabri', ['rabdi', 'basundi'], 'sweet', add({ milk: 600, sugar: 50, almonds: 5 }), [katori(100)], { yield: 280 }),
  home('sandesh', 'Sandesh', ['sondesh'], 'sweet', add({ paneer: 200, sugar: 50, cardamom: 0.5 }), [pieces(25, 'Sandesh')], { yield: 230 }),
  home('modak', 'Modak', ['ukadiche modak', 'kozhukattai'], 'sweet', add({ rice_raw: 60, water: 60, coconut: 60, jaggery: 50, ghee: 5 }), [pieces(40, 'Modak')], { yield: 220 }),
  home('puran-poli', 'Puran poli', ['holige', 'obbattu', 'bobbatlu'], 'sweet', add({ chana: 100, jaggery: 60, maida: 60, water: 30, ghee: 15 }), [pieces(80, 'Puran poli')], { yield: 240 }),
  home('banana-sheera', 'Sheera', ['banana sheera', 'satyanarayan sheera'], 'sweet', add({ semolina: 60, banana: 60, ghee: 30, sugar: 50, milk: 120 }), [katori(100)], { yield: 290 }),
  home('phirni', 'Phirni', ['firni', 'ground rice pudding'], 'sweet', add({ milk: 500, rice_raw: 40, sugar: 50, cardamom: 0.5, almonds: 5 }), [katori(120)], { yield: 450 }),
  home('dry-fruit-ladoo', 'Dry fruit ladoo', ['dates ladoo', 'khajur pak'], 'sweet', add({ dates: 150, almonds: 30, cashew: 30, ghee: 5 }), [pieces(25, 'Ladoo')]),
];

// ── sides, chutneys, raitas, salads (home) ───────────────────────────────────

const SIDES: Dish[] = [
  home('boondi-raita', 'Boondi raita', ['raita', 'dahi boondi'], 'side', add({ curd: 150, besan: 15, oil: 8, cumin: 0.5, salt: 1 }), [katori(100)], { yield: 170 }),
  home('cucumber-raita', 'Cucumber raita', ['kheera raita', 'kakdi raita'], 'side', add({ curd: 150, cucumber: 60, cumin: 0.5, salt: 1, mint: 2 }), [katori(100)]),
  home('onion-raita', 'Onion tomato raita', ['pyaz raita', 'kachumber raita'], 'side', add({ curd: 150, onion: 30, tomato: 30, cumin: 0.5, salt: 1 }), [katori(100)]),
  home('plain-curd', 'Dahi', ['curd', 'yogurt', 'dahi katori', 'thayir'], 'side', { curd: 100 }, [katori(100)]),
  home('chaas', 'Chaas', ['buttermilk', 'mattha', 'majjige', 'moru'], 'drink', add({ curd: 80, water: 170, cumin: 0.5, salt: 1, mint: 1 }), [glass()]),
  home('green-chutney', 'Green chutney', ['hari chutney', 'pudina chutney', 'dhaniya chutney'], 'side', add({ coriander: 50, mint: 30, green_chilli: 5, lemon: 10, salt: 2, water: 20 }), [{ measure: 'tablespoon', grams: 15 }]),
  home('coconut-chutney', 'Coconut chutney', ['nariyal chutney', 'thengai chutney'], 'side', add({ coconut: 100, chana: 20, green_chilli: 5, water: 60, oil: 3, mustard_seed: 0.5, salt: 2 }), [{ measure: 'tablespoon', grams: 20 }, katori(50)]),
  home('tomato-chutney', 'Tomato chutney', ['thakkali chutney', 'tamatar chutney'], 'side', add({ tomato: 200, onion: 40, oil: 10, chilli: 2, salt: 2 }), [{ measure: 'tablespoon', grams: 20 }], { yield: 200 }),
  home('imli-chutney', 'Imli chutney', ['tamarind chutney', 'saunth', 'meethi chutney'], 'side', add({ tamarind: 50, jaggery: 60, water: 100, cumin: 1, salt: 2 }), [{ measure: 'tablespoon', grams: 20 }], { yield: 150 }),
  home('peanut-chutney', 'Peanut chutney', ['shenga chutney', 'groundnut chutney'], 'side', add({ peanuts: 100, green_chilli: 5, tamarind: 5, water: 60, salt: 2 }), [{ measure: 'tablespoon', grams: 20 }]),
  home('kachumber', 'Kachumber salad', ['kachumber', 'salad', 'indian salad'], 'side', add({ cucumber: 80, onion: 40, tomato: 60, lemon: 5, salt: 1, coriander: 3 }), [katori(100)]),
  home('nimbu-achar', 'Nimbu achar', ['lemon pickle', 'achar'], 'side', add({ lemon: 150, salt: 30, chilli: 5, mustard_oil: 20, sugar: 20 }), [{ measure: 'tablespoon', grams: 15 }], { yield: 200 }),
  home('aam-panna', 'Aam panna', ['kairi panha', 'raw mango drink'], 'drink', add({ mango: 100, sugar: 30, water: 300, cumin: 1, salt: 1.5 }), [glass()]),
  home('fruit-chaat', 'Fruit chaat', ['fruit salad indian', 'phal chaat'], 'side', add({ apple: 60, banana: 60, papaya: 60, pomegranate: 30, guava: 40, lemon: 5, salt: 0.5 }), [katori(150)]),
];

// ── drinks (home) ─────────────────────────────────────────────────────────────

const DRINKS: Dish[] = [
  home('chai', 'Masala chai', ['chai', 'tea with milk', 'cutting chai', 'adrak chai', 'doodh wali chai'], 'drink', add({ tea: 100, milk: 50, sugar: 8, ginger: 2, cardamom: 0.2 }), [{ measure: 'cup', grams: 150, label: 'Cup of chai' }]),
  home('chai-no-sugar', 'Chai without sugar', ['sugar free chai', 'pheeki chai'], 'drink', add({ tea: 100, milk: 50 }), [{ measure: 'cup', grams: 150, label: 'Cup of chai' }]),
  home('filter-coffee', 'Filter coffee', ['kaapi', 'south indian coffee', 'degree coffee'], 'drink', add({ coffee: 50, milk: 100, sugar: 8 }), [{ measure: 'cup', grams: 150, label: 'Tumbler' }]),
  home('milk-coffee', 'Coffee with milk', ['milk coffee', 'nescafe with milk'], 'drink', add({ coffee: 50, milk: 150, sugar: 6 }), [{ measure: 'cup', grams: 200, label: 'Mug' }]),
  home('haldi-doodh', 'Haldi doodh', ['turmeric milk', 'golden milk'], 'drink', add({ milk: 200, turmeric: 1, sugar: 5 }), [glass(200)]),
  home('sweet-lassi', 'Sweet lassi', ['lassi', 'meethi lassi', 'punjabi lassi'], 'drink', add({ curd: 200, milk: 50, sugar: 20 }), [glass()]),
  home('salted-lassi', 'Salted lassi', ['namkeen lassi', 'chaach lassi'], 'drink', add({ curd: 200, water: 50, salt: 1.5, cumin: 0.5 }), [glass()]),
  home('mango-lassi', 'Mango lassi', ['aam lassi'], 'drink', add({ curd: 150, mango: 100, sugar: 15 }), [glass()]),
  home('nimbu-pani', 'Nimbu pani', ['shikanji', 'lemonade', 'nimbu sharbat'], 'drink', add({ lemon: 20, sugar: 20, water: 230, salt: 1 }), [glass()]),
  home('coconut-water', 'Nariyal pani', ['coconut water', 'tender coconut', 'elaneer'], 'drink', { coconut_water: 100 }, [glass(250)]),
  home('badam-milk', 'Badam milk', ['badam doodh', 'almond milk drink'], 'drink', add({ milk: 200, almonds: 15, sugar: 15, cardamom: 0.2 }), [glass()]),
  home('banana-shake', 'Banana shake', ['banana milkshake', 'kela shake'], 'drink', add({ milk: 200, banana: 100, sugar: 10 }), [glass(300)]),
  home('mango-shake', 'Mango shake', ['mango milkshake', 'aam shake'], 'drink', add({ milk: 200, mango: 100, sugar: 15 }), [glass(300)]),
  home('cold-coffee', 'Cold coffee', ['iced coffee indian'], 'drink', add({ milk: 200, coffee: 30, sugar: 15, cream: 10 }), [glass(250)]),
  home('jaljeera', 'Jaljeera', ['jal jeera'], 'drink', add({ water: 240, lemon: 10, cumin: 2, mint: 3, salt: 2, jaggery: 5 }), [glass()]),
  home('sattu-drink', 'Sattu drink', ['sattu sharbat', 'sattu ka sharbat'], 'drink', add({ besan: 30, water: 220, lemon: 5, salt: 1.5 }), [glass()]),
  home('thandai', 'Thandai', ['sardai'], 'drink', add({ milk: 200, almonds: 10, fennel: 2, pepper: 0.3, sugar: 20, cardamom: 0.3 }), [glass()]),
  home('rose-milk', 'Rose milk', ['rose sharbat milk'], 'drink', add({ milk: 200, sugar: 20 }), [glass()]),
];

// ── fasting foods (vrat, home) ────────────────────────────────────────────────

const fast = (slug: string, name: string, aliases: string[], ing: Ing, portions: Portion[], o: { yield?: number } = {}) => home(slug, name, aliases, 'fasting', ing, portions, { ...o, fasting: true });

const FASTING: Dish[] = [
  fast('kuttu-puri', 'Kuttu puri', ['kuttu ki puri', 'buckwheat puri', 'kuttu poori'], add({ kuttu_flour: 60, potato: 30, oil: 20, salt: 0.8 }), [pieces(30, 'Puri')], { yield: 100 }),
  fast('kuttu-roti', 'Kuttu roti', ['kuttu ki roti', 'kuttu paratha'], add({ kuttu_flour: 60, potato: 30, ghee: 5, water: 20 }), [{ measure: 'roti', grams: 55, label: 'Kuttu roti' }], { yield: 100 }),
  fast('singhara-puri', 'Singhara puri', ['singhare ki puri', 'water chestnut flour puri'], add({ singhara_flour: 60, potato: 30, oil: 20, salt: 0.8 }), [pieces(30, 'Puri')], { yield: 100 }),
  fast('singhara-halwa', 'Singhara halwa', ['singhare ka halwa', 'singhara atta halwa'], add({ singhara_flour: 60, ghee: 40, sugar: 60, water: 150 }), [katori(80)], { yield: 270 }),
  fast('vrat-aloo', 'Vrat wale aloo', ['vrat aloo', 'upvas batata', 'farali aloo'], add({ potato: 200, ghee: 10, cumin: 1, green_chilli: 2, salt: 1.5, peanuts: 10 }), [katori(120)]),
  fast('sabudana-kheer', 'Sabudana kheer', ['sago kheer', 'javvarisi payasam'], add({ milk: 400, sabudana: 40, sugar: 35, cardamom: 0.3 }), [katori(150)], { yield: 400 }),
  fast('vrat-rice-samak', 'Samak rice khichdi', ['sama chawal', 'vrat ke chawal', 'barnyard millet khichdi'], add({ millet: 180, potato: 40, ghee: 8, peanuts: 10, salt: 1.5 }), [katori(150)]),
  fast('farali-chivda', 'Farali chivda', ['vrat chivda', 'farali namkeen'], add({ potato: 100, peanuts: 40, oil: 25, raisins: 10, sugar: 3, salt: 1 }), [katori(30)], { yield: 120 }),
  fast('aloo-tikki-vrat', 'Vrat aloo tikki', ['farali pattice', 'upvas tikki'], add({ potato: 150, kuttu_flour: 15, peanuts: 15, oil: 15, salt: 1 }), [pieces(50, 'Tikki')], { yield: 180 }),
  fast('lauki-kheer', 'Lauki kheer', ['dudhi halwa kheer', 'ghiya kheer'], add({ milk: 400, lauki: 150, sugar: 40, cardamom: 0.3 }), [katori(150)], { yield: 430 }),
  fast('shakarkandi-chaat-vrat', 'Shakarkandi chaat', ['sweet potato chaat', 'shakarkand chaat'], add({ sweet_potato: 200, lemon: 8, salt: 1, cumin: 0.5 }), [katori(120)]),
  fast('fruit-raita-vrat', 'Vrat fruit raita', ['phalahari raita'], add({ curd: 150, banana: 40, pomegranate: 20, sugar: 5 }), [katori(100)]),
  fast('dates-milk', 'Dates milk', ['khajur doodh', 'iftar dates milk'], add({ milk: 200, dates: 30 }), [glass()]),
  fast('arbi-vrat', 'Vrat arbi', ['farali arbi', 'arbi fry vrat'], add({ arbi: 200, ghee: 8, cumin: 1, salt: 1.5 }), [katori(100)]),
  fast('kuttu-cheela', 'Kuttu cheela', ['kuttu pancake', 'buckwheat cheela'], add({ kuttu_flour: 50, water: 60, potato: 20, oil: 6, salt: 0.8 }), [pieces(70, 'Cheela')], { yield: 120 }),
];

// ── fruit portions (home staples people log by piece) ────────────────────────

const FRUIT: Dish[] = [
  home('banana', 'Kela', ['banana', 'kela', 'vazhapazham'], 'side', { banana: 100 }, [pieces(118, 'Medium banana')]),
  home('mango', 'Aam', ['mango', 'aam', 'alphonso'], 'side', { mango: 100 }, [pieces(200, 'Mango, flesh'), katori(150)]),
  home('apple', 'Seb', ['apple', 'seb'], 'side', { apple: 100 }, [pieces(180, 'Medium apple')]),
  home('papaya', 'Papita', ['papaya', 'papita'], 'side', { papaya: 100 }, [katori(150)]),
  home('guava', 'Amrood', ['guava', 'amrud', 'peru'], 'side', { guava: 100 }, [pieces(100, 'Guava')]),
  home('watermelon', 'Tarbooz', ['watermelon', 'tarbuj'], 'side', { watermelon: 100 }, [katori(150)]),
];

// ── restaurant and delivery (50) ─────────────────────────────────────────────

const curryPlate = plates(350, 200);
const ricePlate = plates(450, 250);

export const RESTAURANT: Dish[] = [
  resto('butter-chicken', 'Butter chicken', ['butter chicken restaurant', 'murgh makhani'], 'nonveg', add({ chicken: 180, butter: 25, cream: 40, cashew: 10, tomato: 80, onion: 20, ginger: 4, garlic: 4, sugar: 5, oil: 10 }, masala, garam), curryPlate),
  resto('chicken-tikka-masala', 'Chicken tikka masala', ['chicken tikka gravy', 'ctm'], 'nonveg', add({ chicken: 180, butter: 15, cream: 30, oil: 15, tomato: 80, onion: 40, capsicum: 30 }, masala, garam), curryPlate),
  resto('kadai-chicken', 'Kadai chicken', ['chicken kadhai restaurant'], 'nonveg', add({ chicken_thigh: 180, oil: 25, capsicum: 50, onion: 50, tomato: 60 }, masala, garam), curryPlate),
  resto('chicken-korma', 'Chicken korma', ['murgh korma restaurant'], 'nonveg', add({ chicken_thigh: 180, cream: 30, cashew: 20, curd: 40, ghee: 20, onion: 50 }, masala, garam), curryPlate),
  resto('mutton-rogan-josh', 'Mutton rogan josh', ['rogan josh'], 'nonveg', add({ mutton: 180, ghee: 25, curd: 50, onion: 40, tomato: 30 }, masala, garam), curryPlate),
  resto('mutton-korma', 'Mutton korma', ['gosht korma restaurant'], 'nonveg', add({ mutton: 180, ghee: 25, cream: 25, cashew: 15, curd: 40, onion: 50 }, masala, garam), curryPlate),
  resto('paneer-butter-masala', 'Paneer butter masala', ['paneer makhani', 'pbm'], 'paneer', add({ paneer: 150, butter: 25, cream: 40, cashew: 10, tomato: 80, onion: 20, sugar: 5, oil: 10 }, masala, garam), curryPlate),
  resto('paneer-tikka-masala', 'Paneer tikka masala', ['paneer tikka gravy'], 'paneer', add({ paneer: 150, butter: 15, cream: 30, oil: 15, tomato: 80, onion: 40, capsicum: 30 }, masala, garam), curryPlate),
  resto('kadai-paneer', 'Kadai paneer', ['karahi paneer'], 'paneer', add({ paneer: 150, oil: 25, capsicum: 50, onion: 50, tomato: 60 }, masala, garam), curryPlate),
  resto('shahi-paneer', 'Shahi paneer', ['shahi paneer restaurant'], 'paneer', add({ paneer: 150, cream: 40, cashew: 20, ghee: 20, onion: 30, tomato: 40 }, masala, garam), curryPlate),
  resto('malai-kofta', 'Malai kofta', ['malai kofta curry'], 'paneer', add({ paneer: 80, potato: 80, maida: 10, oil: 30, cream: 40, cashew: 20, tomato: 60, onion: 30 }, masala, garam), curryPlate),
  resto('palak-paneer', 'Palak paneer', ['saag paneer restaurant'], 'paneer', add({ paneer: 130, spinach: 160, cream: 25, butter: 15, onion: 30, garlic: 5 }, masala), curryPlate),
  resto('dal-makhani', 'Dal makhani', ['dal makhni', 'black dal'], 'dal', add({ urad: 150, rajma: 30, butter: 30, cream: 40, tomato: 50, ginger: 4, garlic: 4 }, masala), curryPlate),
  resto('dal-tadka', 'Dal tadka', ['yellow dal tadka'], 'dal', add({ toor: 180, ghee: 20, onion: 20, tomato: 30, water: 60, garlic: 4, cumin: 1.5 }, masala), curryPlate),
  resto('chole', 'Chole', ['pindi chole', 'amritsari chole'], 'dal', add({ chana: 180, oil: 25, onion: 50, tomato: 60, ginger: 4, tea: 30 }, masala, garam), curryPlate),
  resto('navratan-korma', 'Navratan korma', ['navrattan korma'], 'sabzi', add({ potato: 40, carrot: 40, beans: 30, peas: 30, cauliflower: 30, paneer: 30, cream: 40, cashew: 20, raisins: 10, ghee: 20 }, masala, garam), curryPlate),
  resto('mix-veg', 'Mix veg', ['mixed veg restaurant'], 'sabzi', add({ potato: 50, carrot: 40, beans: 40, peas: 40, cauliflower: 40, capsicum: 30, oil: 25, butter: 10, tomato: 60, onion: 40 }, masala), curryPlate),
  resto('chole-bhature', 'Chole bhature', ['chhole bhature', 'chole bhatura'], 'bread', add({ chana: 150, oil: 50, onion: 40, tomato: 50, maida: 120, curd: 25 }, masala, garam), [{ measure: 'plate', grams: 420, label: 'Plate (2 bhature)' }], { yield: 420 }),
  resto('chole-kulche', 'Chole kulche', ['chole kulcha', 'matar kulcha'], 'bread', add({ chana: 150, oil: 20, onion: 30, tomato: 40, maida: 120, curd: 20, butter: 12 }, masala), [{ measure: 'plate', grams: 400, label: 'Plate (2 kulche)' }], { yield: 400 }),
  resto('chicken-biryani', 'Chicken biryani', ['chicken biryani restaurant', 'dum biryani'], 'rice', add({ rice: 280, chicken_thigh: 150, ghee: 25, oil: 15, curd: 40, onion: 60 }, masala, garam), ricePlate),
  resto('hyderabadi-mutton-biryani', 'Mutton biryani', ['hyderabadi biryani', 'gosht biryani'], 'rice', add({ rice: 280, mutton: 150, ghee: 30, oil: 15, curd: 40, onion: 60 }, masala, garam), ricePlate),
  resto('veg-biryani', 'Veg biryani', ['vegetable biryani restaurant'], 'rice', add({ rice: 280, potato: 40, carrot: 40, peas: 30, beans: 30, paneer: 30, ghee: 25, oil: 10, curd: 40, onion: 40 }, masala, garam), ricePlate),
  resto('egg-biryani', 'Egg biryani', ['anda biryani restaurant'], 'rice', add({ rice: 280, egg_boiled: 100, ghee: 25, oil: 10, curd: 30, onion: 60 }, masala, garam), ricePlate),
  resto('jeera-rice', 'Jeera rice', ['jeera chawal restaurant'], 'rice', add({ rice: 280, ghee: 20, cumin: 3, salt: 2 }), plates(300, 180)),
  resto('veg-pulao', 'Veg pulao', ['pulao restaurant'], 'rice', add({ rice: 280, peas: 40, carrot: 40, ghee: 20, salt: 2 }, garam), plates(350, 200)),
  resto('veg-fried-rice', 'Veg fried rice', ['fried rice restaurant', 'schezwan fried rice'], 'rice', add({ rice: 280, carrot: 30, beans: 30, cabbage: 30, capsicum: 20, oil: 25, soy_sauce: 12, salt: 1 }), plates(380, 220)),
  resto('chicken-fried-rice', 'Chicken fried rice', ['chicken fried rice restaurant'], 'rice', add({ rice: 280, chicken: 80, egg: 50, carrot: 20, capsicum: 20, oil: 25, soy_sauce: 12 }), plates(420, 240)),
  resto('hakka-noodles', 'Veg hakka noodles', ['hakka noodles', 'chowmein', 'chow mein'], 'snack', add({ noodles: 250, cabbage: 40, carrot: 30, capsicum: 30, onion: 20, oil: 25, soy_sauce: 12, vinegar: 5 }), plates(380, 220)),
  resto('chilli-chicken', 'Chilli chicken', ['chilly chicken dry', 'chilli chicken gravy'], 'nonveg', add({ chicken: 200, cornstarch: 20, egg: 15, oil: 40, capsicum: 50, onion: 50, soy_sauce: 15, ketchup: 15, garlic: 6 }), plates(300, 170), { yield: 380 }),
  resto('chilli-paneer', 'Chilli paneer', ['chilly paneer dry'], 'paneer', add({ paneer: 180, cornstarch: 20, oil: 40, capsicum: 50, onion: 50, soy_sauce: 15, ketchup: 15, garlic: 6 }), plates(300, 170), { yield: 370 }),
  resto('gobi-manchurian', 'Gobi manchurian', ['gobhi manchurian', 'cauliflower manchurian'], 'snack', add({ cauliflower: 200, maida: 30, cornstarch: 20, oil: 45, onion: 30, capsicum: 20, soy_sauce: 15, ketchup: 15, garlic: 6 }), plates(300, 170), { yield: 360 }),
  resto('veg-manchurian', 'Veg manchurian', ['manchurian gravy', 'veg manchurian dry'], 'snack', add({ cabbage: 120, carrot: 50, maida: 30, cornstarch: 20, oil: 45, onion: 30, soy_sauce: 15, ketchup: 15 }), plates(300, 170), { yield: 340 }),
  resto('veg-momos', 'Veg momos', ['steamed momos', 'momos'], 'snack', add({ maida: 120, water: 60, cabbage: 100, carrot: 40, onion: 30, oil: 10, soy_sauce: 6 }), [{ measure: 'plate', grams: 210, label: 'Plate (6 momos)' }, { measure: 'half_plate', grams: 105, label: 'Half plate (3 momos)' }], { yield: 350 }),
  resto('chicken-momos', 'Chicken momos', ['chicken steamed momos'], 'snack', add({ maida: 120, water: 60, keema: 120, onion: 30, cabbage: 40, oil: 8 }), [{ measure: 'plate', grams: 220, label: 'Plate (6 momos)' }, { measure: 'half_plate', grams: 110, label: 'Half plate (3 momos)' }], { yield: 370 }),
  resto('tandoori-chicken', 'Tandoori chicken', ['tandoori chicken full', 'tandoori murgh'], 'nonveg', add({ chicken_thigh: 400, curd: 80, butter: 20, lemon: 15, oil: 10 }, masala, garam), [{ measure: 'plate', grams: 450, label: 'Full (4 pieces)' }, { measure: 'half_plate', grams: 230, label: 'Half (2 pieces)' }], { yield: 470 }),
  resto('chicken-tikka', 'Chicken tikka', ['murgh tikka restaurant'], 'nonveg', add({ chicken: 300, curd: 60, butter: 15, oil: 10, lemon: 10 }, masala, garam), [{ measure: 'plate', grams: 250, label: 'Plate (8 pieces)' }, { measure: 'half_plate', grams: 125 }], { yield: 360 }),
  resto('paneer-tikka', 'Paneer tikka', ['paneer tikka restaurant'], 'paneer', add({ paneer: 250, curd: 50, capsicum: 50, onion: 50, butter: 15, oil: 10 }, masala, garam), [{ measure: 'plate', grams: 250, label: 'Plate (8 pieces)' }, { measure: 'half_plate', grams: 125 }], { yield: 400 }),
  resto('fish-curry', 'Fish curry', ['fish curry restaurant', 'goan fish curry'], 'nonveg', add({ fish: 180, coconut_milk: 80, oil: 25, onion: 40, tomato: 40, tamarind: 5 }, masala), curryPlate),
  resto('prawn-masala', 'Prawn masala', ['prawns masala restaurant', 'jhinga masala'], 'nonveg', add({ prawns: 180, oil: 30, onion: 50, tomato: 50, butter: 10 }, masala, garam), curryPlate),
  resto('masala-dosa', 'Masala dosa', ['masala dosa restaurant'], 'breakfast', add({ idli_batter: 150, oil: 12, butter: 5, potato: 100, onion: 20, salt: 1.5 }), [pieces(230, 'Masala dosa'), { measure: 'plate', grams: 380, label: 'Plate with sambar and chutney' }], { yield: 230 }),
  resto('idli-sambar', 'Idli sambar', ['idli vada sambar', 'idli plate'], 'breakfast', add({ idli_batter: 160, toor: 50, water: 80, tomato: 20, eggplant: 15, coconut: 30, oil: 6, salt: 2 }), [{ measure: 'plate', grams: 340, label: 'Plate (2 idli, sambar, chutney)' }]),
  resto('vada-sambar', 'Vada sambar', ['medu vada sambar'], 'breakfast', add({ urad_raw: 80, water: 50, oil: 30, toor: 50, tomato: 20, coconut: 30, salt: 2 }), [{ measure: 'plate', grams: 280, label: 'Plate (2 vada, sambar, chutney)' }], { yield: 280 }),
  resto('pav-bhaji', 'Pav bhaji', ['pav bhaji restaurant', 'butter pav bhaji'], 'snack', add({ potato: 100, cauliflower: 30, peas: 30, capsicum: 30, tomato: 60, onion: 30, butter: 35, bread: 100 }, masala), [{ measure: 'plate', grams: 400, label: 'Plate (2 pav)' }]),
  resto('vada-pav', 'Vada pav', ['wada pav street'], 'snack', add({ bread: 50, potato: 70, besan: 25, water: 15, oil: 25, garlic: 4, salt: 1 }), [pieces(160, 'Vada pav')], { yield: 160 }),
  resto('samosa', 'Samosa', ['samosa street', 'punjabi samosa'], 'snack', add({ maida: 50, potato: 70, peas: 10, oil: 35, salt: 1 }, masala), [pieces(100, 'Samosa')], { yield: 160 }),
  resto('veg-thali', 'Veg thali', ['thali', 'veg meals', 'north indian thali'], 'rice', add({ rice: 150, chapati: 80, toor: 120, paneer: 50, potato: 60, cauliflower: 40, curd: 80, ghee: 20, oil: 20, onion: 40, tomato: 60, sugar: 20, milk: 40 }, masala), [{ measure: 'plate', grams: 750, label: 'Thali' }]),
  resto('non-veg-thali', 'Non-veg thali', ['chicken thali', 'non veg meals'], 'rice', add({ rice: 150, chapati: 80, chicken_thigh: 120, toor: 100, curd: 80, ghee: 15, oil: 25, onion: 40, tomato: 60 }, masala, garam), [{ measure: 'plate', grams: 700, label: 'Thali' }]),
  resto('butter-naan', 'Butter naan', ['naan butter', 'butter nan'], 'bread', add({ naan: 100, butter: 10 }), [pieces(100, 'Butter naan')]),
  resto('garlic-naan', 'Garlic naan', ['garlic nan'], 'bread', add({ naan_garlic: 100, butter: 10 }), [pieces(100, 'Garlic naan')]),
  resto('lachha-paratha', 'Lachha paratha', ['laccha paratha restaurant'], 'bread', add({ paratha: 100, butter: 12 }), [pieces(110, 'Lachha paratha')]),
];

export const HOME: Dish[] = [...DALS, ...SABZIS, ...PANEER, ...NONVEG, ...EGGS, ...BREADS, ...RICE, ...BREAKFAST, ...SNACKS, ...SWEETS, ...SIDES, ...DRINKS, ...FASTING, ...FRUIT];
export const DISHES: Dish[] = [...HOME, ...RESTAURANT];
