import { Download } from 'lucide-react';
import { useState } from 'react';
import { Card, Field, MoneyField, Page, readMoney } from '../components/ui.jsx';
import { naira, num } from '../lib/format.js';

export const Backup = () => (
  <Page area="Settings" title="Backup" intro="Downloads every record as one JSON file.">
    <Card className="narrow"><p>The file holds customer names, phone numbers and balances, so keep it somewhere safe. Passwords are not included. To restore a whole database, use MongoDB's own <code>mongodump</code> and <code>mongorestore</code>.</p><a className="btn btn-primary" href="/api/backup" download><Download size={16} /> Download backup</a></Card>
  </Page>
);

const SIZES = [['60x60', '60 × 60 cm'], ['40x40', '40 × 40 cm'], ['30x30', '30 × 30 cm'], ['30x60', '30 × 60 cm'], ['60x120', '60 × 120 cm'], ['25x40', '25 × 40 cm (wall)'], ['20x30', '20 × 30 cm (wall)'], ['other', 'Other size...']];
export function TilesCalculator() {
  const [f, setF] = useState({ length: '', width: '', size: '60x60', w: '', l: '', perCarton: '4', extra: '10', price: '' });
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const [tw, tl] = f.size === 'other' ? [Number(f.w), Number(f.l)] : f.size.split('x').map(Number);
  const area = Number(f.length) * Number(f.width);
  // Work in whole square centimetres, so 3.6 m x 1 m with 60 cm tiles is exactly 10 tiles, not 11.
  const needed = tw * tl > 0 ? Math.ceil(Math.round(area * 1e4 * (100 + Number(f.extra || 0))) / 100 / (tw * tl)) : 0;
  const cartons = Number(f.perCarton) > 0 ? Math.ceil(needed / Number(f.perCarton)) : 0;
  const number = (key, label, props) => <Field label={label} type="number" min="0" step="any" value={f[key]} onChange={set(key)} {...props} />;
  return (
    <Page area="Settings" title="Tiles Calculator" intro="Work out how many tiles and cartons a floor or wall needs, with extra for cuts and breakages.">
      <div className="split is-even">
        <Card title="Area and tile"><div className="form">{number('length', 'Room length (m)')}{number('width', 'Room width (m)')}<Field label="Tile size" as="select" value={f.size} onChange={set('size')}>{SIZES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field>{number('perCarton', 'Tiles per carton', { min: 1, step: 1 })}
          {f.size === 'other' && <>{number('w', 'Tile width (cm)')}{number('l', 'Tile length (cm)')}</>}{number('extra', 'Extra for cuts and breakage (%)')}<MoneyField label="Price per carton (₦, optional)" value={f.price} onChange={(price) => setF({ ...f, price })} /></div></Card>
        <Card title="What to supply" intro="Updates as you type."><div className="stats is-stack"><div className="is-main"><span>Cartons to supply</span><strong>{num(cartons)}</strong></div><div><span>Area</span><strong>{num(area)} m²</strong></div><div><span>Tiles needed</span><strong>{num(needed)}</strong></div>{readMoney(f.price) > 0 && <div><span>Cost</span><strong>{naira(cartons * readMoney(f.price))}</strong></div>}</div></Card>
      </div>
    </Page>
  );
}
