import { DEMO_DATE, monthShift } from './model.js';

export function seed() {
  const shops = [
    ['shop05', '05', 'Shop 05', 'Physical'], ['shop03', '03', 'Shop 03', 'Physical'],
    ['warehouse', 'WH', 'Main Warehouse', 'Warehouse'], ['kamwala', 'KMW', 'Kamwala Showroom', 'Physical'],
    ['online', 'WEB', 'Online Store', 'Online']
  ].map(([id, code, name, type]) => ({ id, code, name, type }));
  const attendants = ['Mika Banda', 'Tari Moyo', 'Noah Phiri', 'Zuri Tembo', 'Ari Mwale'].map((name, i) => ({ id: 'A' + i, name, active: true }));
  const suppliers = ['Northline Appliances', 'Copperleaf Distribution', 'Kafue Home Supply', 'Mopane Retail Supply'].map((name, i) => ({ id: 'SUP' + i, name }));
  const products = [
    ['58-inch QLED TV', 'Televisions', 13200], ['32-inch LED TV', 'Televisions', 3500], ['Univa 405 stove', 'Cooking', 5700],
    ['Alitop soundbar', 'Audio', 2100], ['240 L chest freezer', 'Cooling', 9850], ['Double-door refrigerator', 'Cooling', 11600],
    ['6 kg washing machine', 'Laundry', 7200], ['Digital microwave', 'Cooking', 2250], ['Tower fan', 'Cooling', 1150]
  ].map(([name, category, price], i) => ({ id: 'P' + i, sku: 'GC-10' + i, name, category, price: price * 100, tracked: i < 3, threshold: 3 }));
  const sales = [];
  const payments = [];
  function addSale(date, shopId, attendant, product, price, receipts, released = false, tracked = false) {
    const id = 'SL-' + String(101 + sales.length).padStart(4, '0');
    sales.push({ id, date, shopId, attendantId: 'A' + attendant, productId: tracked ? 'P' + product : '',
      item: products[product].name, qty: 1, unitPrice: price * 100, note: '', releaseDate: released ? (receipts.at(-1)?.[2] || date) : '' });
    for (const [amount, method, paymentDate] of receipts) payments.push({ id: 'PAY-' + (payments.length + 1), saleId: id,
      date: paymentDate || date, amount: amount * 100, method, reference: '', note: '' });
  }
  const d = DEMO_DATE;
  addSale(d, 'shop05', 0, 0, 13200, [[10000, 'Airtel Money'], [3200, 'Airtel Money']], false, true);
  addSale(d, 'warehouse', 2, 4, 9850, [[6000, 'Bank / other']]);
  addSale(d, 'shop03', 1, 2, 5700, [[5700, 'Cash']], true);
  addSale(d, 'online', 3, 1, 3500, []);
  addSale(d, 'shop05', 0, 3, 2100, [[2100, 'Airtel Money']], true);
  addSale(d, 'kamwala', 4, 7, 2250, [[1000, 'Cash']]);
  addSale(d, 'warehouse', 2, 6, 7200, [[7200, 'Bank / other']]);
  addSale(d, 'shop03', 1, 8, 1150, [[1150, 'Cash']], true);
  addSale('2026-11-05', 'shop05', 0, 0, 4000, [[4000, 'Cash']], true);
  addSale('2026-11-05', 'shop05', 1, 1, 3500, [[2000, 'Airtel Money', '2026-11-06']]);
  addSale('2026-11-04', 'shop05', 0, 2, 5700, [[5700, 'Cash']], true);
  for (let i = 0; i < 45; i++) {
    const month = i < 9 ? '12' : i < 29 ? '11' : '10';
    const day = month === '12' ? 1 + i % 5 : 1 + (i * 7) % 27;
    const shop = shops[(i * 3 + 1) % shops.length];
    if (month === '11' && shop.id === 'shop05' && (day === 4 || day === 5)) continue;
    const product = (i * 5 + 1) % products.length;
    const price = products[product].price / 100;
    const receipts = i % 8 === 0 ? [] : [[i % 4 === 0 ? Math.round(price * 0.45) : price, ['Cash', 'Airtel Money', 'Bank / other'][i % 3]]];
    addSale('2026-' + month + '-' + String(day).padStart(2, '0'), shop.id, i % 5, product, price, receipts, Boolean(receipts.length && i % 4 !== 0 && i % 3 !== 0));
  }

  const laybys = ['R. Juniper', 'L. Acacia', 'K. Cedar', 'P. Laurel', 'V. Aspen', 'N. Willow', 'S. Alder', 'M. Rowan', 'D. Linden'].map((customer, i) => {
    const start = ['2026-09-06', '2026-08-06', '2026-10-12', '2026-11-08', '2026-11-11'][i % 5];
    const id = 'LB-' + (201 + i);
    const price = (6000 + i * 250) * 100;
    payments.push({ id: 'PAY-L' + i, laybyId: id, date: start, amount: i === 7 ? price : 200000,
      method: 'Airtel Money', reference: 'DEMO-L' + i, note: 'Initial instalment' });
    return { id, customer, contact: '09XX XXX ' + (100 + i), shopId: shops[i % 5].id, item: products[i].name,
      price, start, dueDate: monthShift(start, 2), adjustments: [], ...(i === 7 ? { settledDate: start } : {}) };
  });

  const problems = ['Screen flickers on startup', 'No power on inspection', 'Heating element stops early', 'Intermittent audio', 'Door seal loose', 'Cooling below expected range'];
  const returnCases = Array.from({ length: 15 }, (_, i) => ({
    id: 'RT-' + (301 + i), item: products[i % products.length].name, qty: i === 1 || i === 5 ? 3 : 1,
    source: i % 3 === 0 ? 'Warehouse' : i % 4 === 0 ? 'Shop' : 'Customer', shopId: shops[i % 5].id,
    date: i < 7 ? '2026-11-' + (11 + i) : '2026-12-0' + (1 + i % 5), invoice: i % 3 ? 'DEMO-INV-' + (60 + i) : '',
    contact: i % 3 && i % 4 ? '09XX XXX ' + (300 + i) : '', problem: problems[i % problems.length],
    supplierId: suppliers[i % 4].id, customerStatus: i % 3 === 0 || i % 4 === 0 ? 'Not applicable' :
      ['Pending', 'Repair', 'Ready for collection', 'Replaced'][i % 4], notes: ''
  }));
  const dispatches = [0, 1, 2, 3].map(i => {
    const item = returnCases[i];
    return { id: 'DSP-' + (401 + i), supplierId: item.supplierId, supplier: suppliers[i].name,
      date: '2026-11-' + (20 + i), note: '', lines: [{ id: 'LINE-' + i, caseId: item.id, item: item.item, problem: item.problem, qty: item.qty }] };
  });
  const receipts = [{ id: 'REC-1', lineId: 'LINE-1', date: '2026-11-26', qty: 1, outcome: 'One unit returned for inspection' },
    { id: 'REC-2', lineId: 'LINE-2', date: '2026-11-29', qty: 1, outcome: 'Repair reported by supplier' }];
  const compliance = [
    ['Trading permit', 'Illustrative council office', 'shop05', '2026-12-16'],
    ['Premises inspection certificate', 'Illustrative inspection office', 'warehouse', '2026-12-28'],
    ['Fire safety clearance', 'Illustrative safety office', 'shop03', '2026-11-30'],
    ['Company registration review', 'Illustrative registry', '', '2027-05-21'],
    ['Signage permit', 'Illustrative council office', 'kamwala', '2027-02-15']
  ].map(([title, body, shopId, expiry], i) => ({ id: 'CP-' + (501 + i), title, body, shopId, expiry,
    category: i === 1 || i === 2 ? 'Certificate' : 'Permit', issue: '2026-05-01', reminder: 30, attachment: '', notes: '', history: [] }));
  const openings = shops.flatMap((shop, i) => products.slice(0, 3).map((product, j) => ({
    id: 'OPEN-' + i + '-' + j, productId: product.id, shopId: shop.id, date: '2026-11-01', verified: !(i === 4 || i === 3 && j === 1),
    available: [8, 13, 6, 2][i] ?? 0, damaged: i < 2 ? j % 2 : 0, reserved: 0, reason: 'Illustrative opening stocktake'
  })));
  const movements = [{
    id: 'MOV-1', shopId: 'warehouse', productId: 'P0', date: '2026-11-27', type: 'Delivery', available: 3, damaged: 0, reason: 'Fictional opening-period delivery'
  }];
  return { version: 1, settings: { date: DEMO_DATE, reminder: 30, categories: ['Permit', 'Certificate', 'Licence'], tour: null },
    shops, attendants, suppliers, products, sales, payments, laybys, returnCases, dispatches, receipts, compliance, openings, movements,
    returnEvents: [], importHistory: [], activity: [
      { id: 'ACT-1', title: 'Split payment received', detail: '58-inch QLED TV · Shop 05', date: d, page: 'sales' },
      { id: 'ACT-2', title: 'Supplier receipt recorded', detail: 'Kafue Home Supply · Dispatch DSP-403', date: '2026-11-29', page: 'suppliers' }
    ] };
}
