/** The badge of a stock row: its colour and its words. */
export const stockLevel = (s) => (s.quantity <= 0 ? ['off', 'Out of stock'] : s.quantity <= s.reorderLevel ? ['warn', 'Running low'] : ['ok', 'In stock']);
export const fullName = (p) => `${p?.name ?? ''} ${p?.description ?? ''}`.trim();
/** What the registers show under a product's name: its ID and its description. */
export const idLine = (p) => [p?.code, p?.description].filter(Boolean).join(' · ');
