import { z } from "zod";
const key = z
  .string()
  .regex(/^[\w-]{1,160}$/)
  .refine((s) => !["__proto__", "constructor", "prototype"].includes(s));
export const actionSchema = z.object({
  kind: z.enum([
    "set",
    "insert",
    "append",
    "note",
    "notify",
    "remind",
    "cancel",
    "webhook",
    "http",
    "ai",
  ]),
  snapshot: z
    .object({
      table: key,
      date: key,
      fields: z
        .array(z.object({ from: key, to: key }))
        .min(1)
        .max(16),
    })
    .optional(),
  external: z
    .object({
      connection: key.optional(),
      inputs: z
        .array(z.object({ key, field: key }))
        .min(1)
        .max(10),
      outputs: z
        .array(
          z.object({
            path: z
              .string()
              .regex(/^\$(?:\.[\w-]+|\[\d{1,4}\])*$/)
              .max(200),
            field: key,
          }),
        )
        .max(4),
      summary: z
        .object({
          field: key,
          path: z
            .string()
            .regex(/^\$(?:\.[\w-]+|\[\d{1,4}\])*$/)
            .max(200),
          notify: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
  delay: z.number().int().min(0).max(525600).optional(),
  resource: key.optional(),
  field: key.optional(),
  value: z.string().max(8192),
  expression: z.boolean().optional(),
  when: z.string().max(1024).optional(),
});
export const definitionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  trigger: z.enum(["create", "change", "enter", "manual", "daily", "document"]),
  watch: key.optional(),
  condition: z.string().max(1024).optional(),
  dateField: key.optional(),
  offsetDays: z.number().int().min(-365).max(365).optional(),
  weekday: z.number().int().min(0).max(6).optional(),
  monthday: z.number().int().min(1).max(31).optional(),
  interval: z.number().int().min(1).max(1440).optional(),
  weekdaysOnly: z.boolean().optional(),
  minute: z.number().int().min(0).max(59).optional(),
  hour: z.number().int().min(0).max(23).optional(),
  zone: z
    .string()
    .max(80)
    .refine((timeZone) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone });
        return true;
      } catch {
        return false;
      }
    })
    .optional(),
  cascade: z.boolean().optional(),
  actions: z.array(actionSchema).min(1).max(16),
});
export type Definition = z.infer<typeof definitionSchema>;
export type Step = z.infer<typeof actionSchema>;
export const flowSchema = z
  .object({
    id: key,
    version: z.number().int().nonnegative(),
    enabled: z.boolean(),
    live: definitionSchema.optional(),
    draft: definitionSchema.optional(),
    history: z
      .array(
        z.object({ version: z.number().int(), definition: definitionSchema }),
      )
      .max(20)
      .optional(),
  })
  .refine((f) => !!f.live || (!f.enabled && !!f.draft));
export type Flow = z.infer<typeof flowSchema>;
export const runSchema = z.object({
  id: key,
  flow: key,
  event: key.optional(),
  version: z.number().int(),
  name: z.string(),
  origin: z.string(),
  at: z.string(),
  revision: z.number().int(),
  count: z.number().int(),
  error: z.string().optional(),
  failedStep: z.number().int().positive().optional(),
  reason: z.string().max(80).optional(),
  changes: z
    .array(
      z.object({
        row: z.string(),
        step: z.number(),
        target: z.string(),
        field: z.string(),
        before: z.string(),
        after: z.string(),
      }),
    )
    .max(100),
});
export type FlowRun = z.infer<typeof runSchema>;
