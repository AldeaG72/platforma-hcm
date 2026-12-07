import { sql } from "drizzle-orm";
import { db, type Database } from "./client";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type DbContext = {
  /** Company the request works in; RLS hides every other company's rows. */
  companyId?: string | null;
  /** Signed-in user (lets a user list the companies they belong to). */
  userId?: string | null;
  /** Platform-administrator screens only. */
  platformAdmin?: boolean;
};

/**
 * Runs `fn` in a transaction whose Row Level Security context is set to `ctx`.
 * The settings are transaction-local (`set_config(..., true)`), so they can
 * never leak to another request that reuses the same pooled connection.
 */
export async function withContext<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.company_id', ${ctx.companyId ?? ""}, true),
                 set_config('app.user_id', ${ctx.userId ?? ""}, true),
                 set_config('app.platform_admin', ${ctx.platformAdmin ? "on" : "off"}, true)`,
    );
    return fn(tx);
  });
}
