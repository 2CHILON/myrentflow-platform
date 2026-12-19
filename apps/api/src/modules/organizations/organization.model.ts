import { model, Schema, type InferSchemaType } from 'mongoose';

/**
 * A property management company or an independent landlord: the top-level
 * boundary of data isolation. Every business record carries `organizationId`.
 */
const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    country: { type: String, required: true, default: 'KE', uppercase: true, length: 2 },
    currency: { type: String, required: true, default: 'KES', uppercase: true, length: 3 },
    /** Receipts are numbered 1, 2, 3... within each organization. */
    lastReceiptNumber: { type: Number, default: 0 },
    /** Goes up when staff are removed, so that happens one at a time. */
    staffVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type Organization = InferSchemaType<typeof organizationSchema>;

export const OrganizationModel = model('Organization', organizationSchema);
