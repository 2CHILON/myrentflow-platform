import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * Money is stored as whole numbers in the organization's currency (KES 12000 is
 * 12000). Whole numbers avoid floating-point rounding errors such as
 * 0.1 + 0.2 = 0.30000000000000004.
 */
const money = { type: Number, required: true, min: 0, validate: Number.isInteger };

/** Default amounts for every unit; a unit can override each of them. */
const rentDefaultsSchema = new Schema(
  {
    rentAmount: money,
    depositAmount: money,
    serviceCharge: { ...money, default: 0 },
  },
  { _id: false },
);

const rate = {
  type: Number,
  min: 0,
  default: 0,
  validate: (value: number) => Number.isInteger(Math.round(value * 1e6) / 1e4), // 2 decimals
};

/** Utility prices; 0 means "not billed through MyRentFlow". */
const utilitiesSchema = new Schema(
  {
    waterRate: rate, // per unit on the meter
    electricityRate: rate,
    garbageFee: { ...money, default: 0 }, // per month
  },
  { _id: false },
);

/** A photo. `key` says where it is in the photo bucket; see lib/photo-store.ts. */
export const imageSchema = new Schema(
  {
    key: { type: String, required: true }, // S3 object key
    caption: { type: String, maxlength: 200 },
    uploadedBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const propertySchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    location: {
      address: { type: String, trim: true, maxlength: 200 },
      city: { type: String, required: true, trim: true, maxlength: 80 },
    },
    /** Shape of the building; drives the generated 3D model. */
    building: {
      floors: { type: Number, required: true, min: 1, max: 100 },
      unitsPerFloor: { type: Number, required: true, min: 1, max: 50 },
    },
    defaults: { type: rentDefaultsSchema, required: true },
    utilities: { type: utilitiesSchema, default: () => ({}), required: true },
    /** Day of the month rent is due; at most 28, so that every month has it. */
    rentDueDay: { type: Number, min: 1, max: 28, validate: Number.isInteger, default: 5 },
    /** Days of notice a tenant gives before moving out. */
    noticeDays: { type: Number, min: 0, max: 180, validate: Number.isInteger, default: 30 },
    images: { type: [imageSchema], default: [] },
    model3dKey: { type: String }, // optional uploaded .glb (phase 2)
  },
  { timestamps: true },
);

propertySchema.index({ organizationId: 1, name: 1 });

export type Property = InferSchemaType<typeof propertySchema>;
export type PropertyDocument = HydratedDocument<Property>;

export const PropertyModel = model('Property', propertySchema);
