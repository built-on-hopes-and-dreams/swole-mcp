/**
 * The ingredients the Indian dish set is written from (lifestyle D-3, owner's O-1 (b)): each a row of
 * the open tables in data/foods/source (dataset and row id), chosen with all of energy, protein, fat,
 * carbohydrate and fibre present so every dish has the five. Cooked rows are used for staples
 * (boiled pulses, cooked rice, breads), so a dish's weight is the sum of its parts and the cooking
 * changes of the staple (water taken up, nutrients lost) are those the table measured.
 *
 * `derived` rows are made from a table row by a stated, reproducible step, where the open tables have
 * no row for an Indian staple: each is listed for the nutritionist review (data/foods/README.md, "Nutritionist review list").
 */
export const INGREDIENTS = {
  // cereals, flours, breads
  atta: 'usda-sr:168893', // Wheat flour, whole-grain
  maida: 'usda-sr:168894', // Wheat flour, white, all-purpose, enriched, bleached
  rice: 'usda-sr:169757', // Rice, white, long-grain, regular, unenriched, cooked without salt
  rice_raw: 'usda-sr:169756', // Rice, white, long-grain, regular, raw, unenriched
  brown_rice: 'usda-sr:169704', // Rice, brown, long-grain, cooked
  chapati: 'cnf:7250', // Indian, bread, chapati or roti, whole wheat
  chapati_plain: 'cnf:7253', // Indian, bread, chapati or roti, plain
  paratha: 'cnf:7251', // Bread, Indian, paratha, whole wheat
  naan: 'cnf:6606', // Indian, bread, naan
  naan_garlic: 'cnf:7912', // Indian, bread, naan, garlic
  puri: 'cofid:11-911', // Puri, homemade
  bread: 'usda-sr:174924', // Bread, white, commercially prepared
  semolina: 'bls:C218000', // Soft wheat semolina (sooji, rava)
  besan: 'usda-sr:174288', // Chickpea flour (besan)
  millet: 'usda-sr:168871', // Millet, cooked (bajra)
  jowar_flour: 'usda-fdn:2512373', // Flour, sorghum
  makki_flour: 'usda-sr:170290', // Corn flour, whole-grain, yellow
  sabudana: 'usda-sr:169717', // Tapioca, pearl, dry
  kuttu_flour: 'cnf:4488', // Grains, buckwheat flour, whole-groat
  oats: 'usda-sr:173904', // Cereals, oats, regular and quick, dry
  noodles: 'usda-sr:168919', // Noodles, egg, cooked
  cornstarch: 'usda-sr:169698', // Cornstarch
  papad: 'cnf:5492', // Indian, papad
  // pulses (cooked unless named raw)
  toor: 'usda-sr:172437', // Pigeon peas (red gram), cooked, boiled, without salt
  masoor: 'bls:H730032', // Lentil red, mature, boiled
  moong: 'cnf:3298', // Beans, mung (green gram), boiled
  chana: 'usda-sr:173757', // Chickpeas (bengal gram), cooked, boiled, without salt
  rajma: 'usda-sr:173740', // Beans, kidney, cooked, boiled, without salt
  urad: 'cnf:3301', // Beans, mungo, boiled
  urad_raw: 'usda-sr:174259', // Mungo beans, mature seeds, raw
  lobia: 'usda-sr:173759', // Cowpeas (black-eyed), cooked, boiled
  matar_dry: 'usda-sr:172429', // Peas, split, cooked, boiled
  sprouts: 'cnf:2009', // Beans, mung, sprouted, boiled
  soy_chunks: 'cnf:3327', // Soy protein concentrate (textured soy, dry)
  tofu: 'usda-sr:172475', // Tofu, raw, firm
  // dairy and fats
  milk: 'usda-sr:171265', // Milk, whole, 3.25% milkfat
  milk_toned: 'usda-sr:171267', // Milk, reduced fat, 2% milkfat
  milk_buffalo: 'usda-sr:171280', // Milk, indian buffalo, fluid
  curd: 'usda-sr:171284', // Yogurt, plain, whole milk
  paneer: 'cofid:12-495', // Cheese, Paneer
  ghee: 'cnf:7829', // Butter, clarified butter (ghee)
  butter: 'usda-sr:173410', // Butter, salted
  cream: 'usda-sr:170859', // Cream, fluid, heavy whipping
  milk_powder: 'bls:M882000', // Whole milk powder
  condensed_milk: 'bls:M181400', // Condensed milk min. 8 % fat, sweetened
  oil: 'usda-sr:171017', // Oil, sunflower, linoleic (refined oil)
  mustard_oil: 'usda-sr:172337', // Oil, mustard
  coconut_oil: 'usda-sr:171412', // Oil, coconut
  // vegetables
  onion: 'usda-sr:170000',
  tomato: 'usda-sr:170457',
  potato: 'usda-sr:170440', // Potatoes, boiled, without skin
  cauliflower: 'usda-sr:170397', // boiled
  okra: 'usda-sr:169261', // boiled
  spinach: 'usda-sr:168463', // boiled
  sarson: 'usda-sr:169257', // Mustard greens, boiled
  eggplant: 'usda-sr:169229', // boiled
  cabbage: 'usda-sr:169976', // boiled
  peas: 'usda-sr:170420', // green, boiled
  carrot: 'usda-sr:170394', // boiled
  beans: 'usda-sr:169141', // green beans, boiled
  lauki: 'usda-sr:169233', // Gourd, white-flowered (calabash), boiled
  karela: 'usda-sr:168394', // Balsam-pear (bitter gourd), boiled
  tori: 'usda-sr:168415', // Gourd, dishcloth (towelgourd), boiled
  pumpkin: 'usda-sr:168449', // boiled
  capsicum: 'usda-sr:170427', // Peppers, sweet, green, raw
  mushroom: 'usda-sr:169251', // Mushrooms, white, raw
  garlic: 'usda-sr:169230',
  ginger: 'usda-sr:169231',
  green_chilli: 'usda-sr:170497',
  coriander: 'usda-sr:169997', // leaves
  mint: 'usda-sr:173475', // spearmint, fresh
  lemon: 'usda-sr:167747', // juice
  cucumber: 'usda-sr:168409',
  mooli: 'usda-sr:168451', // Radishes, oriental, raw
  beetroot: 'usda-sr:169146', // boiled
  sweet_potato: 'usda-sr:168484', // boiled
  arbi: 'usda-sr:168486', // Taro, cooked
  raw_banana: 'usda-sr:168216', // Plantains, green, boiled
  jackfruit: 'usda-sr:174687', // raw
  corn: 'usda-sr:169999', // sweet, boiled
  // raw vegetables stewed in sabzis (their yield and retention: data/foods/cooking.ts)
  cauliflower_raw: 'usda-sr:169986',
  cabbage_raw: 'usda-sr:169975',
  peas_raw: 'usda-sr:170419', // green
  potato_raw: 'usda-sr:170026', // flesh and skin (no flesh-only raw row)
  spinach_raw: 'usda-sr:168462',
  carrot_raw: 'usda-sr:170393',
  beans_raw: 'usda-sr:169961', // snap, green
  eggplant_raw: 'usda-sr:169228',
  // meat, fish, eggs
  chicken: 'cnf:842', // Chicken, broiler, breast, meat, roasted
  chicken_thigh: 'usda-sr:172388', // thigh, meat only, roasted
  mutton: 'usda-sr:175304', // Game meat, goat, cooked, roasted (Indian mutton is goat)
  keema: 'usda-sr:172544', // Lamb, ground, cooked, broiled
  fish: 'usda-sr:174185', // Fish, carp, cooked, dry heat (rohu and katla are carps)
  prawns: 'cnf:3212', // Crustaceans, shrimp, boiled or steamed
  egg_boiled: 'usda-sr:173424',
  egg: 'usda-sr:171287', // raw
  // nuts, seeds, sweeteners, fruit
  peanuts: 'usda-sr:173806', // dry-roasted
  cashew: 'usda-sr:170162',
  almonds: 'usda-sr:170567',
  coconut: 'usda-sr:170169', // meat, raw
  coconut_milk: 'usda-sr:170172',
  sesame: 'usda-sr:170150',
  raisins: 'usda-sr:168165',
  dates: 'usda-sr:171726',
  tamarind: 'usda-sr:167763',
  sugar: 'usda-sr:169655',
  jaggery: 'usda-sr:168833', // derived note: brown sugar stands for jaggery (no jaggery row)
  banana: 'usda-sr:173944',
  mango: 'usda-sr:169910',
  apple: 'usda-sr:171688',
  orange: 'usda-sr:169097',
  papaya: 'cnf:1628',
  guava: 'usda-sr:173044',
  pomegranate: 'usda-sr:169134',
  grapes: 'usda-sr:174683',
  watermelon: 'usda-sr:167765',
  // spices, condiments
  chilli: 'usda-sr:171319', // chili powder
  salt: 'usda-sr:173468',
  mustard_seed: 'usda-sr:170929',
  cardamom: 'usda-sr:170919',
  cinnamon: 'usda-sr:171320',
  cloves: 'usda-sr:171321',
  pepper: 'usda-sr:170931',
  fennel: 'usda-sr:171323',
  coriander_seed: 'usda-sr:170922',
  cumin: 'usda-sr:170923',
  turmeric: 'usda-sr:172231',
  fenugreek_seed: 'usda-sr:171324',
  bay_leaf: 'usda-sr:170917',
  soy_sauce: 'cnf:3403',
  ketchup: 'bls:R141100',
  vinegar: 'bls:R122000',
  // drinks
  tea: 'usda-sr:173227', // black, brewed
  coffee: 'usda-sr:171890', // brewed
  water: 'usda-sr:173647',
  coconut_water: 'usda-sr:170174',
} as const;

