import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { db } from "../db";
import { articles, comments, users, follows } from "../db/schema";
import { requireAuth, optionalAuth } from "../middleware/auth";
import { notFound, forbidden } from "../lib/errors";

const app = new Hono();

async function buildComment(comment: typeof comments.$inferSelect, currentUserId: number | null) {
  const author = await db.query.users.findFirst({ where: eq(users.id, comment.authorId) });
  let following = false;
  if (currentUserId && author) {
    const follow = await db.query.follows.findFirst({
      where: and(eq(follows.followerId, currentUserId), eq(follows.followingId, author.id)),
    });
    following = !!follow;
  }
  return {
    id: comment.id,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    body: comment.body,
    author: { username: author!.username, bio: author!.bio, image: author!.image, following },
  };
}

app.get("/:slug/comments", optionalAuth, async (c) => {
  const currentUserId = c.get("currentUserId");
  const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
  if (!article) return notFound(c, "article");

  const rows = await db.query.comments.findMany({ where: eq(comments.articleId, article.id) });
  const built = await Promise.all(rows.map((r) => buildComment(r, currentUserId)));
  return c.json({ comments: built });
});

app.post(
  "/:slug/comments",
  requireAuth,
  zValidator("json", z.object({ comment: z.object({ body: z.string().min(1) }) })),
  async (c) => {
    const { userId } = c.get("jwtPayload");
    const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
    if (!article) return notFound(c, "article");

    const { comment: body } = c.req.valid("json");
    const [comment] = await db.insert(comments).values({ body: body.body, authorId: userId, articleId: article.id }).returning();
    return c.json({ comment: await buildComment(comment, userId) }, 201);
  }
);

app.delete("/:slug/comments/:id", requireAuth, async (c) => {
  const { userId } = c.get("jwtPayload");
  const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
  if (!article) return notFound(c, "article");

  const comment = await db.query.comments.findFirst({ where: and(eq(comments.id, Number(c.req.param("id"))), eq(comments.articleId, article.id)) });
  if (!comment) return notFound(c, "comment");
  if (comment.authorId !== userId) return forbidden(c, "comment");

  await db.delete(comments).where(eq(comments.id, comment.id));
  return c.body(null, 204);
});

export default app;
