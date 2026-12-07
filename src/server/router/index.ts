// src/server/router/index.ts
import {createRouter} from "./context";
import superjson from "superjson";
import {recordTrpcTiming, timingEnabled} from "./timing";

import {trucksRouter} from "./trucks";
import {customersRouter} from './customers';
import {driversRouter} from './drivers';
import {deliveryLocationsRouter} from './deliverylocations';
import {loadTypesRouter} from './loadtypes';
import {loadsRouter} from './loads';
import {invoicesRouter} from './invoices';
import {customerLoadTypesRouter} from './customerloadtypes';
import {customerDeliveryLocationsRouter} from './customerdeliverylocations';
import {statesRouter} from './states';
import {trucksDrivenRouter} from './trucksdriven';
import {dailiesRouter} from './dailies';
import {weekliesRouter} from './weeklies';
import {jobsRouter} from './jobs';
import {paystubsRouter} from "./paystubs";
import {driverFormsRouter} from "./driverForms";
import {carriersRouter} from "./carriers";
import {formsCatalogRouter} from "./formsCatalog";
import {formOptionsRouter} from "./formOptions";
import {complianceRouter} from "./compliance";
import {sourcesRouter} from "./sources";
import {reportsRouter} from "./reports";
import {configRouter} from "./config";
import {duplicatesRouter} from "./duplicates";
import {protectedExampleRouter} from "./protected-example-router";

export const appRouter = createRouter()
    .transformer(superjson)
    // Middlewares on the parent apply to all merged sub-routers (trpc v9), so
    // this times every procedure exactly once. No-op in production (timing.ts).
    .middleware(async ({path, type, next}) => {
        if (!timingEnabled()) return next();
        const start = Date.now();
        const result = await next();
        recordTrpcTiming({
            path,
            type,
            durationMs: Date.now() - start,
            ok: result.ok,
            at: start,
        });
        return result;
    })
    .merge("customers.", customersRouter)
    .merge('trucks.', trucksRouter)
    .merge('drivers.', driversRouter)
    .merge("deliverylocations.", deliveryLocationsRouter)
    .merge("loadtypes.", loadTypesRouter)
    .merge("invoices.", invoicesRouter)
    .merge("customerloadtypes.", customerLoadTypesRouter)
    .merge("customerdeliverylocations.", customerDeliveryLocationsRouter)
    .merge("loads.", loadsRouter)
    .merge("states.", statesRouter)
    .merge("trucksdriven.", trucksDrivenRouter)
    .merge("dailies.", dailiesRouter)
    .merge("weeklies.", weekliesRouter)
    .merge("jobs.", jobsRouter)
    .merge("paystubs.", paystubsRouter)
    .merge("driverForms.", driverFormsRouter)
    .merge("carriers.", carriersRouter)
    .merge("formsCatalog.", formsCatalogRouter)
    .merge("formOptions.", formOptionsRouter)
    .merge("compliance.", complianceRouter)
    .merge("sources.", sourcesRouter)
    .merge("reports.", reportsRouter)
    .merge("config.", configRouter)
    .merge("duplicates.", duplicatesRouter)
    .merge("auth.", protectedExampleRouter);

// export type definition of API
export type AppRouter = typeof appRouter;
