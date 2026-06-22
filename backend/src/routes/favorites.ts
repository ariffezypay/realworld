import { Hono } from "hono";
import { eq, and } from "drizzle-orm";
import { db } from "../db";
import { articles, favorites } from "../db/schema";
import { requireAuth } from "../middleware/auth";
import { notFound } from "../lib/errors";
import { buildArticle } from "./articles-helper";

const app = new Hono();

app.post("/:slug/favorite", requireAuth, async (c) => {
  const { userId } = c.get("jwtPayload");
  const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
  if (!article) return notFound(c, "article");

  await db.insert(favorites).values({ userId, articleId: article.id }).onConflictDoNothing();
  return c.json({ article: await buildArticle(article, userId) });
});

app.delete("/:slug/favorite", requireAuth, async (c) => {
  const { userId } = c.get("jwtPayload");
  const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
  if (!article) return notFound(c, "article");

  await db.delete(favorites).where(and(eq(favorites.userId, userId), eq(favorites.articleId, article.id)));
  return c.json({ article: await buildArticle(article, userId) });
});

export default app;
