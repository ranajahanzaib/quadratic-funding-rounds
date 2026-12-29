import { z } from "zod";
export const contributionSchema = z.object({
  project: z.string().min(1),
  contributor: z.string().min(1),
  amount: z.string().regex(/^\d+$/),
});
export const datasetSchema = z.array(contributionSchema);
