import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

/** One message about a repair. A collection of its own, so a thread can grow freely. */
const repairCommentSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: 'Organization', required: true },
    propertyId: { type: Types.ObjectId, ref: 'Property', required: true },
    tenancyId: { type: Types.ObjectId, ref: 'Tenancy', default: null },
    repairId: { type: Types.ObjectId, ref: 'RepairRequest', required: true },
    authorUserId: { type: Types.ObjectId, ref: 'User', required: true },
    authorName: { type: String, required: true },
    body: { type: String, required: true, maxlength: 2000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

repairCommentSchema.index({ repairId: 1, createdAt: 1 });

export type RepairComment = InferSchemaType<typeof repairCommentSchema>;

export const RepairCommentModel = model('RepairComment', repairCommentSchema);

export function toCommentView(comment: HydratedDocument<RepairComment>) {
  return {
    id: comment.id as string,
    author: comment.authorName,
    body: comment.body,
    createdAt: comment.createdAt,
  };
}
