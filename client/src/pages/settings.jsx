import { Download, Eraser } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Field, MoneyField, Page, readMoney } from '../components/ui.jsx';
import { naira, num, timeText } from '../lib/format.js';

export function Backup() {
  const [at, setAt] = useState(null);
  return (
    <Page area="Settings / Data" title="Backup / Restore" intro="Download a copy of every record, and keep it somewhere safe away from this computer.">
      <div className="split is-even">
        <Card title="Database backup" intro="Every branch, product, invoice, payment and customer in one JSON file.">
          <p className="muted">The file holds customer names, phone numbers and balances. Passwords are not included. To restore a whole database, use MongoDB's own <code>mongodump</code> and <code>mongorestore</code>.</p>
          <a className="btn btn-primary" href="/api/backup" download onClick={() => setAt(new Date())}><Download size={16} /> Back up now</a>
        </Card>
        <Card title="Result">{at ? <p role="status">Backup started at {timeText(at)}. Your browser saves the file in its downloads folder.</p> : <p className="muted">No backup run yet.</p>}</Card>
      </div>
    </Page>
  );
}

const SIZES = [['60x60', '60 × 60 cm'], ['40x40', '40 × 40 cm'], ['30x30', '30 × 30 cm'], ['30x60', '30 × 60 cm'], ['60x120', '60 × 120 cm'], ['25x40', '25 × 40 cm (wall)'], ['20x30', '20 × 30 cm (wall)'], ['other', 'Other size...']];
const BLANK = { length: '', width: '', size: '60x60', w: '', l: '', perCarton: '4', extra: '10', price: '' };
export function TilesCalculator() {
  const [f, setF] = useState(BLANK);
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const [tw, tl] = f.size === 'other' ? [Number(f.w), Number(f.l)] : f.size.split('x').map(Number);
  const area = Number(f.length) * Number(f.width);
  // Work in whole square centimetres, so 3.6 m x 1 m with 60 cm tiles is exactly 10 tiles, not 11.
  const needed = tw * tl > 0 ? Math.ceil(Math.round(area * 1e4 * (100 + Number(f.extra || 0))) / 100 / (tw * tl)) : 0;
  const cartons = Number(f.perCarton) > 0 ? Math.ceil(needed / Number(f.perCarton)) : 0;
  const number = (key, label, props) => <Field label={label} type="number" min="0" step="any" value={f[key]} onChange={set(key)} {...props} />;
  return (
    <Page area="Settings / Tools" title="Tiles Calculator" intro="Work out how many tiles and cartons a floor or wall needs, with extra for cuts and breakages." actions={<Button onClick={() => setF(BLANK)}><Eraser size={16} /> Clear</Button>}>
      <div className="split is-even">
        <Card title="Area and tile"><div className="form">{number('length', 'Room length (m)')}{number('width', 'Room width (m)')}<Field label="Tile size" as="select" value={f.size} onChange={set('size')}>{SIZES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field>{number('perCarton', 'Tiles per carton', { min: 1, step: 1 })}
          {f.size === 'other' && <>{number('w', 'Tile width (cm)')}{number('l', 'Tile length (cm)')}</>}{number('extra', 'Extra for cuts and breakage (%)')}<MoneyField label="Price per carton (₦, optional)" value={f.price} onChange={(price) => setF({ ...f, price })} /></div></Card>
        <Card title="What to supply" intro="Updates as you type.">{cartons > 0 ? <div className="stats is-stack">
            <div className="is-main"><span>Cartons to supply</span><strong>{num(cartons)}</strong><small>{num(cartons * Number(f.perCarton))} tiles in all</small></div><div><span>Area</span><strong>{num(area)} m²</strong></div><div><span>Tiles needed</span><strong>{num(needed)}</strong></div>
            <div><span>Carton covers</span><strong>{num((tw * tl * Number(f.perCarton)) / 1e4)} m²</strong></div><div><span>Cost</span><strong>{readMoney(f.price) ? naira(cartons * readMoney(f.price)) : '-'}</strong>{!readMoney(f.price) && <small>Enter a carton price</small>}</div></div> : <p className="report-empty">Enter the room length and width to see the result.</p>}
          <p className="muted">Tiles are rounded up to whole cartons. Use about 10% extra for straight laying and 15% for diagonal patterns or rooms with many corners.</p></Card>
      </div>
    </Page>
  );
}
