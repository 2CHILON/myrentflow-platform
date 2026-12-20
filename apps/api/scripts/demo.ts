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
  // Not real keys: the pretend M-Pesa below never contacts Safaricom.
  MPESA_SANDBOX_CONSUMER_KEY: 'demo',
  MPESA_SANDBOX_CONSUMER_SECRET: 'demo',
  MPESA_SANDBOX_PASSKEY: 'demo',
  MPESA_CALLBACK_BASE_URL: 'https://demo.invalid',
  PAYMENT_KEYS_SECRET: randomBytes(32).toString('base64'),
});

const { default: mongoose } = await import('mongoose');
const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/lib/password.js');
const { setMailer } = await import('../src/lib/mailer.js');
const { signAccessToken } = await import('../src/modules/auth/tokens.js');
const { MembershipModel } = await import('../src/modules/memberships/membership.model.js');
const { startCalendarSchedule } = await import('../src/modules/calendar/calendar.schedule.js');
const { runMoveOuts } = await import('../src/modules/move-outs/move-out.service.js');
const { setMpesaGateway } = await import('../src/modules/payments/mpesa-account.js');
const { handleCallback } = await import('../src/modules/payments/payment.service.js');
const { UserModel } = await import('../src/modules/users/user.model.js');

await mongoose.connect(process.env.MONGODB_URI!);
await mongoose.connection.syncIndexes();
const server = createApp().listen(PORT, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

/** Pretends that the tenant enters the PIN after 6 seconds. No phone rings, no money moves. */
let prompts = 0;
const testSentAt = new Map<string, number>();
setMpesaGateway({
  queryPayment: (_account, id) =>
    Promise.resolve({
      state: Date.now() - (testSentAt.get(id) ?? Infinity) > 6000 ? 'paid' : 'pending',
    }),
  requestPayment: (_account, { amount, callbackUrl, reference }) => {
    prompts += 1;
    const CheckoutRequestID = `demo-${prompts}`;
    if (reference === 'TEST') {
      // The KES 1 test of a payment account is asked for, nothing calls back.
      testSentAt.set(CheckoutRequestID, Date.now());
      return Promise.resolve(CheckoutRequestID);
    }
    const [paymentId, token] = callbackUrl.split('/').slice(-2) as [string, string];
    const Item = [
      { Name: 'Amount', Value: amount },
      { Name: 'MpesaReceiptNumber', Value: `TLK7PIN${String(prompts).padStart(3, '0')}` },
    ];
    setTimeout(() => {
      handleCallback(paymentId, token, {
        Body: { stkCallback: { CheckoutRequestID, ResultCode: 0, CallbackMetadata: { Item } } },
      }).catch(console.error);
    }, 6000);
    return Promise.resolve(CheckoutRequestID);
  },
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
  const call = async (method: string, path: string, body?: object, membershipId?: string) => {
    const response = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(membershipId ? { 'X-Membership-Id': membershipId } : {}),
      },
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

const vera = await person('Vera Achieng', '0712000007');
const dan = await person('Dan Mutua', '0712000008');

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

// Sunrise: tenants pay this number and report the code. Palm Court: a request on the phone.
await mary.call('PUT', '/payment-accounts', {
  propertyId: sunrise.id,
  kind: 'paybill',
  number: '400400',
});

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
await moveIn(vera, sunriseUnits[2], '2025-06-01');
await moveIn(dan, sunriseUnits[3], '2025-09-01');
await invite(ian, sunriseUnits[7], day(7)); // not answered yet

const tenancies = (await mary.call('GET', '/tenancies')).tenancies as {
  id: string;
  tenant: { email: string };
}[];
const tenancyOf = (who: Person) => tenancies.find(({ tenant }) => tenant.email === who.email)!.id;
await liam.call('POST', '/payments/records', {
  tenancyId: tenancyOf(tom),
  amount: 8_000,
  mpesaCode: 'TLJ7DEMO01',
});
await amina.call('POST', '/payments/reports', { amount: 12_000, mpesaCode: 'TLJ7DEMO02' });
const { repair } = await tom.call('POST', '/repairs', {
  title: 'Leaking kitchen tap',
  description: 'It drips all night, and the cupboard below is wet.',
});
// Carol has two memberships, so she says which one she is using.
const carolsWork = (
  (await carol.call('GET', '/me')).memberships as { id: string; role: string }[]
).find(({ role }) => role === 'caretaker')!.id;
await carol.call('PUT', `/repairs/${repair.id}/estimate`, { estimatedCost: 2_500 }, carolsWork);
await carol.call(
  'POST',
  '/repairs',
  {
    propertyId: sunrise.id,
    title: 'Dark stairs',
    description: 'The lamp on the second floor is broken.',
  },
  carolsWork,
);
await liam.call('POST', `/repairs/${repair.id}/comments`, { body: 'Carol will look at it today.' });
await amina.call('POST', '/move-outs', { moveOutDate: day(45), reason: 'New job in Kisumu' });
await dan.call('POST', '/move-outs', { moveOutDate: day(10), reason: 'Family matter' }); // too early

// Tom's meters, read once a month; this month only the water has been read.
const now = new Date();
const readMeter = (type: string, value: number, monthsAgo: number) =>
  liam.call('POST', `/meters/${sunriseUnits[0].id}/readings`, {
    type,
    value,
    readAt: monthsAgo
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 5))
          .toISOString()
          .slice(0, 10)
      : day(0),
  });
for (const [index, value] of [72, 81.5, 89, 100, 112.5].entries()) {
  await readMeter('water', value, 4 - index);
}
for (const [index, value] of [2_215, 2_280, 2_328, 2_400].entries()) {
  await readMeter('electricity', value, 4 - index);
}

// Vera moved out: the deposit is being settled.
await liam.call('POST', '/payments/records', {
  tenancyId: tenancyOf(vera),
  amount: 12_800,
  mpesaCode: 'TLJ7DEMO03',
});
const { moveOut } = await liam.call('POST', '/move-outs/by-staff', {
  tenancyId: tenancyOf(vera),
  moveOutDate: day(0),
  reason: 'Moving to a bigger house',
});
await runMoveOuts(new Date(Date.now() + 2 * 86_400_000));
await liam.call('PUT', `/move-outs/${moveOut.id}/deductions`, {
  deductions: [{ reason: 'Broken wall switches', amount: 5_000 }],
});

// For the "Rent in" report: money in the other property, and a finished repair.
await mary.call('POST', '/payments/records', {
  tenancyId: tenancyOf(carol),
  amount: 9_000,
  mpesaCode: 'TLJ7DEMO04',
});
const { repair: gate } = await liam.call('POST', '/repairs', {
  propertyId: sunrise.id,
  title: 'Broken gate lock',
  description: 'The gate does not close.',
});
await liam.call('POST', `/repairs/${gate.id}/close`, { cost: 1_500, resolution: 'New lock' });

// Tom's private notes; the first one reminds him about a minute after the start.
await tom.call('POST', '/me/calendar', {
  title: 'Call the plumber',
  body: 'Ask when the kitchen tap will be repaired.',
  day: day(0),
  remindAt: new Date(Date.now() + 30_000).toISOString(),
});
await tom.call('POST', '/me/calendar', { title: 'Buy a new doormat', day: day(3) });
startCalendarSchedule();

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
  carol@demo.test   caretaker, and a tenant somewhere else: switch between the two.
                    As a tenant she pays by a (pretend) M-Pesa request
  tom@demo.test     tenant who pays a Paybill, then reports the M-Pesa code
  amina@demo.test   tenant who is moving out
  vera@demo.test    moved out, the deposit is being settled
  dan@demo.test     tenant who asked to leave early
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
