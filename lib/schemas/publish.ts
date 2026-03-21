import { z } from "zod";

export const WHO_MADE_VALUES = ["i_did", "someone_else", "collective"] as const;
export const WHEN_MADE_VALUES = [
  "made_to_order", "2020_2024", "2010_2019", "2004_2009", "before_2004",
  "2000_2003", "1990s", "1980s", "1970s", "1960s", "1950s", "before_1950s",
] as const;

export const MAX_TAGS = 13;

export const PublishSchema = z.object({
  price: z
    .number({ error: "price (positive number) is required" })
    .positive("price must be greater than 0"),
  shippingProfileId: z
    .number({ error: "shippingProfileId (positive integer) is required" })
    .int("shippingProfileId must be an integer")
    .positive("shippingProfileId must be greater than 0"),
  quantity: z
    .number({ error: "quantity (positive integer) is required" })
    .int("quantity must be an integer")
    .min(1, "quantity must be at least 1")
    .max(999, "quantity cannot exceed 999"),
  taxonomyId: z
    .number({ error: "taxonomyId is required" })
    .int("taxonomyId must be an integer")
    .positive("taxonomyId must be a positive integer"),
  whoMade: z.enum(WHO_MADE_VALUES, {
    error: "whoMade must be one of: i_did, someone_else, collective",
  }),
  whenMade: z.enum(WHEN_MADE_VALUES, {
    error: `whenMade must be one of: ${WHEN_MADE_VALUES.join(", ")}`,
  }),
  tags: z
    .array(z.string().min(1).max(45))
    .max(MAX_TAGS, `tags cannot exceed ${MAX_TAGS}`)
    .optional()
    .default([]),
}).strict();

export type PublishInput = z.infer<typeof PublishSchema>;
