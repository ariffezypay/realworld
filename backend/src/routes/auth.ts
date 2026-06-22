import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { sign } from "hono/jwt";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import { JWT_SECRET, requireAuth } from "../middleware/auth";
import { unprocessable, unauthorized, conflict } from "../lib/errors";

const app = new Hono();

function userResponse(user: {
  email: string;
  username: string;
  bio: string | null;
  image: string | null;
  token: string;
}) {
  return { user };
}

async function makeToken(userId: number, email: string, username: string) {
  return sign({ userId, email, username }, JWT_SECRET, "HS256");
}

app.post(
  "/users",
  zValidator("json", z.object({ user: z.object({ username: z.string().min(1), email: z.string().email(), password: z.string().min(1) }) })),
  async (c) => {
    const { user: body } = c.req.valid("json");

    const existing = await db.query.users.findFirst({
      where: (u, { or }) => or(eq(u.email, body.email), eq(u.username, body.username)),
    });
    if (existing) {
      const errors: Record<string, string[]> = {};
      if (existing.email === body.email) errors.email = ["has already been taken"];
      if (existing.username === body.username) errors.username = ["has already been taken"];
      return conflict(c, errors);
    }

    const passwordHash = await Bun.password.hash(body.password);
    const [user] = await db.insert(users).values({ username: body.username, email: body.email, passwordHash }).returning();
    const token = await makeToken(user.id, user.email, user.username);
    return c.json(userResponse({ ...user, token }), 201);
  }
);

app.post(
  "/users/login",
  zValidator("json", z.object({ user: z.object({ email: z.string().email(), password: z.string() }) })),
  async (c) => {
    const { user: body } = c.req.valid("json");
    const user = await db.query.users.findFirst({ where: eq(users.email, body.email) });
    if (!user || !(await Bun.password.verify(body.password, user.passwordHash))) {
      return c.json({ errors: { "email or password": ["is invalid"] } }, 401);
    }
    const token = await makeToken(user.id, user.email, user.username);
    return c.json(userResponse({ ...user, token }));
  }
);

app.get("/user", requireAuth, async (c) => {
  const { userId, email, username } = c.get("jwtPayload");
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) return unauthorized(c);
  const token = await makeToken(userId, email, username);
  return c.json(userResponse({ ...user, token }));
});

app.put(
  "/user",
  requireAuth,
  zValidator("json", z.object({ user: z.object({ email: z.string().email().optional(), username: z.string().min(1).optional(), password: z.string().min(1).optional(), bio: z.string().nullable().optional(), image: z.string().nullable().optional() }) })),
  async (c) => {
    const { userId } = c.get("jwtPayload");
    const { user: body } = c.req.valid("json");

    const updates: Partial<typeof users.$inferInsert> = {};
    if (body.email !== undefined) updates.email = body.email;
    if (body.username !== undefined) updates.username = body.username;
    if (body.password !== undefined) updates.passwordHash = await Bun.password.hash(body.password);
    if (body.bio !== undefined) updates.bio = body.bio;
    if (body.image !== undefined) updates.image = body.image;
    updates.updatedAt = new Date().toISOString();

    const [user] = await db.update(users).set(updates).where(eq(users.id, userId)).returning();
    const token = await makeToken(user.id, user.email, user.username);
    return c.json(userResponse({ ...user, token }));
  }
);

export default app;
