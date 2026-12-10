/*
 * Demo data for local development. Run: pnpm seed
 * Prices are sample values for testing, not researched market rates.
 */
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { createPool } from './db';
import * as schema from './schema';

const { categories, services, users, partners, partnerSkills, addresses, tenants } = schema;

const rs = (rupees: number) => rupees * 100;

const CATALOG = [
  {
    slug: 'plumbing', name: 'Plumbing', nameTa: 'பிளம்பிங்', icon: 'plumbing', commissionBps: 1800,
    services: [
      { name: 'Tap or leak repair', nameTa: 'குழாய் கசிவு சரிசெய்தல்', price: 199, mins: 45, checklist: ['Check water supply valve', 'Replace washer or cartridge', 'Test for leaks for 2 minutes'] },
      { name: 'Water motor repair', nameTa: 'மோட்டார் பழுது நீக்கம்', price: 449, mins: 60, checklist: ['Check power and capacitor', 'Inspect impeller', 'Run test'] },
      { name: 'Water tank cleaning', nameTa: 'தண்ணீர் தொட்டி சுத்தம்', price: 899, mins: 120, checklist: ['Drain tank', 'Scrub and disinfect', 'Refill and check'] },
    ],
  },
  {
    slug: 'electrical', name: 'Electrical', nameTa: 'மின் வேலை', icon: 'bolt', commissionBps: 1800,
    services: [
      { name: 'Switch or socket repair', nameTa: 'சுவிட்ச் / சாக்கெட் பழுது', price: 149, mins: 30, checklist: ['Switch off MCB', 'Replace switch or socket', 'Test with load'] },
      { name: 'Fan installation', nameTa: 'மின்விசிறி பொருத்துதல்', price: 249, mins: 45, checklist: ['Check hook strength', 'Wire and balance', 'Test all speeds'] },
      { name: 'MCB or fuse fix', nameTa: 'MCB / ஃப்யூஸ் பழுது', price: 299, mins: 45, checklist: ['Find the fault', 'Replace MCB if needed', 'Test circuit'] },
    ],
  },
  {
    slug: 'carpentry', name: 'Carpentry', nameTa: 'தச்சு வேலை', icon: 'carpenter', commissionBps: 1800,
    services: [
      { name: 'Door lock repair', nameTa: 'கதவு பூட்டு பழுது', price: 249, mins: 45, checklist: ['Inspect lock body', 'Repair or replace', 'Test with all keys'] },
      { name: 'Furniture assembly', nameTa: 'மரச்சாமான் பொருத்துதல்', price: 499, mins: 90, checklist: ['Check all parts', 'Assemble', 'Level and tighten'] },
    ],
  },
  {
    slug: 'ac-service', name: 'AC service', nameTa: 'ஏசி சர்வீஸ்', icon: 'ac_unit', commissionBps: 2000,
    services: [
      { name: 'AC wet service', nameTa: 'ஏசி வெட் சர்வீஸ்', price: 599, mins: 60, checklist: ['Cover furniture', 'Jet wash filters and coil', 'Check cooling'] },
      { name: 'AC gas top-up', nameTa: 'ஏசி கேஸ் நிரப்புதல்', price: 2499, mins: 90, checklist: ['Leak test', 'Top up gas', 'Check pressure and cooling'] },
    ],
  },
  {
    slug: 'appliance', name: 'Appliance repair', nameTa: 'சாதன பழுது நீக்கம்', icon: 'kitchen', commissionBps: 2000,
    services: [
      { name: 'Washing machine repair', nameTa: 'வாஷிங் மெஷின் பழுது', price: 399, mins: 60, checklist: ['Diagnose', 'Share quote for parts', 'Repair and test cycle'] },
      { name: 'Refrigerator repair', nameTa: 'ஃப்ரிட்ஜ் பழுது', price: 399, mins: 60, checklist: ['Diagnose', 'Share quote for parts', 'Repair and check cooling'] },
    ],
  },
  {
    slug: 'handyman', name: 'Handyman', nameTa: 'சிறு வேலைகள்', icon: 'handyman', commissionBps: 1500,
    services: [
      { name: 'TV wall mounting', nameTa: 'டிவி சுவரில் பொருத்துதல்', price: 399, mins: 45, checklist: ['Mark and drill', 'Fix bracket', 'Mount and level TV'] },
      { name: 'Drilling and hanging', nameTa: 'துளையிடுதல் மற்றும் மாட்டுதல்', price: 149, mins: 30, checklist: ['Mark points', 'Drill and plug', 'Hang and check'] },
    ],
  },
];

// Velachery, Chennai, and three partners within a few km
const HOME = { lat: 12.9815, lng: 80.218 };
const DEMO_PARTNERS = [
  { phone: '+919000000011', name: 'Murugan K', skills: ['plumbing', 'handyman'], lat: 12.975, lng: 80.221 },
  { phone: '+919000000012', name: 'Selvi R', skills: ['electrical', 'appliance'], lat: 12.99, lng: 80.215 },
  { phone: '+919000000013', name: 'Arun P', skills: ['carpentry', 'ac-service', 'plumbing'], lat: 12.97, lng: 80.205 },
];

export async function seedDemo() {
  const pool = createPool();
  const db = drizzle(pool, { schema });
  try {
    const existing = await db.query.categories.findFirst();
    if (existing) {
      console.log('Seed skipped: catalogue already present');
      return;
    }
    await db.transaction(async (tx) => {
      const [platform] = await tx.insert(tenants).values({ name: 'Namma Aalu', kind: 'PLATFORM' }).returning();

      const catIds = new Map<string, string>();
      for (const [i, c] of CATALOG.entries()) {
        const [cat] = await tx
          .insert(categories)
          .values({ slug: c.slug, name: c.name, nameTa: c.nameTa, icon: c.icon, commissionBps: c.commissionBps, sortOrder: i })
          .returning();
        catIds.set(c.slug, cat.id);
        for (const s of c.services) {
          await tx.insert(services).values({
            categoryId: cat.id,
            name: s.name,
            nameTa: s.nameTa,
            description: `${s.name} by a verified Namma Aalu professional. 30-day service warranty.`,
            basePrice: rs(s.price),
            visitFee: rs(49),
            durationMins: s.mins,
            checklist: s.checklist,
          });
        }
      }

      await tx.insert(users).values({ phone: '+919000000001', role: 'ADMIN', name: 'Ops Admin', tenantId: platform.id });
      const [customer] = await tx.insert(users).values({ phone: '+919000000002', role: 'CUSTOMER', name: 'Demo Customer' }).returning();
      await tx.insert(addresses).values({
        userId: customer.id,
        label: 'Home',
        line1: '12, 3rd Cross Street',
        area: 'Velachery',
        city: 'Chennai',
        pincode: '600042',
        ...HOME,
      });

      for (const p of DEMO_PARTNERS) {
        const [u] = await tx.insert(users).values({ phone: p.phone, role: 'PARTNER', name: p.name }).returning();
        const [partner] = await tx
          .insert(partners)
          .values({
            userId: u.id,
            status: 'APPROVED',
            displayName: p.name,
            city: 'Chennai',
            upiId: `${p.name.split(' ')[0].toLowerCase()}@okaxis`,
            kycVerified: true,
            online: true,
            lat: p.lat,
            lng: p.lng,
            locationAt: new Date(),
          })
          .returning();
        await tx.insert(partnerSkills).values(p.skills.map((s) => ({ partnerId: partner.id, categoryId: catIds.get(s)! })));
      }
    });
    console.log('Seeded: 6 categories, admin +919000000001, customer +919000000002, partners +919000000011..13');
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  seedDemo().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
