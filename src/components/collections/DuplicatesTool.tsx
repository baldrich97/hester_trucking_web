import React, {useMemo, useState} from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {toast} from "react-toastify";
import {trpc} from "../../utils/trpc";
import {
    canConfirmDuplicateMerge,
    DUPLICATE_MERGE_CONFIRM_WORD,
} from "../../utils/duplicateMergeUi";
import type {DuplicateEntityType, MergePreview} from "../../server/duplicateMerge";

const ENTITY_TABS: Array<{type: DuplicateEntityType; label: string}> = [
    {type: "customers", label: "Customers"},
    {type: "loadTypes", label: "Load types"},
    {type: "deliveryLocations", label: "Delivery locations"},
    {type: "trucks", label: "Trucks"},
    {type: "drivers", label: "Drivers"},
    {type: "sources", label: "Sources"},
    {type: "carriers", label: "Carriers"},
];

function countSummary(preview: MergePreview): string {
    const parts = [
        preview.counts.loads && `${preview.counts.loads} loads`,
        preview.counts.jobs && `${preview.counts.jobs} jobs`,
        preview.counts.weeklies && `${preview.counts.weeklies} weeklies`,
        preview.counts.dailies && `${preview.counts.dailies} dailies`,
        preview.counts.invoices && `${preview.counts.invoices} invoices`,
        preview.counts.payStubs && `${preview.counts.payStubs} paystubs`,
        preview.counts.trucksDriven && `${preview.counts.trucksDriven} trucks-driven`,
        preview.counts.driverForms && `${preview.counts.driverForms} forms`,
        preview.counts.customerLoadTypes && `${preview.counts.customerLoadTypes} customer load types`,
        preview.counts.sourceLoadTypes && `${preview.counts.sourceLoadTypes} source load types`,
    ].filter(Boolean);
    return parts.length ? parts.join(", ") : "No related rows will move.";
}

