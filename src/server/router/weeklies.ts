import {createRouter} from "./context";
import {z} from "zod";
import {TRPCError} from "@trpc/server";
import {DailiesModel, JobsModel, WeekliesModel} from '../../../prisma/zod';

export const weekliesRouter = createRouter()
    .query('getByWeek', {
        input: z.object({
            week: z.string()
        }),
        async resolve({ctx, input}) {
            return ctx.prisma.weeklies.findMany({
                where: {
                    Week: input.week
                },
                include: {
                    Jobs: {
                        include: {
                            Loads:
                                {
                                    include: {Trucks: true}
                                },
                            Drivers: true
                        }
                    },
                    DeliveryLocations: true,
                    LoadTypes: true,
                    Customers: true
                }
            })
        }
    })
    .mutation('postClosed', {
        // validate input with Zod
        input: WeekliesModel,
        async resolve({ctx, input}) {
            const {ID, ...data} = input;
            // use your ORM of choice
            return ctx.prisma.weeklies.update({
                where: {
                    ID: ID
                }, data: data
            })
        },
    })
    .mutation('postReopen', {
        input: z.object({ID: z.number()}),
        async resolve({ctx, input}) {
            const weekly = await ctx.prisma.weeklies.findUnique({where: {ID: input.ID}});
            if (!weekly) {
                throw new TRPCError({code: "NOT_FOUND", message: "Weekly not found."});
            }
            if (weekly.InvoiceID != null) {
                throw new TRPCError({
                    code: "BAD_REQUEST",
                    message: "Delete the invoice first to reopen this weekly.",
                });
            }
            return ctx.prisma.weeklies.update({
                where: {ID: input.ID},
                data: {Revenue: null, TotalWeight: null},
            });
        },
    })
    .query('getNotPrinted', {
        input: z.object({
            page: z.number()
        }),
        async resolve({ctx, input}) {
            const page = input.page;

            const result = await ctx.prisma.$queryRaw<
                Array<{ ID: number }>
            >`SELECT DISTINCT w.ID
              FROM Weeklies w
              WHERE w.LastPrinted IS NULL
                 OR w.ID IN
                    (SELECT w1.ID
                     FROM Weeklies w1
                              JOIN Jobs j ON w1.ID = j.WeeklyID
                              JOIN Loads l ON j.ID = l.JobID
                     WHERE w.LastPrinted IS NOT NULL
                       AND l.Created > w1.LastPrinted)
              ORDER BY w.ID ASC LIMIT 10
              OFFSET ${10 * (page - 1)};`;

            const countData = await ctx.prisma.$queryRaw<
                Array<{ count: number }>
            >`
                SELECT COUNT(DISTINCT w.ID) AS count
                FROM Weeklies w
                WHERE w.LastPrinted IS NULL
                   OR w.ID IN
                    (SELECT w1.ID
                    FROM Weeklies w1
                    JOIN Jobs j ON w1.ID = j.WeeklyID
                    JOIN Loads l ON j.ID = l.JobID
                    WHERE w.LastPrinted IS NOT NULL
                  AND l.Created > w1.LastPrinted)
            `;

            ctx.warnings.push(countData ? `${countData[0]?.count}` : '0')

            const ids = result.map(record => record.ID);

            const data = await ctx.prisma.weeklies.findMany({
                where: {
                    ID: {in: ids ?? []}
                },
                include: {
                    Jobs: {
                        include: {
                            Loads:
                                {
                                    include: {Trucks: true}
                                },
                            Drivers: true
                        }
                    },
                    DeliveryLocations: true,
                    LoadTypes: true,
                    Customers: true
                },
                orderBy: {ID: 'asc'}
            });

            return {data, warnings: ctx.warnings}
        }
    })
    .query('getByCustomer', {
        input: z.object({
            customer: z.number()
        }),
        async resolve({ctx, input}) {
            return ctx.prisma.weeklies.findMany({
                where: {
                    CustomerID: input.customer,
                    InvoiceID: null,
                    NOT: {
                        Revenue: null
                    },
                    Jobs: {
                        some: {
                            Loads: {
                                some: {}
                            }
                        }  // This ensures only weeklies with associated Jobs are fetched
                    }

                },
                include: {
                    Jobs: {
                        include: {
                            Drivers: true,
                            Loads: {
                                include: {
                                    Drivers: true,
                                    Trucks: true
                                }
                            }
                        }
                    },
                    DeliveryLocations: true,
                    LoadTypes: true
                }
            })

        }
    })
// .query('get', {
//     input: z.object({
//         ID: z.number()
//     }),
//     async resolve({ctx, input}) {
//         return ctx.prisma.dailies.findUnique({
//             where: {
//                 ID: input.ID
//             }
//         })

//     }
// })
// .query('search', {
//     input: z.object({
//         search: z.string(),
//         page: z.number().optional(),
//         orderBy: z.string().optional(),
//         order: z.string().optional()
//     }),
//     async resolve({ctx, input}) {
//         const formattedSearch = input.search.replace('"', '\"');

//         const {order, orderBy} = input;

