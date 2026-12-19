import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';
import type { PropertyDocument } from './property.model.js';

const override = {
  type: Number,
  min: 0,
  default: null,
  validate: (value: number | null) => value === null || Number.isInteger(value),
};

/**
 * A rentable unit (house, flat, room). Amounts are `null` unless this unit
 * differs from its property's defaults, so changing a default updates every
 * unit that has not been given its own amount.
 */
const unitSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    doorNumber: { type: String, required: true, trim: true, maxlength: 30 },
    floor: { type: Number, required: true, min: 0 }, // 0 = ground floor
    position: { type: Number, required: true, min: 1 },
    rentAmount: override,
    depositAmount: override,
    serviceCharge: override,
    status: { type: String, enum: ['vacant', 'occupied', 'notice_given'], default: 'vacant' },
    /** Goes up with every meter reading, so that they are handled one at a time. */
    meterVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

unitSchema.index({ propertyId: 1, doorNumber: 1 }, { unique: true });
unitSchema.index({ organizationId: 1, propertyId: 1 });

export type Unit = InferSchemaType<typeof unitSchema>;
export type UnitDocument = HydratedDocument<Unit>;

export const UnitModel = model('Unit', unitSchema);

type AmountField = 'rentAmount' | 'depositAmount' | 'serviceCharge';

/** The amount that applies: the unit's own if set, otherwise the property default. */
function effective(unit: UnitDocument, property: PropertyDocument, field: AmountField) {
  const own = unit[field];
  return { amount: own ?? property.defaults[field], custom: own !== null && own !== undefined };
}

export function toUnitView(unit: UnitDocument, property: PropertyDocument) {
  return {
    id: unit.id as string,
    propertyId: unit.propertyId.toString(),
    doorNumber: unit.doorNumber,
    floor: unit.floor,
    position: unit.position,
    status: unit.status,
    rent: effective(unit, property, 'rentAmount'),
    deposit: effective(unit, property, 'depositAmount'),
    serviceCharge: effective(unit, property, 'serviceCharge'),
  };
}
