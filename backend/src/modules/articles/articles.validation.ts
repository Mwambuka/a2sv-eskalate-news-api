import { z } from "zod";

export const createArticleSchema = z.object({
  title: z
    .string()
    .min(1, "Title is required")
    .max(150, "Title must be at most 150 characters"),
  content: z
    .string()
    .min(50, "Content must be at least 50 characters"),
  category: z.string().min(1, "Category is required"),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
});

// All fields optional on update; constraints still apply when provided
export const updateArticleSchema = createArticleSchema.partial();

export const myArticlesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  // "true" → true, anything else (including absent) → false
  includeDeleted: z
    .string()
    .optional()
    .transform((v) => v === "true"),
});

export const publicArticlesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  // Each filter is optional; min(1) rejects accidental empty-string values
  category: z.string().min(1).optional(),
  author: z.string().min(1).optional(),
  q: z.string().min(1).optional(),
});

export type CreateArticleInput = z.infer<typeof createArticleSchema>;
export type UpdateArticleInput = z.infer<typeof updateArticleSchema>;
export type MyArticlesQuery = z.infer<typeof myArticlesQuerySchema>;
export type PublicArticlesQuery = z.infer<typeof publicArticlesQuerySchema>;
