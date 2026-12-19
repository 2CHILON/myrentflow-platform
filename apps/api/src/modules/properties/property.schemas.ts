import { z } from 'zod';

const dueDay = z.number().int().min(1).max(28, 'Choose a day from 1 to 28');
const noticeDays = z.number().int().min(0).max(180);
const amount = z.number().int('Use whole amounts').min(0).max(100_000_000);
const rate = z.number().min(0).max(100_000).multipleOf(0.01, 'Use at most 2 decimals');
const utilities = z
  .object({ waterRate: rate, electricityRate: rate, garbageFee: amount })
  .partial();
/** `null` removes a unit's own amount, so it follows the property default again. */
const overrideAmount = amount.nullable();

export const createPropertySchema = z.object({
  name: z.string().trim().min(1).max(120),
  location: z.object({
    address: z.string().trim().max(200).optional(),
    city: z.string().trim().min(1).max(80),
  }),
  building: z.object({
    floors: z.number().int().min(1).max(100),
    unitsPerFloor: z.number().int().min(1).max(50),
  }),
  numbering: z
    .object({
      template: z.string().trim().min(1).max(40).optional(),
      floorLabels: z.array(z.string().trim().min(1).max(10)).optional(),
    })
    .optional(),
  defaults: z.object({
    rentAmount: amount,
    depositAmount: amount,
    serviceCharge: amount.default(0),
  }),
  rentDueDay: dueDay.default(5),
  noticeDays: noticeDays.default(30),
  utilities: utilities.default({}),
});

export const updatePropertySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    location: z.object({
      address: z.string().trim().max(200).optional(),
      city: z.string().trim().min(1).max(80),
    }),
    defaults: z
      .object({ rentAmount: amount, depositAmount: amount, serviceCharge: amount })
      .partial(),
    rentDueDay: dueDay,
    noticeDays,
    utilities,
  })
  .partial();

export const createUnitSchema = z.object({
  doorNumber: z.string().trim().min(1).max(30),
  floor: z.number().int().min(0).max(99),
  position: z.number().int().min(1).max(999).default(1),
  rentAmount: overrideAmount.optional(),
  depositAmount: overrideAmount.optional(),
  serviceCharge: overrideAmount.optional(),
});

export const updateUnitSchema = z
  .object({
    doorNumber: z.string().trim().min(1).max(30),
    floor: z.number().int().min(0).max(99),
    rentAmount: overrideAmount,
    depositAmount: overrideAmount,
    serviceCharge: overrideAmount,
  })
  .partial();

export type CreatePropertyInput = z.infer<typeof createPropertySchema>;
export type UpdatePropertyInput = z.infer<typeof updatePropertySchema>;
export type CreateUnitInput = z.infer<typeof createUnitSchema>;
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;
