import { z } from 'zod';

export const AuthSchema = z.object({
  authorized: z.literal(true),
  actor: z.string().min(1).max(128),
  reason: z.string().max(512).optional(),
});

export const ParamSetBodySchema = z.object({
  value: z.number().finite(),
  actor: z.string().min(1).max(128),
  authorized: z.literal(true),
});

export const CommandBodySchema = z.object({
  command: z.number().int().min(1).max(65535),
  params: z.array(z.number().finite().optional()).max(7).optional(),
  actor: z.string().min(1).max(128).optional(),
  authorized: z.boolean().optional(),
});
