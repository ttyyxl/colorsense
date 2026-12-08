import { z } from "zod";
import { WriteSchema } from "./contracts";

export const MediaSaveSchema = WriteSchema.extend({
    operationId: z.uuid(), clientRequestId: z.uuid(), compositionId: z.uuid().nullable(), revision: z.number().int().positive().nullable(),
}).superRefine((value, ctx) => {
    if ((value.compositionId === null) !== (value.revision === null) || value.snapshot.media || value.snapshot.cover.status !== "unavailable")
        ctx.addIssue({ code: "custom", message: "Invalid save request" });
});
export type MediaSaveInput = z.infer<typeof MediaSaveSchema>;
export const MediaStatusSchema = z.strictObject({ operationId: z.uuid(), clientRequestId: z.uuid(), compositionId: z.uuid().nullable() });
export type MediaStatusInput = z.infer<typeof MediaStatusSchema>;
export const MEDIA_SIZES = { cover: { width: 540, height: 675 }, preview: { width: 1080, height: 1350 } } as const;
export type MediaRole = keyof typeof MEDIA_SIZES;
