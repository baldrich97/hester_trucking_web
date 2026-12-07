import {TRPCError} from "@trpc/server";

export function roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Billable quantity: hours win when > 0, else weight. */
export function loadQuantity(
    weight: number | null | undefined,
    hours: number | null | undefined,
): number {
    const h = hours ?? 0;
    const w = weight ?? 0;
    return h > 0 ? h : w;
}

export function loadTotalAmount(
    weight: number | null | undefined,
    hours: number | null | undefined,
    totalRate: number | null | undefined,
): number {
    return roundMoney(loadQuantity(weight, hours) * (totalRate ?? 0));
}

const activeLoadWhere = {OR: [{Deleted: false}, {Deleted: null}]};

function asArray<T>(value: T[] | null | undefined): T[] {
    return Array.isArray(value) ? value : [];
}

export {asArray, activeLoadWhere};

/** Reject edits when any load belongs to a paid-out job. */
export async function assertLoadsNotPaidOut(ctx: any, loadIds: number[]): Promise<void> {
    if (!loadIds.length) {
        return;
    }

    const loads = asArray(
        (await ctx.prisma.loads.findMany({
            where: {ID: {in: loadIds}},
            include: {Jobs: {select: {PaidOut: true}}},
        })) as Array<{Jobs?: {PaidOut: boolean} | null}>,
    );

    for (const load of loads) {
        if (load.Jobs?.PaidOut) {
            throw new TRPCError({
                code: "BAD_REQUEST",
                message: "This job has already been paid out.",
            });
        }
    }
}

/** Reject edits when any load has been invoiced. */
export async function assertLoadsNotInvoiced(ctx: any, loadIds: number[]): Promise<void> {
    if (!loadIds.length) {
        return;
    }

    const loads = asArray(
        (await ctx.prisma.loads.findMany({
            where: {ID: {in: loadIds}},
            select: {Invoiced: true, InvoiceID: true},
        })) as Array<{Invoiced: boolean | null; InvoiceID: number | null}>,
    );

    for (const load of loads) {
        if (load.Invoiced === true || load.InvoiceID != null) {
            throw new TRPCError({
                code: "BAD_REQUEST",
                message: "This load has been invoiced and cannot be edited.",
            });
        }
    }
}

export type SyncOpenSheetAmountsOptions = {
    loadIds?: number[];
    jobIds?: number[];
};

/**
 * After a load save: recalc per-load TotalAmount; update weekly TotalWeight only on open (uninvoiced) weeklies.
 * Never writes job revenues or closed weekly Revenue.
 */
export async function syncOpenSheetAmounts(ctx: any, options: SyncOpenSheetAmountsOptions): Promise<void> {
    const loadIds = options.loadIds ?? [];
    const jobIdSet = new Set<number>(options.jobIds ?? []);

    if (loadIds.length) {
        const loads = asArray(
            (await ctx.prisma.loads.findMany({
                where: {ID: {in: loadIds}},
            })) as Array<{ID: number; Weight: number | null; Hours: number | null; TotalRate: number | null}>,
        );

        await Promise.all(
            loads.map((load) =>
                ctx.prisma.loads.update({
                    where: {ID: load.ID},
                    data: {
                        TotalAmount: loadTotalAmount(load.Weight, load.Hours, load.TotalRate),
                    },
                }),
            ),
        );

        const loadsWithJobs = asArray(
            (await ctx.prisma.loads.findMany({
                where: {ID: {in: loadIds}},
                select: {JobID: true},
            })) as Array<{JobID: number | null}>,
        );
        for (const row of loadsWithJobs) {
            if (row.JobID) {
                jobIdSet.add(row.JobID);
            }
        }
    }

    const weeklyIds = new Set<number>();
    if (jobIdSet.size) {
        const jobs = asArray(
            (await ctx.prisma.jobs.findMany({
                where: {ID: {in: Array.from(jobIdSet)}},
                select: {WeeklyID: true},
            })) as Array<{WeeklyID: number}>,
        );
        for (const job of jobs) {
            weeklyIds.add(job.WeeklyID);
        }
    }

    for (const weeklyId of Array.from(weeklyIds)) {
        const weekly = await ctx.prisma.weeklies.findUnique({where: {ID: weeklyId}});
        if (!weekly || weekly.Revenue !== null || weekly.InvoiceID !== null) {
            continue;
        }

        const jobsOnWeekly = asArray(
            (await ctx.prisma.jobs.findMany({
                where: {WeeklyID: weeklyId},
                include: {
                    Loads: {
                        where: activeLoadWhere,
                        select: {Weight: true, Hours: true},
                    },
                },
            })) as Array<{Loads?: Array<{Weight: number | null; Hours: number | null}>}>,
        );

        let totalWeight = 0;
        for (const job of jobsOnWeekly) {
            for (const load of job.Loads ?? []) {
                totalWeight += loadQuantity(load.Weight, load.Hours);
            }
        }

        await ctx.prisma.weeklies.update({
            where: {ID: weeklyId},
            data: {TotalWeight: roundMoney(totalWeight)},
        });
    }
}

/**
 * After rematch/delete: drop empty unpaid jobs and open weeklies that have no remaining loads.
 * Never touches paid-out jobs or invoiced/closed weeklies.
 */
export async function pruneEmptyOpenJobsAndWeeklies(ctx: any, jobIds: number[]): Promise<void> {
    const uniqueJobIds = Array.from(new Set(jobIds.filter((id) => typeof id === "number" && id > 0)));
    const weeklyIds = new Set<number>();

    for (const jobId of uniqueJobIds) {
        const job = await ctx.prisma.jobs.findUnique({
            where: {ID: jobId},
            include: {
                Loads: {where: activeLoadWhere, select: {ID: true}},
            },
        });
        if (!job) {
            continue;
        }
        weeklyIds.add(job.WeeklyID);
        if (job.PaidOut || job.TruckingRevenue != null || job.CompanyRevenue != null) {
            continue;
        }
        if ((job.Loads ?? []).length > 0) {
            continue;
        }
        await ctx.prisma.jobs.delete({where: {ID: jobId}});
    }

    for (const weeklyId of weeklyIds) {
        const weekly = await ctx.prisma.weeklies.findUnique({
            where: {ID: weeklyId},
            include: {
                Jobs: {
                    include: {
                        Loads: {where: activeLoadWhere, select: {ID: true}},
                    },
                },
            },
        });
        if (!weekly || weekly.InvoiceID != null || weekly.Revenue != null) {
            continue;
        }

        const remainingJobs = asArray(weekly.Jobs) as Array<{
            ID: number;
            PaidOut: boolean;
            Loads?: Array<{ID: number}>;
        }>;
        if (remainingJobs.some((job) => (job.Loads ?? []).length > 0)) {
            continue;
        }

        for (const job of remainingJobs) {
            if (!job.PaidOut) {
                await ctx.prisma.jobs.delete({where: {ID: job.ID}});
            }
        }

        const leftoverJobs = await ctx.prisma.jobs.count({where: {WeeklyID: weeklyId}});
        if (leftoverJobs === 0) {
            await ctx.prisma.weeklies.delete({where: {ID: weeklyId}});
        }
    }
}
