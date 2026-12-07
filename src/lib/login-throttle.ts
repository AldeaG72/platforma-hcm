import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { loginThrottle } from "@/db/schema";

/** After this many consecutive failed sign-ins the account is locked temporarily. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

/** Returns the lock end if sign-in for this email is currently locked. */
export async function lockedUntil(email: string, now = new Date()): Promise<Date | null> {
  const [row] = await db.select().from(loginThrottle).where(eq(loginThrottle.email, normaliseEmail(email)));
  return row?.lockedUntil && row.lockedUntil > now ? row.lockedUntil : null;
}

/** Records a failed attempt; returns the lock end when this attempt triggers a lock. */
export async function recordFailedLogin(email: string, now = new Date()): Promise<Date | null> {
  const key = normaliseEmail(email);
  const lockEnd = new Date(now.getTime() + LOCK_MINUTES * 60_000);
  const [row] = await db
    .insert(loginThrottle)
    .values({ email: key, failedCount: 1, lastFailedAt: now })
    .onConflictDoUpdate({
      target: loginThrottle.email,
      set: {
        // A lock that already expired starts a fresh count.
        failedCount: sql`case when ${loginThrottle.lockedUntil} is not null and ${loginThrottle.lockedUntil} <= ${now} then 1 else ${loginThrottle.failedCount} + 1 end`,
        lockedUntil: sql`case when ${loginThrottle.lockedUntil} is not null and ${loginThrottle.lockedUntil} <= ${now} then null else ${loginThrottle.lockedUntil} end`,
        lastFailedAt: now,
      },
    })
    .returning();
  if (row.failedCount >= MAX_FAILED_LOGINS) {
    await db
      .update(loginThrottle)
      .set({ lockedUntil: lockEnd, failedCount: 0 })
      .where(eq(loginThrottle.email, key));
    return lockEnd;
  }
  return null;
}

export async function clearFailedLogins(email: string): Promise<void> {
  await db.delete(loginThrottle).where(eq(loginThrottle.email, normaliseEmail(email)));
}
