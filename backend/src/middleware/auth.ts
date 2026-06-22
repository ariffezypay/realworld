import { createMiddleware } from "hono/factory";
import { jwt, verify } from "hono/jwt";
import type { JWTPayload } from "hono/utils/jwt/types";
import { unauthorized } from "../lib/errors";

export const JWT_SECRET = process.env.JWT_SECRET ?? "conduit-secret-change-me";

export interface AuthPayload extends JWTPayload {
  userId: number;
  email: string;
  username: string;
}

declare module "hono" {
  interface ContextVariableMap {
    jwtPayload: AuthPayload;
    currentUserId: number | null;
  }
}

export const requireAuth = jwt({ secret: JWT_SECRET, alg: "HS256" });

export const optionalAuth = createMiddleware(async (c, next) => {
  c.set("currentUserId", null);
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Token ")) return next();
  const token = header.slice(6);
  try {
    const payload = (await verify(token, JWT_SECRET, "HS256")) as AuthPayload;
    c.set("currentUserId", payload.userId);
    c.set("jwtPayload", payload);
  } catch {
    // token present but invalid — treat as unauthenticated for optional routes
  }
  return next();
});

export function getPayload(c: Parameters<typeof createMiddleware>[0]): AuthPayload {
  const payload = c.get("jwtPayload") as AuthPayload | undefined;
  if (!payload) throw new Error("No JWT payload — apply requireAuth first");
  return payload;
}
