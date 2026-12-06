import { redis } from '@devvit/web/server';
import { TTL_USER } from './keys';

/** Gives every key a 30-day expiry: call it after each write so no key outlives the retention promise. */
export const touch = async (...keys: string[]): Promise<void> => {
  await Promise.all(keys.map((key) => redis.expire(key, TTL_USER)));
};