export type IngredientKey = keyof typeof INGREDIENTS | keyof typeof DERIVED;

/**
 * Staples the open tables lack, made from a table row by a stated step (each in the review list):
 * - `dry`: the row with water removed to `waterG` g per 100 g (every other nutrient scaled by the dry
 *   matter, the recipe-calculation weight-change step), for a flour of a food the tables give fresh.
 * - `mix`: parts by weight of other ingredients (reconstitution).
 * - `same`: another ingredient's values under the Indian staple's name, where the tables have the
 *   unprocessed form only (flattened rice is rice that is parboiled and flattened).
 */
export const DERIVED = {
  singhara_flour: { dry: 'water_chestnut_fresh', waterG: 10, note: 'water chestnut flour: fresh Chinese water chestnut (usda-sr:170066) dried to 10 g water per 100 g' },
  khoa: { mix: { milk_powder: 70, water: 30 }, note: 'khoa (milk solids, 30 % moisture): whole milk powder 70 + water 30' },
  poha: { same: 'rice_raw', note: 'flattened rice (poha): raw white rice values (no flattened rice row in the open tables)' },
  idli_batter: { mix: { rice_raw: 30, urad_raw: 10, water: 60 }, note: 'idli/dosa batter: raw rice 3 : urad 1 by weight, with water (fermented; fermentation changes are not modelled)' },
} as const;

/** Source rows used only by derived ingredients. */
export const DERIVED_SOURCES = { water_chestnut_fresh: 'usda-sr:170066' } as const;
