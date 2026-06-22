import { Hono } from "hono";
import { eq, and } from "drizzle-orm";
import { db } from "../db";
import { users, follows } from "../db/schema";
import { requireAuth, optionalAuth } from "../middleware/auth";
import { notFound } from "../lib/errors";

const app = new Hono();

async function profileResponse(username: string, currentUserId: number | null) {
  const user = await db.query.users.findFirst({ where: eq(users.username, username) });
  if (!user) return null;

  let following = false;
  if (currentUserId) {
    const follow = await db.query.follows.findFirst({
      where: and(eq(follows.followerId, currentUserId), eq(follows.followingId, user.id)),
    });
    following = !!follow;
  }

  return { profile: { username: user.username, bio: user.bio, image: user.image, following } };
}

app.get("/:username", optionalAuth, async (c) => {
  const currentUserId = c.get("currentUserId");
  const result = await profileResponse(c.req.param("username"), currentUserId);
  if (!result) return notFound(c, "profile");
  return c.json(result);
});

app.post("/:username/follow", requireAuth, async (c) => {
  const { userId } = c.get("jwtPayload");
  const target = await db.query.users.findFirst({ where: eq(users.username, c.req.param("username")) });
  if (!target) return notFound(c, "profile");

  await db.insert(follows).values({ followerId: userId, followingId: target.id }).onConflictDoNothing();
  const result = await profileResponse(target.username, userId);
  return c.json(result!);
});

app.delete("/:username/follow", requireAuth, async (c) => {
  const { userId } = c.get("jwtPayload");
  const target = await db.query.users.findFirst({ where: eq(users.username, c.req.param("username")) });
  if (!target) return notFound(c, "profile");

  await db.delete(follows).where(and(eq(follows.followerId, userId), eq(follows.followingId, target.id)));
  const result = await profileResponse(target.username, userId);
  return c.json(result!);
});

export default app;
