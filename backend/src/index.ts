import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import authRoutes from "./routes/auth";
import profileRoutes from "./routes/profiles";
import articleRoutes from "./routes/articles";
import commentRoutes from "./routes/comments";
import favoriteRoutes from "./routes/favorites";
import tagRoutes from "./routes/tags";

const app = new Hono().basePath("/api");

app.use("*", cors());
app.use("*", logger());

app.get("/health", (c) => c.json({ status: "ok" }));

app.route("/", authRoutes);
app.route("/profiles", profileRoutes);
app.route("/articles", articleRoutes);
app.route("/articles", commentRoutes);
app.route("/articles", favoriteRoutes);
app.route("/tags", tagRoutes);

const port = Number(process.env.PORT ?? 3000);
console.log(`Conduit backend listening on http://localhost:${port}/api`);

export default { port, fetch: app.fetch };
