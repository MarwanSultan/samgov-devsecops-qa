import { z } from "zod";

export const SAM_API_CONTRACT_VERSION = "v1";

export const OpportunitySchema = z.object({
  noticeId: z.string().min(1),
  title: z.string().min(1),
  type: z.string().optional(),
  naicsCode: z.string().optional()
}).passthrough();

export const OpportunitiesResponseSchema = z.object({
  totalRecords: z.number().int().nonnegative(),
  limit: z.number().int().positive().optional(),
  offset: z.number().int().nonnegative().optional(),
  opportunitiesData: z.array(OpportunitySchema)
}).passthrough();

export const EntityResponseSchema = z.object({
  totalRecords: z.number().int().nonnegative(),
  entityData: z.array(z.unknown())
}).passthrough();

export const ApiErrorSchema = z.object({
  code: z.union([z.string(), z.number()]).optional(),
  message: z.string().optional(),
  error: z.union([z.string(), z.object({ message: z.string().optional() }).passthrough()]).optional(),
  errors: z.array(z.unknown()).optional()
}).passthrough().refine(
  (payload) => payload.message !== undefined || payload.error !== undefined || payload.errors !== undefined,
  "Error response must contain a message, error, or errors field."
);

export type OpportunitiesResponse = z.infer<typeof OpportunitiesResponseSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;
