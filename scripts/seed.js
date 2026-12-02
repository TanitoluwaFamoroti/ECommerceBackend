// server/scripts/seed.js
//
// Usage (from the server/ folder):
//   npm run seed          add the admin, test customer and sample products (safe to re-run)
//   npm run seed:reset    delete all products and the seeded users first, then re-create them
//
// Optional env vars: SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD

import { env } from '../src/config/env.js'; // keep first: loads .env
import { connectDB, disconnectDB } from '../src/config/db.js';
import User, { ROLES } from '../src/models/User.js';
import Product from '../src/models/Product.js';

const RESET = process.argv.includes('--reset');

const ADMIN = {
  name: 'Store Admin',
  email: (process.env.SEED_ADMIN_EMAIL || 'admin@example.com').toLowerCase(),
  password: process.env.SEED_ADMIN_PASSWORD || 'Admin12345!',
  role: ROLES.ADMIN,
};

const CUSTOMER = {
  name: 'Test Customer',
  email: 'customer@example.com',
  password: 'Customer12345!',
  role: ROLES.CUSTOMER,
};

// Prices are integer cents: 2999 = $29.99
const PRODUCTS = [
  { name: 'Classic Cotton T-Shirt', category: 'clothing', price: 1999, stock: 120,
    description: 'Soft, breathable everyday tee in 100% cotton.' },
  { name: 'Slim Fit Denim Jeans', category: 'clothing', price: 5999, stock: 60,
    description: 'Stretch denim with a modern slim cut.' },
  { name: 'Lightweight Rain Jacket', category: 'clothing', price: 8999, stock: 35,
    description: 'Water-resistant shell that packs into its own pocket.' },
  { name: 'Running Sneakers', category: 'footwear', price: 7499, stock: 45,
    description: 'Cushioned, breathable trainers for daily runs.' },
  { name: 'Leather Ankle Boots', category: 'footwear', price: 12999, stock: 20,
    description: 'Full-grain leather boots with a durable rubber sole.' },
  { name: 'Wireless Bluetooth Headphones', category: 'electronics', price: 9999, stock: 50,
    description: 'Over-ear headphones with 30-hour battery life.' },
  { name: 'Portable Power Bank 20,000mAh', category: 'electronics', price: 3499, stock: 80,
    description: 'Fast-charging power bank with dual USB ports.' },
  { name: 'Smart Fitness Watch', category: 'electronics', price: 14999, stock: 25,
    description: 'Heart rate, sleep and workout tracking with a 7-day battery.' },
  { name: 'Stainless Steel Water Bottle', category: 'home', price: 2499, stock: 150,
    description: 'Double-walled insulated bottle that keeps drinks cold for 24 hours.' },
  { name: 'Ceramic Coffee Mug Set', category: 'home', price: 2999, stock: 70,
    description: 'Set of four hand-glazed 350ml mugs.' },
  { name: 'Canvas Backpack', category: 'accessories', price: 4999, stock: 55,
    description: 'Roomy 25L backpack with a padded laptop sleeve.' },
  { name: 'Limited Edition Poster', category: 'accessories', price: 1500, stock: 0,
    description: 'Numbered print. Currently sold out, handy for testing out-of-stock states.' },
];

const slugify = (text) =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const toProductDoc = (p) => {
  const slug = slugify(p.name);
  return {
    ...p,
    slug,
    // Placeholder images so the UI has something to show. Replace with real URLs later.
    images: [{ url: `https://picsum.photos/seed/${slug}/600/600`, alt: p.name }],
  };
};

// Create the user if missing. Existing users are left alone (password included),
// except that the admin account is guaranteed to have the admin role.
const ensureUser = async (data) => {
  let user = await User.findOne({ email: data.email });

  if (!user) {
    user = await User.create(data); // the save hook hashes the password
    console.log(`  created ${data.role}: ${data.email}`);
    return user;
  }

  if (user.role !== data.role || user.isActive === false) {
    user.role = data.role;
    user.isActive = true;
    await user.save();
    console.log(`  updated ${data.role}: ${data.email}`);
  } else {
    console.log(`  exists  ${data.role}: ${data.email}`);
  }
  return user;
};

const seedProducts = async () => {
  const operations = PRODUCTS.map(toProductDoc).map((doc) => ({
    updateOne: {
      filter: { slug: doc.slug },
      update: { $set: doc },
      upsert: true,
    },
  }));

  const result = await Product.bulkWrite(operations);
  console.log(
    `  products: ${result.upsertedCount} created, ${result.modifiedCount} updated`
  );
};

const run = async () => {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to run the seed script with NODE_ENV=production.');
  }

  await connectDB();

  if (RESET) {
    console.log('Resetting data...');
    await Product.deleteMany({});
    await User.deleteMany({ email: { $in: [ADMIN.email, CUSTOMER.email] } });
  }

  console.log('Seeding...');
  await ensureUser(ADMIN);
  await ensureUser(CUSTOMER);
  await seedProducts();

  console.log('\nDone. You can log in with:');
  console.log(`  admin:    ${ADMIN.email} / ${ADMIN.password}`);
  console.log(`  customer: ${CUSTOMER.email} / ${CUSTOMER.password}`);
};

run()
  .then(async () => {
    await disconnectDB();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('Seed failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });