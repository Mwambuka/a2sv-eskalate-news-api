import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRouter from "./modules/auth/auth.router.js";
import articlesRouter from "./modules/articles/articles.router.js";
import analyticsRouter from "./modules/analytics/analytics.router.js";
import authorRouter from "./modules/author/author.router.js";
import { errorHandler } from "./middlewares/error.middleware.js";
import { notFound } from "./middlewares/notfound.middleware.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.use("/auth", authRouter);
app.use("/articles", articlesRouter);
app.use("/analytics", analyticsRouter);
app.use("/author", authorRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
