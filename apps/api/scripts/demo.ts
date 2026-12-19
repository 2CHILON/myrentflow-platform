/**
 * npm run demo:api
 *
 * Starts the API with a throw-away database full of example people and homes, so
 * anyone can try the app without MongoDB Atlas or a .env file. It never reads
 * .env and never touches a real database. Stopping it deletes everything.
 *
 * The demo passwords are public, so it only listens on this computer.
 */
import { randomBytes } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const PORT = 4000;
const PASSWORD = 'demo-password';

console.log('Starting the demo. The first time can take a minute...');
const database = await MongoMemoryReplSet.create({ replSet: { count: 1 } });

// Set before the API is loaded, because it reads its settings once at the start.
Object.assign(process.env, {
  NODE_ENV: 'development',
  LOG_LEVEL: 'warn',
  PORT: String(PORT),
  MONGODB_URI: database.getUri('myrentflow-demo'),
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
  MPESA_SANDBOX_CONSUMER_KEY: '', // payments by prompt stay off
});

const { default: mongoose } = await import('mongoose');
const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/lib/password.js');
const { setMailer } = await import('../src/lib/mailer.js');
const { signAccessToken } = await import('../src/modules/auth/tokens.js');
const { MembershipModel } = await import('../src/modules/memberships/membership.model.js');
const { UserModel } = await import('../src/modules/users/user.model.js');

await mongoose.connect(process.env.MONGODB_URI!);
await mongoose.connection.syncIndexes();
const server = createApp().listen(PORT, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

setMailer({ send: () => Promise.resolve() }); // quiet while the examples are made
const passwordHash = await hashPassword(PASSWORD);

async function person(name: string, phone: string) {
  const email = `${name.split(' ')[0]!.toLowerCase()}@demo.test`;
  // No login code for the examples; a new account you create does get one.
  const user = await UserModel.create({
    ...{ name, email, phone, passwordHash },
    emailVerified: true,
    mfaEnabled: false,
  });
  const token = await signAccessToken(user.id as string);

  /** Goes through the real API, so the examples follow the same rules as real data. */
  const call = async (method: string, path: string, body?: object) => {
    const response = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return text ? JSON.parse(text) : undefined;
  };
  return { id: user.id as string, email, call };
}
type Person = Awaited<ReturnType<typeof person>>;

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const mary = await person('Mary Wanjiru', '0712000001');
const liam = await person('Liam Otieno', '0712000002');
const carol = await person('Carol Njeri', '0712000003');
const tom = await person('Tom Mwangi', '0712000004');
const amina = await person('Amina Hassan', '0712000005');
const ian = await person('Ian Kiptoo', '0712000006');

const { organization } = await mary.call('POST', '/organizations', { name: 'Acme Homes' });
const { property: sunrise } = await mary.call('POST', '/properties', {
  name: 'Sunrise Apartments',
  location: { address: 'Ngong Road', city: 'Nairobi' },
  building: { floors: 4, unitsPerFloor: 3 },
  defaults: { rentAmount: 12_000, depositAmount: 12_000, serviceCharge: 500 },
  utilities: { waterRate: 150, electricityRate: 25.5, garbageFee: 300 },
});
const { property: palm } = await mary.call('POST', '/properties', {
  name: 'Palm Court',
  location: { address: 'Moi Avenue', city: 'Mombasa' },
  building: { floors: 2, unitsPerFloor: 4 },
  defaults: { rentAmount: 9_000, depositAmount: 9_000, serviceCharge: 0 },
});
await MembershipModel.create([
  { userId: liam.id, organizationId: organization.id, role: 'landlord', propertyIds: [sunrise.id] },
  {
    userId: carol.id,
    organizationId: organization.id,
    role: 'caretaker',
    propertyIds: [sunrise.id],
  },
]);

const { units: sunriseUnits } = await mary.call('GET', `/properties/${sunrise.id}/units`);
const { units: palmUnits } = await mary.call('GET', `/properties/${palm.id}/units`);
const invite = async (who: Person, unit: { id: string }, startDate: string) =>
  (
    await mary.call('POST', '/invitations/tenants', {
      email: who.email,
      unitId: unit.id,
      startDate,
    })
  ).invitation.id as string;
const moveIn = async (who: Person, unit: { id: string }, startDate: string) =>
  who.call('POST', `/me/invitations/${await invite(who, unit, startDate)}/accept`);

await moveIn(tom, sunriseUnits[0], '2025-03-01');
await moveIn(amina, sunriseUnits[4], day(-20));
await moveIn(carol, palmUnits[0], '2024-06-01'); // a caretaker who rents elsewhere
await invite(ian, sunriseUnits[7], day(7)); // not answered yet

const tenancies = (await mary.call('GET', '/tenancies')).tenancies as {
  id: string;
  tenant: { email: string };
}[];
await liam.call('POST', '/payments/records', {
  tenancyId: tenancies.find(({ tenant }) => tenant.email === tom.email)!.id,
  amount: 8_000,
  mpesaCode: 'TLJ7DEMO01',
});
await amina.call('POST', '/payments/reports', { amount: 12_000, mpesaCode: 'TLJ7DEMO02' });
const { repair } = await tom.call('POST', '/repairs', {
  title: 'Leaking kitchen tap',
  description: 'It drips all night, and the cupboard below is wet.',
});
// Carol has two memberships, so she would have to choose one; Liam answers instead.
await liam.call('POST', `/repairs/${repair.id}/comments`, { body: 'Carol will look at it today.' });
await amina.call('POST', '/move-outs', { moveOutDate: day(45), reason: 'New job in Kisumu' });

setMailer({
  send: ({ to, subject, text }) => {
    console.log(`\n--- Email to ${to} ---\n${subject}\n\n${text}\n---`);
    return Promise.resolve();
  },
});

console.log(`
The demo is ready. Open http://localhost:5173 (start it with: npm run dev:web)

  mary@demo.test    property manager, sees both properties
  liam@demo.test    landlord of Sunrise Apartments
  carol@demo.test   caretaker, and a tenant somewhere else: switch between the two
  tom@demo.test     tenant
  amina@demo.test   tenant who is moving out
  ian@demo.test     invited, has not answered yet

  Password for everyone: ${PASSWORD}

You can also create your own account: its codes appear here, instead of in an email.
Press Ctrl+C to stop. Everything is deleted then.
`);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  server.closeAllConnections();
  server.close();
  await mongoose.disconnect();
  await database.stop();
  process.exit(0);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
