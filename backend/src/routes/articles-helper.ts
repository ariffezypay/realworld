import { eq, and, sql } from "drizzle-orm";
import { db } from "../db";
import { users, tags, articleTags, favorites, follows } from "../db/schema";
import type { articles } from "../db/schema";

export async function buildArticle(article: typeof articles.$inferSelect, currentUserId: number | null) {
  const author = await db.query.users.findFirst({ where: eq(users.id, article.authorId) });
  const tagRows = await db
    .select({ name: tags.name })
    .from(articleTags)
    .innerJoin(tags, eq(tags.id, articleTags.tagId))
    .where(eq(articleTags.articleId, article.id));

  const favCount = await db
    .select({ count: sql<number>`count(*)` })
    .from(favorites)
    .where(eq(favorites.articleId, article.id));

  let favorited = false;
  let following = false;

  if (currentUserId && author) {
    const fav = await db.query.favorites.findFirst({
      where: and(eq(favorites.userId, currentUserId), eq(favorites.articleId, article.id)),
    });
    favorited = !!fav;

    const follow = await db.query.follows.findFirst({
      where: and(eq(follows.followerId, currentUserId), eq(follows.followingId, author.id)),
    });
    following = !!follow;
  }

  return {
    slug: article.slug,
    title: article.title,
    description: article.description,
    body: article.body,
    tagList: tagRows.map((t) => t.name),
    createdAt: article.createdAt,
    updatedAt: article.updatedAt,
    favorited,
    favoritesCount: Number(favCount[0]?.count ?? 0),
    author: {
      username: author!.username,
      bio: author!.bio,
      image: author!.image,
      following,
    },
  };
}
