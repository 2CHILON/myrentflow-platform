import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import { model, Schema } from 'mongoose';

const rateLimitSchema = new Schema(
  {
    _id: { type: String, required: true },
    hits: { type: Number, required: true },
    resetAt: { type: Date, required: true },
  },
  { versionKey: false },
);
rateLimitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 }); // cleans up by itself

export const RateLimitModel = model('RateLimit', rateLimitSchema, 'rate_limits');

/**
 * Counts in the database, so that all running copies of the API count together.
 * In memory, someone guessing passwords would get the full number of tries from
 * every copy, and again whenever one restarts.
 */
export class DatabaseStore implements Store {
  private windowMs = 0;

  constructor(readonly prefix: string) {}

  init({ windowMs }: Options) {
    this.windowMs = windowMs;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const now = new Date();
    const stillCounting = { $gt: ['$resetAt', now] };
    // One step inside the database: two requests at once can never both be "the first".
    const counter = await RateLimitModel.findOneAndUpdate(
      { _id: this.prefix + key },
      [
        {
          $set: {
            hits: { $cond: [stillCounting, { $add: ['$hits', 1] }, 1] },
            resetAt: {
              $cond: [stillCounting, '$resetAt', new Date(now.getTime() + this.windowMs)],
            },
          },
        },
      ],
      { upsert: true, returnDocument: 'after', updatePipeline: true },
    ).lean();
    return { totalHits: counter!.hits, resetTime: counter!.resetAt };
  }

  async decrement(key: string) {
    await RateLimitModel.updateOne(
      { _id: this.prefix + key, hits: { $gt: 0 } },
      { $inc: { hits: -1 } },
    );
  }

  async resetKey(key: string) {
    await RateLimitModel.deleteOne({ _id: this.prefix + key });
  }
}
