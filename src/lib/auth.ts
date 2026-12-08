import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { account, auditLog, session, twoFactor as twoFactorTable, user, verification } from "@/db/schema";
import { actionEmail, sendEmail } from "./email";
import { clearFailedLogins, LOCK_MINUTES, lockedUntil, recordFailedLogin } from "./login-throttle";
import { checkPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./password-policy";

export const APP_NAME = "Platforma HCM";
export const baseUrl = () =>
  process.env.BETTER_AUTH_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

async function logAuthEvent(action: string, email: string, userId?: string | null, summary?: string) {
  await db.insert(auditLog).values({
    companyId: null,
    actorUserId: userId ?? null,
    action,
    entityType: "auth",
    entityId: email.trim().toLowerCase(),
    summary: summary ?? null,
  });
}

export const auth = betterAuth({
  appName: APP_NAME,
  baseURL: baseUrl(),
  secret: process.env.BETTER_AUTH_SECRET,
  telemetry: { enabled: false },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification, twoFactor: twoFactorTable },
  }),
  advanced: {
    cookiePrefix: "hcm",
    // Ids are generated in the application (the id columns are text without a default).
    database: { generateId: () => crypto.randomUUID() },
  },
  user: {
    additionalFields: {
      status: { type: "string", input: false, required: false, defaultValue: "invited" },
      isPlatformAdmin: { type: "boolean", input: false, required: false, defaultValue: false },
      phone: { type: "string", input: false, required: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 12, // 12 hours
    updateAge: 60 * 60,
  },
  emailAndPassword: {
    enabled: true,
    // Accounts are created only by invitation (SPEC §6.19); public sign-up is off.
    disableSignUp: true,
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
    resetPasswordTokenExpiresIn: 60 * 60, // 1 hour
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user: u, token }) => {
      const url = `${baseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
      const { html, text } = actionEmail({
        greeting: `Bună ziua, ${u.name},`,
        lines: [
          `Am primit o cerere de resetare a parolei pentru contul dumneavoastră din ${APP_NAME}.`,
          "Linkul de mai jos este valabil 60 de minute.",
        ],
        actionLabel: "Setează o parolă nouă",
        url,
        footer: "Dacă nu ați cerut resetarea parolei, ignorați acest mesaj; parola rămâne neschimbată.",
      });
      await sendEmail({ to: u.email, subject: `Resetarea parolei – ${APP_NAME}`, html, text });
    },
  },
  databaseHooks: {
    session: {
      create: {
        // Only active accounts may sign in (blocked / deactivated / invited are refused).
        before: async (newSession) => {
          const [u] = await db.select({ status: user.status }).from(user).where(eq(user.id, newSession.userId));
          if (!u || u.status !== "active") return false;
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        const email = String(ctx.body?.email ?? "");
        const until = await lockedUntil(email);
        if (until) {
          throw new APIError("TOO_MANY_REQUESTS", {
            message: `Contul este blocat temporar după prea multe încercări greșite. Încercați din nou după ${LOCK_MINUTES} minute.`,
            code: "ACCOUNT_LOCKED",
          });
        }
      }
      if (ctx.path === "/reset-password" || ctx.path === "/change-password") {
        const problems = checkPassword(String(ctx.body?.newPassword ?? ""));
        if (problems.length) throw new APIError("BAD_REQUEST", { message: problems.join(" "), code: "WEAK_PASSWORD" });
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email") return;
      const email = String(ctx.body?.email ?? "");
      const returned = ctx.context.returned;
      if (isAPIError(returned)) {
        if (returned.statusCode === 401) {
          const locked = await recordFailedLogin(email);
          await logAuthEvent(locked ? "auth.locked" : "auth.sign_in_failed", email);
        }
        return;
      }
      await clearFailedLogins(email);
      const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, email.trim().toLowerCase()));
      await logAuthEvent("auth.sign_in", email, u?.id);
    }),
  },
  plugins: [
    twoFactor({
      issuer: APP_NAME,
      // The setup screen verifies the first code before 2FA is switched on.
      skipVerificationOnEnable: false,
    }),
    nextCookies(), // must be last
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