//         // eslint-disable-next-line @typescript-eslint/ban-ts-comment
//         // @ts-ignore
//         const orderObj = {};
//         // eslint-disable-next-line @typescript-eslint/ban-ts-comment
//         // @ts-ignore
//         orderObj[orderBy] = order;

//         if (input.search.length > 0) {
//             return ctx.prisma.dailies.findMany({
//                 where: {
//                     OR: [
//                         {
//                             Name: {
//                                 contains: formattedSearch
//                             }
//                         },
//                         {
//                             Street: {
//                                 contains: formattedSearch
//                             }
//                         },
//                         {
//                             City: {
//                                 contains: formattedSearch
//                             }
//                         },
//                         {
//                             ZIP: {
//                                 contains: formattedSearch
//                             }
//                         },
//                         {
//                             Email: {
//                                 contains: formattedSearch
//                             }
//                         },
//                         {
//                             Phone: {
//                                 contains: formattedSearch
//                             }
//                         },
//                         {
//                             MainContact: {
//                                 contains: formattedSearch
//                             }
//                         },
//                         {
//                             Notes: {
//                                 contains: formattedSearch
//                             }
//                         }
//                     ]
//                 },
//                 orderBy: orderObj,
//                 include: {
//                     States: true
//                 },
//                 take: 50,
//             })
//         } else {
//             return ctx.prisma.dailies.findMany({
//                 orderBy: orderObj,
//                 include: {
//                     States: true
//                 },
//                 take: 50,
//                 skip: input.page ? 10 * input.page : 0
//             })
//         }

//     }
// })
// .mutation('put', {
//     // validate input with Zod
//     input: DailiesModel.omit({ID: true, Deleted: true}),
//     async resolve({ctx, input}) {
//         // use your ORM of choice
//         return ctx.prisma.dailies.create({
//             data: input
//         })
//     },
// })
.mutation('post', {
    input: WeekliesModel.extend({confirmCascade: z.boolean().optional()}),
    async resolve({ctx, input}) {
        const {ID, confirmCascade, ...data} = input;

        const weekly = await ctx.prisma.weeklies.findUnique({where: {ID}});
        if (!weekly) {
            throw new TRPCError({code: "BAD_REQUEST", message: "Weekly not found."});
        }

        if ((weekly.Revenue !== null || weekly.InvoiceID !== null) && !confirmCascade) {
            throw new TRPCError({
                code: "BAD_REQUEST",
                message: "This weekly is closed or invoiced. Confirm cascade to edit all attached loads and jobs.",
            });
        }

        const jobsToUpdate = await ctx.prisma.jobs.findMany({
            where: {
                WeeklyID: ID,
            },
            select: {
                ID: true,
            },
        });

        const jobIds = jobsToUpdate.map(job => job.ID);

        await ctx.prisma.jobs.updateMany({
            where: {
                ID: { in: jobIds },
            },
            data: {
                CustomerID: data.CustomerID,
                LoadTypeID: data.LoadTypeID,
                DeliveryLocationID: data.DeliveryLocationID,
                ...(data.SourceID !== undefined ? {SourceID: data.SourceID} : {}),
            },
        });

        //update all loads
        await ctx.prisma.loads.updateMany({
            where: {
                JobID: { in: jobIds },
            },
            data: {
                CustomerID: data.CustomerID,
                LoadTypeID: data.LoadTypeID,
                DeliveryLocationID: data.DeliveryLocationID,
                ...(data.SourceID !== undefined ? {SourceID: data.SourceID} : {}),
            },
        });

        // use your ORM of choice
        return ctx.prisma.weeklies.update({
            where: {
                ID: ID
            }, data: data
        })
    },
})
.mutation("deleteUninvoiced", {
    input: z.object({ID: z.number()}),
    async resolve({ctx, input}) {
        const weekly = await ctx.prisma.weeklies.findUnique({
            where: {ID: input.ID},
            include: {
                Jobs: {
                    include: {
                        Loads: {
                            where: {OR: [{Deleted: false}, {Deleted: null}]},
                            select: {ID: true},
                        },
                    },
                },
            },
        });
        if (!weekly) {
            throw new TRPCError({code: "NOT_FOUND", message: "Weekly not found."});
        }
        if (weekly.InvoiceID != null || weekly.Revenue != null) {
            throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Closed or invoiced weeklies cannot be deleted.",
            });
        }
        const jobs = weekly.Jobs ?? [];
        if (jobs.some((job) => (job.Loads ?? []).length > 0)) {
            throw new TRPCError({
                code: "BAD_REQUEST",
                message: "This weekly still has loads. Move or delete those loads first.",
            });
        }
        const paidOut = jobs.some((job) => job.PaidOut);
        if (paidOut) {
            throw new TRPCError({
                code: "BAD_REQUEST",
                message: "This weekly has paid-out jobs and cannot be deleted.",
            });
        }
        await ctx.prisma.jobs.deleteMany({where: {WeeklyID: weekly.ID}});
        await ctx.prisma.weeklies.delete({where: {ID: weekly.ID}});
        return {ok: true};
    },
});

