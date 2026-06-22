import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { eq, and, inArray, desc } from "drizzle-orm";
import { db } from "../db";
import { users, articles, tags, articleTags, favorites, follows } from "../db/schema";
import { requireAuth, optionalAuth } from "../middleware/auth";
import { notFound, forbidden, conflict } from "../lib/errors";
import { uniqueSlug, toSlug } from "../lib/slug";
import { buildArticle } from "./articles-helper";

const app = new Hono();

const newArticleSchema = z.object({
  article: z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    body: z.string().min(1),
    tagList: z.array(z.string()).optional(),
  }),
});

async function upsertTags(tagNames: string[]): Promise<number[]> {
  const ids: number[] = [];
  for (const name of tagNames) {
    await db.insert(tags).values({ name }).onConflictDoNothing();
    const tag = await db.query.tags.findFirst({ where: eq(tags.name, name) });
    if (tag) ids.push(tag.id);
  }
  return ids;
}

app.get("/feed", requireAuth, async (c) => {
  const { userId } = c.get("jwtPayload");
  const limit = Number(c.req.query("limit") ?? 20);
  const offset = Number(c.req.query("offset") ?? 0);

  const followedUsers = await db.select({ followingId: follows.followingId }).from(follows).where(eq(follows.followerId, userId));
  const followedIds = followedUsers.map((f) => f.followingId);

  if (!followedIds.length) return c.json({ articles: [], articlesCount: 0 });

  const rows = await db.query.articles.findMany({
    where: inArray(articles.authorId, followedIds),
    orderBy: [desc(articles.createdAt)],
    limit,
    offset,
  });

  const built = await Promise.all(rows.map((a) => buildArticle(a, userId)));
  return c.json({ articles: built, articlesCount: built.length });
});

app.get("/", optionalAuth, async (c) => {
  const currentUserId = c.get("currentUserId");
  const limit = Number(c.req.query("limit") ?? 20);
  const offset = Number(c.req.query("offset") ?? 0);
  const tag = c.req.query("tag");
  const author = c.req.query("author");
  const favorited = c.req.query("favorited");

  let articleIds: number[] | null = null;

  if (tag) {
    const tagRow = await db.query.tags.findFirst({ where: eq(tags.name, tag) });
    if (!tagRow) return c.json({ articles: [], articlesCount: 0 });
    const rows = await db.select({ articleId: articleTags.articleId }).from(articleTags).where(eq(articleTags.tagId, tagRow.id));
    articleIds = rows.map((r) => r.articleId);
  }

  if (author) {
    const authorUser = await db.query.users.findFirst({ where: eq(users.username, author) });
    if (!authorUser) return c.json({ articles: [], articlesCount: 0 });
    const authorArticleIds = (await db.select({ id: articles.id }).from(articles).where(eq(articles.authorId, authorUser.id))).map((r) => r.id);
    articleIds = articleIds ? articleIds.filter((id) => authorArticleIds.includes(id)) : authorArticleIds;
  }

  if (favorited) {
    const favUser = await db.query.users.findFirst({ where: eq(users.username, favorited) });
    if (!favUser) return c.json({ articles: [], articlesCount: 0 });
    const favArticleIds = (await db.select({ articleId: favorites.articleId }).from(favorites).where(eq(favorites.userId, favUser.id))).map((r) => r.articleId);
    articleIds = articleIds ? articleIds.filter((id) => favArticleIds.includes(id)) : favArticleIds;
  }

  const rows = await db.query.articles.findMany({
    where: articleIds ? inArray(articles.id, articleIds) : undefined,
    orderBy: [desc(articles.createdAt)],
    limit,
    offset,
  });

  const built = await Promise.all(rows.map((a) => buildArticle(a, currentUserId)));
  return c.json({ articles: built, articlesCount: built.length });
});

app.post("/", requireAuth, zValidator("json", newArticleSchema), async (c) => {
  const { userId } = c.get("jwtPayload");
  const { article: body } = c.req.valid("json");

  const slug = uniqueSlug(body.title);
  const [article] = await db.insert(articles).values({ slug, title: body.title, description: body.description, body: body.body, authorId: userId }).returning();

  if (body.tagList?.length) {
    const tagIds = await upsertTags(body.tagList);
    await db.insert(articleTags).values(tagIds.map((tagId) => ({ articleId: article.id, tagId }))).onConflictDoNothing();
  }

  return c.json({ article: await buildArticle(article, userId) }, 201);
});

app.get("/:slug", optionalAuth, async (c) => {
  const currentUserId = c.get("currentUserId");
  const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
  if (!article) return notFound(c, "article");
  return c.json({ article: await buildArticle(article, currentUserId) });
});

app.put(
  "/:slug",
  requireAuth,
  zValidator("json", z.object({ article: z.object({ title: z.string().min(1).optional(), description: z.string().min(1).optional(), body: z.string().min(1).optional(), tagList: z.array(z.string()).optional() }) })),
  async (c) => {
    const { userId } = c.get("jwtPayload");
    const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
    if (!article) return notFound(c, "article");
    if (article.authorId !== userId) return forbidden(c, "article");

    const { article: body } = c.req.valid("json");
    const updates: Partial<typeof articles.$inferInsert> = { updatedAt: new Date().toISOString() };
    if (body.title !== undefined) { updates.title = body.title; updates.slug = toSlug(body.title); }
    if (body.description !== undefined) updates.description = body.description;
    if (body.body !== undefined) updates.body = body.body;

    const [updated] = await db.update(articles).set(updates).where(eq(articles.id, article.id)).returning();

    if (body.tagList !== undefined) {
      await db.delete(articleTags).where(eq(articleTags.articleId, article.id));
      if (body.tagList.length) {
        const tagIds = await upsertTags(body.tagList);
        await db.insert(articleTags).values(tagIds.map((tagId) => ({ articleId: article.id, tagId }))).onConflictDoNothing();
      }
    }

    return c.json({ article: await buildArticle(updated, userId) });
  }
);

app.delete("/:slug", requireAuth, async (c) => {
  const { userId } = c.get("jwtPayload");
  const article = await db.query.articles.findFirst({ where: eq(articles.slug, c.req.param("slug")) });
  if (!article) return notFound(c, "article");
  if (article.authorId !== userId) return forbidden(c, "article");
  await db.delete(articles).where(eq(articles.id, article.id));
  return c.body(null, 204);
});

export default app;
