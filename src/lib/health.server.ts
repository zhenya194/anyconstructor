// Liveness/readiness probe for orchestrators (Docker, reverse proxies).
// Kept out of the SSR pipeline: the landing page does session lookups and
// renders a whole document, which is both slow and misleading as a probe.

import { createLogger } from "./logger";

const log = createLogger({ component: "health" });
const STARTED_AT = Date.now();

export type HealthReport = {
  status: "ok" | "degraded";
  db: "ok" | "error";
  uptimeSeconds: number;
};

/**
 * Readiness needs the SQLite layer to answer a trivial query, not just the
 * process to be alive: a broken database means the app cannot serve requests.
 */
async function databaseIsHealthy(): Promise<boolean> {
  try {
    const db = await import("./db.server");
    db.pingDatabase();
    return true;
  } catch (error) {
    log.error("Health check failed to query the database", { err: error });
    return false;
  }
}

export async function healthReport(): Promise<HealthReport> {
  const dbOk = await databaseIsHealthy();
  return {
    status: dbOk ? "ok" : "degraded",
    db: dbOk ? "ok" : "error",
    uptimeSeconds: Math.max(0, Math.round((Date.now() - STARTED_AT) / 1000)),
  };
}

const HEALTH_PATHS = new Set(["/health", "/health/"]);

/**
 * Returns null when the request is not for /health, so callers can fall
 * through to the normal router.
 */
export async function handleHealthRequest(request: Request): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (!HEALTH_PATHS.has(pathname)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "no-store" },
    });
  }

  const report = await healthReport();
  const body = request.method === "HEAD" ? null : JSON.stringify(report);
  return new Response(body, {
    status: report.status === "ok" ? 200 : 503,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // Probes must never be answered from a cache.
      "cache-control": "no-store",
    },
  });
}
