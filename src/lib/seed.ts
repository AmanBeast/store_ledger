import { recordCustomerUpsert, recordProductUpsert } from './sync';

export async function seedIndianGeneralStoreDemoData(): Promise<void> {
  const products = [
    { name: 'Aashirvaad Shudh Chakki Atta 5kg', sku: 'ATTA-5K', barcode: '8901725121111', category: 'Staples', unit: 'pkt', price: 245, costPrice: 222, lowStockThreshold: 8, active: true, openingStock: 25 },
    { name: 'Tata Salt Iodised 1kg', sku: 'SALT-1K', barcode: '8904043901015', category: 'Staples', unit: 'pkt', price: 28, costPrice: 24, lowStockThreshold: 15, active: true, openingStock: 40 },
    { name: 'Fortune Sunlite Oil 1L', sku: 'OIL-1L', barcode: '8906007280015', category: 'Oil & Ghee', unit: 'pkt', price: 148, costPrice: 135, lowStockThreshold: 10, active: true, openingStock: 18 },
    { name: 'Amul Taaza Toned Milk 500ml', sku: 'MLK-500', barcode: '8901262010016', category: 'Dairy', unit: 'pkt', price: 28, costPrice: 26, lowStockThreshold: 12, active: true, openingStock: 30 },
    { name: 'Parle-G Gold Biscuits 100g', sku: 'BSC-PRL', barcode: '8901719101013', category: 'Snacks', unit: 'pkt', price: 10, costPrice: 8.5, lowStockThreshold: 20, active: true, openingStock: 65 },
    { name: 'Maggi 2-Minute Noodles 70g', sku: 'NDL-MGI', barcode: '8901058851298', category: 'Snacks', unit: 'pkt', price: 14, costPrice: 12, lowStockThreshold: 20, active: true, openingStock: 50 },
    { name: 'Toor Dal Premium 1kg', sku: 'DAL-TOR', barcode: '8900000000012', category: 'Staples', unit: 'kg', price: 165, costPrice: 148, lowStockThreshold: 10, active: true, openingStock: 22 },
    { name: 'India Gate Basmati Rice 1kg', sku: 'RCE-BAS', barcode: '8901537000112', category: 'Staples', unit: 'pkt', price: 118, costPrice: 104, lowStockThreshold: 10, active: true, openingStock: 16 },
    { name: 'Red Label Tea 250g', sku: 'TEA-RL', barcode: '8901030602016', category: 'Beverages', unit: 'pkt', price: 145, costPrice: 130, lowStockThreshold: 6, active: true, openingStock: 14 },
    { name: 'Colgate Strong Teeth 100g', sku: 'PC-COL', barcode: '8901314010018', category: 'Personal Care', unit: 'pcs', price: 62, costPrice: 52, lowStockThreshold: 10, active: true, openingStock: 20 },
    { name: 'Surf Excel Quick Wash 500g', sku: 'CLN-SRF', barcode: '8901030502019', category: 'Household', unit: 'pkt', price: 98, costPrice: 86, lowStockThreshold: 8, active: true, openingStock: 6 },
    { name: 'Sugar Loose', sku: 'SGR-1K', barcode: '8900000000025', category: 'Staples', unit: 'kg', price: 46, costPrice: 41, lowStockThreshold: 15, active: true, openingStock: 35 },
  ];

  for (const p of products) {
    await recordProductUpsert(p);
  }

  const customers = [
    { name: 'Ramesh Sharma', phone: '9820012345', address: 'Flat 201, Shanti Nagar', notes: 'Monthly kirana account' },
    { name: 'Sunita Patel', phone: '9876543210', address: '14 MG Road', notes: 'Prefers UPI payment' },
    { name: 'Vikas Verma', phone: '9911223344', address: 'Near Bus Stand', notes: 'Weekly credit settlement' },
  ];

  for (const c of customers) {
    await recordCustomerUpsert(c);
  }
}
