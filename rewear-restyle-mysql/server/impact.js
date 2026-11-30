// CO2e "avoided" estimate for buying/selling a pre-loved garment instead of a new one.
// avoided = new_garment_footprint x displacement x replacement - resale_operations
// All numbers below are PLANNING ASSUMPTIONS taken from the low end of published ranges
// (see /impact page for sources). Change them here and the whole site updates.
export const PARAMS = {
  displacement: 0.54, // share of second-hand purchases that really replace a NEW purchase (WRAP benchmark)
  replacement: 0.5,   // how much of a new garment's life a used one covers (assumption)
  opsKg: 0.3          // packaging + delivery of the resale itself (assumption)
};

// kg CO2e to make one NEW garment (production stage, low end of published ranges)
export const NEW_FOOTPRINT = {
  'T-Shirts': 4.5, 'Shirts': 6, 'Jeans': 11.2, 'Trousers': 9, 'Jackets': 12, 'Dresses': 8,
  'Sweaters': 10, 'Hoodies': 10, 'Coats': 15, 'Shorts': 5, 'Sportswear': 6, 'Other': 5
};

export function co2Avoided(category) {
  const f = NEW_FOOTPRINT[category] ?? NEW_FOOTPRINT.Other;
  const v = f * PARAMS.displacement * PARAMS.replacement - PARAMS.opsKg;
  return Math.max(0, Math.round(v * 10) / 10);
}

export function methodology() {
  return {
    params: PARAMS,
    rows: Object.keys(NEW_FOOTPRINT).map((category) => ({
      category, new_kg: NEW_FOOTPRINT[category], avoided_kg: co2Avoided(category)
    }))
  };
}
