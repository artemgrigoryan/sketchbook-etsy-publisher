import { z } from "zod";

// Etsy title limit: 140 chars, description: 16000 chars
export const CreateSketchbookSchema = z.object({
  title: z
    .string({ error: "title is required" })
    .min(1, "title is required")
    .max(140, "title must be 140 characters or fewer"),
  description: z
    .string()
    .max(16000, "description must be 16000 characters or fewer")
    .optional(),
}).strict();

export type CreateSketchbookInput = z.infer<typeof CreateSketchbookSchema>;
