import QRCode from 'qrcode';
import { getListing } from './listings.mjs';
import { LANDMARKS } from './photo-import.mjs';
export function registerLocalBoard(app, db, config) {
  app.get('/api/referencias', (_req, res) => res.json(LANDMARKS));
  app.get('/api/anuncios/:id/qr', async (req, res) => {
    await getListing(db, Number(req.params.id), null);
    const data = await QRCode.toBuffer(`${config.appOrigin}/anuncios/${Number(req.params.id)}`, { type: 'png', width: 320, margin: 2, errorCorrectionLevel: 'M' });
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).send(data);
  });
}
