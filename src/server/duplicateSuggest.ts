import {normalizeDuplicateKey, personDuplicateKey} from "./duplicateNormalize";
import {formatTruckDisplayName} from "../utils/entityDisplay";
import type {DuplicateEntityType} from "./duplicateMerge";

export type SuggestRecord = {
    id: number;
    label: string;
    extra?: string | null;
    deleted?: boolean;
};

export type SuggestGroup = {
    key: string;
    ids: number[];
    records: SuggestRecord[];
};

class UnionFind {
    private readonly parent = new Map<number, number>();

    add(id: number): void {
        if (!this.parent.has(id)) this.parent.set(id, id);
    }

    find(id: number): number {
        const parent = this.parent.get(id) ?? id;
        if (parent !== id) {
            const root = this.find(parent);
            this.parent.set(id, root);
            return root;
        }
        return id;
    }

    union(a: number, b: number): void {
        this.add(a);
        this.add(b);
        const ra = this.find(a);
        const rb = this.find(b);
        if (ra === rb) return;
        const keep = Math.max(ra, rb);
        const drop = Math.min(ra, rb);
        this.parent.set(drop, keep);
    }

    groups(): number[][] {
        const buckets = new Map<number, number[]>();
        for (const id of this.parent.keys()) {
            const root = this.find(id);
            const list = buckets.get(root) ?? [];
            list.push(id);
            buckets.set(root, list);
        }
        return Array.from(buckets.values())
            .map((ids) => ids.sort((a, b) => a - b))
            .filter((ids) => ids.length > 1);
    }
}

type Db = any;

function toGroups(
    clustered: Array<{key: string; ids: number[]}>,
    byId: Map<number, SuggestRecord>,
): SuggestGroup[] {
    return clustered
        .map((group) => ({
            key: group.key,
            ids: group.ids,
            records: group.ids
                .map((id) => byId.get(id))
                .filter((row): row is SuggestRecord => Boolean(row)),
        }))
        .filter((group) => group.records.length > 1)
        .sort((a, b) => b.ids[b.ids.length - 1]! - a.ids[a.ids.length - 1]!);
}

function clusterByKey(items: Array<{id: number; key: string}>): Array<{key: string; ids: number[]}> {
    const map = new Map<string, number[]>();
    for (const item of items) {
        if (!item.key) continue;
        const list = map.get(item.key) ?? [];
        list.push(item.id);
        map.set(item.key, list);
    }
    return Array.from(map.entries())
        .map(([key, ids]) => ({key, ids: Array.from(new Set(ids)).sort((a, b) => a - b)}))
        .filter((group) => group.ids.length > 1);
}

export async function suggestDuplicateGroups(
    db: Db,
    entityType: DuplicateEntityType,
): Promise<SuggestGroup[]> {
    if (entityType === "customers") {
        const rows = await db.customers.findMany({
            select: {ID: true, Name: true, Deleted: true},
        });
        const byId = new Map<number, SuggestRecord>(
            rows.map((row: {ID: number; Name: string; Deleted: boolean | null}) => [
                row.ID,
                {id: row.ID, label: row.Name, deleted: Boolean(row.Deleted)},
            ]),
        );
        return toGroups(
            clusterByKey(
                rows.map((row: {ID: number; Name: string}) => ({
                    id: row.ID,
                    key: normalizeDuplicateKey(row.Name),
                })),
            ),
            byId,
        );
    }

    if (entityType === "loadTypes") {
        const rows = await db.loadTypes.findMany({
            select: {ID: true, Description: true, Deleted: true},
        });
        const byId = new Map<number, SuggestRecord>(
            rows.map((row: {ID: number; Description: string; Deleted: boolean | null}) => [
                row.ID,
                {id: row.ID, label: row.Description, deleted: Boolean(row.Deleted)},
            ]),
        );
        return toGroups(
            clusterByKey(
                rows.map((row: {ID: number; Description: string}) => ({
                    id: row.ID,
                    key: normalizeDuplicateKey(row.Description),
                })),
            ),
            byId,
        );
    }

    if (entityType === "deliveryLocations") {
        const rows = await db.deliveryLocations.findMany({
            select: {ID: true, Description: true, Deleted: true},
        });
        const byId = new Map<number, SuggestRecord>(
            rows.map((row: {ID: number; Description: string; Deleted: boolean | null}) => [
                row.ID,
                {id: row.ID, label: row.Description, deleted: Boolean(row.Deleted)},
            ]),
        );
        return toGroups(
            clusterByKey(
                rows.map((row: {ID: number; Description: string}) => ({
                    id: row.ID,
                    key: normalizeDuplicateKey(row.Description),
                })),
            ),
            byId,
        );
    }

    if (entityType === "trucks") {
        const rows = await db.trucks.findMany({
            select: {ID: true, Name: true, TruckNumber: true, VIN: true, Deleted: true},
        });
        const uf = new UnionFind();
        const byKey = new Map<string, number>();
        const addKey = (id: number, raw: string) => {
            const key = normalizeDuplicateKey(raw);
            if (!key) return;
            uf.add(id);
            const existing = byKey.get(key);
            if (existing != null) uf.union(existing, id);
            byKey.set(key, id);
        };
        const byId = new Map<number, SuggestRecord>();
        for (const row of rows) {
            byId.set(row.ID, {
                id: row.ID,
                label: formatTruckDisplayName(row),
                extra: row.VIN,
                deleted: Boolean(row.Deleted),
            });
            addKey(row.ID, row.TruckNumber ?? "");
            addKey(row.ID, row.VIN ?? "");
            addKey(row.ID, row.Name ?? "");
        }
        return toGroups(
            uf.groups().map((ids) => ({key: `truck:${ids.join(",")}`, ids})),
            byId,
        );
    }

    if (entityType === "drivers") {
        const rows = await db.drivers.findMany({
            select: {ID: true, FirstName: true, LastName: true, Deleted: true},
        });
        const byId = new Map<number, SuggestRecord>(
            rows.map((row: {ID: number; FirstName: string; LastName: string; Deleted: boolean | null}) => [
                row.ID,
                {
                    id: row.ID,
                    label: `${row.FirstName} ${row.LastName}`.trim(),
                    deleted: Boolean(row.Deleted),
                },
            ]),
        );
        return toGroups(
            clusterByKey(
                rows.map((row: {ID: number; FirstName: string; LastName: string}) => ({
                    id: row.ID,
                    key: personDuplicateKey(row.FirstName, row.LastName),
                })),
            ),
            byId,
        );
    }

    if (entityType === "sources") {
        const rows = await db.sources.findMany({
            select: {ID: true, Name: true, ShortName: true},
        });
        const uf = new UnionFind();
        const byKey = new Map<string, number>();
        const addKey = (id: number, raw: string) => {
            const key = normalizeDuplicateKey(raw);
            if (!key) return;
            uf.add(id);
            const existing = byKey.get(key);
            if (existing != null) uf.union(existing, id);
            byKey.set(key, id);
        };
        const byId = new Map<number, SuggestRecord>();
        for (const row of rows) {
            byId.set(row.ID, {id: row.ID, label: row.Name, extra: row.ShortName});
            addKey(row.ID, row.Name);
            addKey(row.ID, row.ShortName ?? "");
        }
        return toGroups(
            uf.groups().map((ids) => ({key: `source:${ids.join(",")}`, ids})),
            byId,
        );
    }

    const rows = await db.carriers.findMany({
        select: {ID: true, Name: true},
    });
    const byId = new Map<number, SuggestRecord>(
        rows.map((row: {ID: number; Name: string}) => [row.ID, {id: row.ID, label: row.Name}]),
    );
    return toGroups(
        clusterByKey(
            rows.map((row: {ID: number; Name: string}) => ({
                id: row.ID,
                key: normalizeDuplicateKey(row.Name),
            })),
        ),
        byId,
    );
}