export default function DuplicatesTool() {
    const [tab, setTab] = useState(0);
    const entityType = ENTITY_TABS[tab]!.type;
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [search, setSearch] = useState("");
    const [confirmWord, setConfirmWord] = useState("");
    const [acknowledged, setAcknowledged] = useState(false);

    const suggestQuery = trpc.useQuery(["duplicates.suggest", {entityType}]);
    const searchQuery = trpc.useQuery(["duplicates.search", {entityType, search}], {
        enabled: search.trim().length > 0,
    });
    const previewQuery = trpc.useQuery(
        ["duplicates.preview", {entityType, ids: selectedIds}],
        {enabled: selectedIds.length >= 2},
    );
    const preview = (previewQuery.data ?? null) as MergePreview | null;
    const mergeMut = trpc.useMutation("duplicates.merge", {
        async onSuccess() {
            toast.success("Merge complete. The extra records were deleted.");
            setSelectedIds([]);
            setConfirmWord("");
            setAcknowledged(false);
            await suggestQuery.refetch();
        },
        onError(e) {
            toast.error(e.message);
        },
    });

    const blocked = Boolean(preview?.blocks.length);
    const canMerge = canConfirmDuplicateMerge(confirmWord, acknowledged, blocked) && selectedIds.length >= 2;

    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

    const toggleId = (id: number) => {
        setConfirmWord("");
        setAcknowledged(false);
        setSelectedIds((current) =>
            current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
        );
    };

    const useGroup = (ids: number[]) => {
        setSelectedIds(ids);
        setConfirmWord("");
        setAcknowledged(false);
    };

    return (
        <Box>
            <Typography variant="h5" sx={{mb: 1}}>
                Duplicate merge
            </Typography>
            <Alert severity="error" sx={{mb: 2}}>
                This cannot be undone. All associated loads, weeklies, dailies, jobs, invoices, join
                rows, forms, and trucks-driven records move onto the newest record (highest ID). The
                other selected entities are permanently deleted.
            </Alert>
            <Tabs
                value={tab}
                onChange={(_, next) => {
                    setTab(next);
                    setSelectedIds([]);
                    setSearch("");
                    setConfirmWord("");
                    setAcknowledged(false);
                }}
                variant="scrollable"
                sx={{mb: 2}}
            >
                {ENTITY_TABS.map((item) => (
                    <Tab key={item.type} label={item.label} />
                ))}
            </Tabs>

            <Paper sx={{p: 2, mb: 2}}>
                <Typography variant="subtitle1" sx={{mb: 1}}>
                    Suggested groups
                </Typography>
                {(suggestQuery.data ?? []).length === 0 ? (
                    <Typography color="text.secondary">No automatic groups for this type.</Typography>
                ) : (
                    (suggestQuery.data ?? []).map((group) => (
                        <Box key={group.key} sx={{mb: 1.5, borderBottom: 1, borderColor: "divider", pb: 1}}>
                            {group.records.map((record) => {
                                const newest = record.id === Math.max(...group.ids);
                                return (
                                    <Typography key={record.id} variant="body2">
                                        {newest
                                            ? `Keep (newest, ID ${record.id})`
                                            : `Will be deleted (ID ${record.id})`}
                                        {": "}
                                        {record.label}
                                        {record.deleted ? " (hidden)" : ""}
                                    </Typography>
                                );
                            })}
                            <Button size="small" onClick={() => useGroup(group.ids)} sx={{mt: 0.5}}>
                                Use this group
                            </Button>
                        </Box>
                    ))
                )}
            </Paper>

            <Paper sx={{p: 2, mb: 2}}>
                <Typography variant="subtitle1" sx={{mb: 1}}>
                    Manual pick
                </Typography>
                <TextField
                    size="small"
                    label="Search records"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    sx={{mb: 1, minWidth: 280}}
                />
                <Box sx={{display: "flex", flexWrap: "wrap", gap: 1, mb: 1}}>
                    {(searchQuery.data ?? []).map((record) => (
                        <Chip
                            key={record.id}
                            label={`${record.label} (#${record.id})${record.deleted ? " hidden" : ""}`}
                            color={selectedSet.has(record.id) ? "primary" : "default"}
                            onClick={() => toggleId(record.id)}
                        />
                    ))}
                </Box>
                {selectedIds.length > 0 ? (
                    <Typography variant="body2">
                        Selected IDs: {selectedIds.slice().sort((a, b) => a - b).join(", ")}
                    </Typography>
                ) : (
                    <Typography variant="body2" color="text.secondary">
                        Pick two or more records, even if they were not suggested.
                    </Typography>
                )}
            </Paper>

            {previewQuery.isFetching ? <Typography>Building preview…</Typography> : null}
            {preview ? (
                <Paper sx={{p: 2, mb: 2}}>
                    <Typography variant="subtitle1">Preview</Typography>
                    <Typography variant="body2" sx={{mt: 1}}>
                        Keep (newest, ID {preview.winnerId}): {preview.winnerLabel}
                    </Typography>
                    {preview.losers.map((loser) => (
                        <Typography key={loser.id} variant="body2">
                            Will be deleted (ID {loser.id}): {loser.label}
                        </Typography>
                    ))}
                    <Typography variant="body2" sx={{mt: 1}}>
                        {countSummary(preview)}
                    </Typography>
                    {preview.collapse.weeklies > 0 ? (
                        <Typography variant="body2">
                            Open sheets that become the same weekly will collapse ({preview.collapse.weeklies} extra).
                        </Typography>
                    ) : null}
                    {preview.blocks.map((block) => (
                        <Alert key={block.code} severity="error" sx={{mt: 1}}>
                            {block.message}
                        </Alert>
                    ))}
                    <FormControlLabel
                        sx={{display: "block", mt: 2}}
                        control={
                            <Checkbox
                                checked={acknowledged}
                                onChange={(_, checked) => setAcknowledged(checked)}
                            />
                        }
                        label="I understand this cannot be undone and the other selected entities will be deleted."
                    />
                    <TextField
                        size="small"
                        label={`Type ${DUPLICATE_MERGE_CONFIRM_WORD} to confirm`}
                        value={confirmWord}
                        onChange={(e) => setConfirmWord(e.target.value)}
                        sx={{mt: 1, minWidth: 240}}
                    />
                    <Box sx={{mt: 2}}>
                        <Button
                            variant="contained"
                            color="error"
                            disabled={!canMerge || mergeMut.isLoading}
                            onClick={() =>
                                mergeMut.mutate({
                                    entityType,
                                    ids: selectedIds,
                                    confirmation: "MERGE",
                                    acknowledged: true,
                                })
                            }
                        >
                            Merge permanently
                        </Button>
                    </Box>
                </Paper>
            ) : null}
        </Box>
    );
}
