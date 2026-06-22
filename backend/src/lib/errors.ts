import type { Context } from "hono";

type ErrorMap = Record<string, string[]>;

export function unprocessable(c: Context, errors: ErrorMap) {
  return c.json({ errors }, 422);
}

export function unauthorized(c: Context) {
  return c.json({ errors: { token: ["is missing or invalid"] } }, 401);
}

export function forbidden(c: Context, resource = "resource") {
  return c.json({ errors: { [resource]: ["forbidden"] } }, 403);
}

export function notFound(c: Context, resource = "resource") {
  return c.json({ errors: { [resource]: ["not found"] } }, 404);
}

export function conflict(c: Context, errors: ErrorMap) {
  return c.json({ errors }, 409);
}