export async function searchDuplicateCandidates(
    db: Db,
    entityType: DuplicateEntityType,
    search: string,
): Promise<SuggestRecord[]> {
    const trimmed = search.trim();
    const take = 25;

    if (entityType === "customers") {
        const rows = await db.customers.findMany({
            where: trimmed ? {Name: {contains: trimmed}} : {},
            take,
            orderBy: {ID: "desc"},
        });
        return rows.map((row: {ID: number; Name: string; Deleted: boolean | null}) => ({
            id: row.ID,
            label: row.Name,
            deleted: Boolean(row.Deleted),
        }));
    }
    if (entityType === "loadTypes") {
        const rows = await db.loadTypes.findMany({
            where: trimmed ? {Description: {contains: trimmed}} : {},
            take,
            orderBy: {ID: "desc"},
        });
        return rows.map((row: {ID: number; Description: string; Deleted: boolean | null}) => ({
            id: row.ID,
            label: row.Description,
            deleted: Boolean(row.Deleted),
        }));
    }
    if (entityType === "deliveryLocations") {
        const rows = await db.deliveryLocations.findMany({
            where: trimmed ? {Description: {contains: trimmed}} : {},
            take,
            orderBy: {ID: "desc"},
        });
        return rows.map((row: {ID: number; Description: string; Deleted: boolean | null}) => ({
            id: row.ID,
            label: row.Description,
            deleted: Boolean(row.Deleted),
        }));
    }
    if (entityType === "trucks") {
        const rows = await db.trucks.findMany({
            where: trimmed
                ? {
                      OR: [
                          {TruckNumber: {contains: trimmed}},
                          {Name: {contains: trimmed}},
                          {VIN: {contains: trimmed}},
                      ],
                  }
                : {},
            take,
            orderBy: {ID: "desc"},
        });
        return rows.map(
            (row: {
                ID: number;
                Name: string;
                TruckNumber: string | null;
                VIN: string | null;
                Deleted: boolean | null;
            }) => ({
                id: row.ID,
                label: formatTruckDisplayName(row),
                extra: row.VIN,
                deleted: Boolean(row.Deleted),
            }),
        );
    }
    if (entityType === "drivers") {
        const rows = await db.drivers.findMany({
            where: trimmed
                ? {
                      OR: [{FirstName: {contains: trimmed}}, {LastName: {contains: trimmed}}],
                  }
                : {},
            take,
            orderBy: {ID: "desc"},
        });
        return rows.map((row: {ID: number; FirstName: string; LastName: string; Deleted: boolean | null}) => ({
            id: row.ID,
            label: `${row.FirstName} ${row.LastName}`.trim(),
            deleted: Boolean(row.Deleted),
        }));
    }
    if (entityType === "sources") {
        const rows = await db.sources.findMany({
            where: trimmed
                ? {OR: [{Name: {contains: trimmed}}, {ShortName: {contains: trimmed}}]}
                : {},
            take,
            orderBy: {ID: "desc"},
        });
        return rows.map((row: {ID: number; Name: string; ShortName: string | null}) => ({
            id: row.ID,
            label: row.Name,
            extra: row.ShortName,
        }));
    }
    const rows = await db.carriers.findMany({
        where: trimmed ? {Name: {contains: trimmed}} : {},
        take,
        orderBy: {ID: "desc"},
    });
    return rows.map((row: {ID: number; Name: string}) => ({
        id: row.ID,
        label: row.Name,
    }));
}
