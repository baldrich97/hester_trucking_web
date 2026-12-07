import {createRouter} from "./context";
import {z} from "zod";
import {TRPCError} from "@trpc/server";
import {
    DUPLICATE_ENTITY_TYPES,
    buildMergePreview,
    mergeEntities,
} from "../duplicateMerge";
import {searchDuplicateCandidates, suggestDuplicateGroups} from "../duplicateSuggest";

const entityTypeInput = z.enum(DUPLICATE_ENTITY_TYPES);
const idsInput = z.object({
    entityType: entityTypeInput,
    ids: z.array(z.number().int().positive()).min(2),
});

export const duplicatesRouter = createRouter()
    .query("suggest", {
        input: z.object({entityType: entityTypeInput}),
        async resolve({ctx, input}) {
            return suggestDuplicateGroups(ctx.prisma, input.entityType);
        },
    })
    .query("search", {
        input: z.object({
            entityType: entityTypeInput,
            search: z.string().optional(),
        }),
        async resolve({ctx, input}) {
            return searchDuplicateCandidates(ctx.prisma, input.entityType, input.search ?? "");
        },
    })
    .query("preview", {
        input: idsInput,
        async resolve({ctx, input}) {
            return buildMergePreview(ctx.prisma, input.entityType, input.ids);
        },
    })
    .mutation("merge", {
        input: idsInput.extend({
            confirmation: z.literal("MERGE"),
            acknowledged: z.literal(true),
        }),
        async resolve({ctx, input}) {
            if (!input.acknowledged || input.confirmation !== "MERGE") {
                throw new TRPCError({
                    code: "BAD_REQUEST",
                    message: "Type MERGE and check the confirmation box before merging.",
                });
            }
            return mergeEntities(ctx.prisma, input.entityType, input.ids);
        },
    });
