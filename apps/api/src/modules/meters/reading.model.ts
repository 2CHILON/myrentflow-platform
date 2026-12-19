import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const METER_TYPES = ['water', 'electricity'] as const;
export type MeterType = (typeof METER_TYPES)[number];

/**
 * One reading of a unit's water or electricity meter. Readings are never edited
 * or deleted: a mistake is voided, with who did it and why, and read again.
 */
const readingSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    unitId: { type: Types.ObjectId, ref: 'Unit', required: true },
    type: { type: String, enum: METER_TYPES, required: true },
    /** The number on the meter. */
    value: { type: Number, required: true, min: 0 },
    readAt: { type: Date, required: true },
    /** Units used since the reading before; null when this is a starting point. */
    usage: { type: Number, min: 0, default: null },
    /** The bill this reading made, if any. */
    chargeId: { type: Types.ObjectId, ref: 'Charge' },
    recordedBy: { type: Types.ObjectId, ref: 'User', required: true },
    voidedAt: { type: Date },
    voidedBy: { type: Types.ObjectId, ref: 'User' },
    voidReason: { type: String, maxlength: 200 },
  },
  { timestamps: true },
);

readingSchema.index({ unitId: 1, type: 1, readAt: -1 });
readingSchema.index({ organizationId: 1, propertyId: 1 });

export type Reading = InferSchemaType<typeof readingSchema>;
export type ReadingDocument = HydratedDocument<Reading>;

export const ReadingModel = model('MeterReading', readingSchema);

export function toReadingView(reading: ReadingDocument) {
  return {
    id: reading.id as string,
    unitId: reading.unitId.toString(),
    type: reading.type,
    value: reading.value,
    readAt: reading.readAt,
    usage: reading.usage ?? null,
    billed: Boolean(reading.chargeId) && !reading.voidedAt,
    recordedBy: reading.recordedBy.toString(),
    recordedAt: reading.createdAt,
    voided: reading.voidedAt
      ? {
          at: reading.voidedAt,
          by: reading.voidedBy?.toString() ?? null,
          reason: reading.voidReason ?? null,
        }
      : null,
  };
}
