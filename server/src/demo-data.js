/** Everything here is invented. Phone numbers use the unassigned 0800 000 block. */
const people = {
  nigerian: [['Adaeze', 'Chinedu', 'Folake', 'Tunde', 'Halima', 'Sadiq', 'Ngozi', 'Emeka', 'Yetunde', 'Garba', 'Ifeoma', 'Bashir'], ['Okonkwo', 'Adeyemi', 'Danjuma', 'Eze', 'Balogun', 'Lawal', 'Nwosu', 'Ogunleye', 'Yakubu', 'Obi']],
  southAfrican: [['Thabo', 'Lerato', 'Sipho', 'Nomvula', 'Pieter', 'Zanele', 'Kagiso', 'Anika', 'Mandla', 'Naledi'], ['Dlamini', 'Nkosi', 'van der Merwe', 'Mokoena', 'Botha', 'Khumalo', 'Naidoo', 'Mahlangu', 'Pretorius', 'Zulu']],
  english: [['Oliver', 'Harriet', 'Alfie', 'Imogen', 'Rupert', 'Beatrice', 'Nigel', 'Poppy', 'Graham', 'Florence'], ['Ashworth', 'Pemberton', 'Hargreaves', 'Whitlock', 'Thornton', 'Bramley', 'Fairfax', 'Oakley', 'Wetherby', 'Langley']],
  american: [['Mason', 'Savannah', 'Tyler', 'Brooke', 'Austin', 'Madison', 'Wyatt', 'Kayla', 'Hunter', 'Dakota'], ['Miller', 'Hendricks', 'Sullivan', 'Carter', 'Whitaker', 'Brooks', 'Dawson', 'Reynolds', 'Hayes', 'Callahan']],
};
const cultures = Object.values(people);

export const branches = [
  { name: 'Harbour Road', head: 'Oliver Pemberton', state: 'Lagos', address: '12 Harbour Road' },
  { name: 'Kestrel Market', head: 'Lerato Mokoena', state: 'Kano', address: '4 Kestrel Market Lane' },
  { name: 'Summit Park', head: 'Tyler Hendricks', state: 'Abuja', address: '88 Summit Park Avenue' },
];
export const partnerNames = ['Baobab Site Works', 'Highveld Plumbing Co', 'Cotswold Fixings', 'Blue Mesa Builders', 'Savanna Roofing', 'Tablecrest Interiors', 'Pennine Tiles', 'Redwood Contractors'];

const inch = ['1/2 inch', '3/4 inch', '1 inch', '2 inch'];
/** group: [storekeeper group, base price in naira, product names, sizes] */
export const catalogue = {
  'PVC Pipes & Fittings': ['Plumbing Store', 900, ['Kudu PVC Elbow', 'Kudu PVC Socket', 'Kudu PVC Tee', 'Marlin Pressure Pipe'], inch],
  'PPR Fittings': ['Plumbing Store', 1400, ['Protea PPR Union', 'Protea PPR Valve', 'Protea PPR Reducer'], inch],
  'Water Tanks': ['Yard', 68000, ['Hippo Storage Tank', 'Heron Slimline Tank'], ['500 L', '1000 L', '2000 L']],
  'Pumps': ['Plumbing Store', 54000, ['Otter Surface Pump', 'Dolphin Booster Pump'], ['0.5 HP', '1 HP', '1.5 HP']],
  'Sanitary Wares': ['Showroom', 47000, ['Windermere Close-Coupled WC', 'Magnolia Wash Basin', 'Aspen Corner Bath'], ['White', 'Ivory']],
  'Taps & Showers': ['Showroom', 12500, ['Camden Basin Mixer', 'Savannah Rain Shower', 'Dakota Kitchen Tap'], ['Chrome', 'Matt Black']],
  'Floor & Wall Tiles': ['Yard', 8800, ['Karoo Stone Tile', 'Brighton Gloss Tile', 'Sedona Clay Tile'], ['30 x 30 cm', '60 x 60 cm']],
  'Cement & Adhesives': ['Yard', 9200, ['Ironbark Cement', 'Gecko Tile Adhesive', 'Marble Arch Grout'], ['25 kg', '50 kg']],
  'Paints': ['Showroom', 16500, ['Harmattan Emulsion', 'Cornish Satin Paint', 'Prairie Gloss'], ['4 L', '20 L']],
  'Roofing': ['Yard', 7600, ['Falcon Longspan Sheet', 'Thatchfield Ridge Cap'], ['0.45 mm', '0.55 mm']],
  'Fasteners & Tools': ['Showroom', 2300, ['Badger Wood Screws', 'Maverick Claw Hammer', 'Springbok Tape Measure'], ['Small', 'Large']],
};
export const expenses = [['Diesel for delivery van', 'Fuel station'], ['Generator servicing', 'Workshop'], ['Office stationery', 'Stationery shop'], ['Loading and offloading', 'Yard hands'], ['Internet subscription', 'Internet provider']];

/** Small seeded generator (mulberry32), so every install gets the same demo. */
export function random(seed) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick = (list) => list[int(0, list.length - 1)];
  return { next, int, pick };
}

/** n different full names, taking the four cultures in turn. */
export function fullNames(n, rng) {
  const names = new Set();
  for (let i = 0; names.size < n; i += 1) {
    const [first, last] = cultures[i % cultures.length];
    names.add(`${rng.pick(first)} ${rng.pick(last)}`);
  }
  return [...names];
}
