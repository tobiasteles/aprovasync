import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { cache } from "react";
import { computeAccess, type Access } from "@/core/billing";
import { isBeta } from "@/lib/config";
import { getDb } from "../db/client";
import { planLicenses, subscriptions, type User } from "../db/schema";

async function loadUserAccess(
  userId: string,
  createdAtMs: number,
  planId?: string,
): Promise<Access> {
  const db = getDb();
  // As duas consultas são independentes: rodam juntas (antes eram uma depois da outra).
  const [subs, licenses] = await Promise.all([
    db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.createdAt)),
    planId
      ? db
          .select()
          .from(planLicenses)
          .where(
            and(
              eq(planLicenses.userId, userId),
              eq(planLicenses.planId, planId),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
  ]);
  const subscription =
    subs.find((s) => s.status === "active" || s.status === "trialing") ??
    subs[0] ??
    null;
  const passExpiresAt = licenses[0]?.expiresAt ?? null;

  return computeAccess({
    now: new Date(),
    betaFree: isBeta(),
    userCreatedAt: new Date(createdAtMs),
    subscription: subscription && {
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd,
    },
    passExpiresAt,
  });
}

// cache() do React: na mesma requisição (layout + página) a consulta roda uma vez só.
const cachedAccess = cache(loadUserAccess);

/** Acesso do usuário. Com `planId`, considera também o Passe do Edital daquele plano. */
export function getUserAccess(
  user: Pick<User, "id" | "createdAt">,
  planId?: string,
): Promise<Access> {
  return cachedAccess(user.id, user.createdAt.getTime(), planId);
}
