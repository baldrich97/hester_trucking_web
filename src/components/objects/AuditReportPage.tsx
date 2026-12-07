import React, {useMemo, useState} from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Grid2 from "@mui/material/Unstable_Grid2";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Divider from "@mui/material/Divider";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TablePagination from "@mui/material/TablePagination";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import CircularProgress from "@mui/material/CircularProgress";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import BasicAutocomplete from "../../elements/Autocomplete";
import {trpc} from "../../utils/trpc";
import {toast} from "react-toastify";
import {useSourcesCutover} from "../../hooks/useSourcesCutover";
import {groupReportRowsByLoadType} from "../../utils/reportLoadGroups";

type Mode = "source" | "customer";

type ReportRow = {
    ID: number;
    StartDate: Date;
    TicketNumber: number;
    Weight: number;
    TotalAmount: number;
    TotalRate: number;
    MaterialRate: number;
    TruckRate: number;
    DriverRate: number;
    LoadType: string;
    Source?: string;
    Customer: string;
    DeliveryLocation: string;
};

type ReportSummaryRow = {
    loadType: string;
    totalLoads: number;
    totalTonnage: number;
    totalAmount: number;
};

type ReportPayload = {
    source?: {ID: number; Name: string} | null;
    customer?: {ID: number; Name: string} | null;
    rows: ReportRow[];
    summary: {
        totalLoads: number;
        totalTonnage: number;
        totalAmount: number;
        byLoadType: ReportSummaryRow[];
    };
};

const TICKETS_PER_GROUP_PAGE = 10;

function formatDateInput(date: Date): string {
    return date.toISOString().split("T")[0] ?? "";
}

function getMonthRange(date: Date) {
    const start = new Date(date.getFullYear(), date.getMonth(), 1);
    const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
    return {start, end};
}

function getQuarterRange(date: Date) {
    const quarterStartMonth = Math.floor(date.getMonth() / 3) * 3;
    const start = new Date(date.getFullYear(), quarterStartMonth, 1);
    const end = new Date(date.getFullYear(), quarterStartMonth + 3, 0);
    return {start, end};
}

function getYearRange(date: Date) {
    const start = new Date(date.getFullYear(), 0, 1);
    const end = new Date(date.getFullYear(), 11, 31);
    return {start, end};
}

function formatCurrency(value: number): string {
    return `$${(Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2)}`;
}

function formatTonnage(value: number): string {
    return String(Math.round((value + Number.EPSILON) * 100) / 100);
}

function formatTicketDate(value: Date): string {
    return new Date(value).toLocaleDateString("en-US", {timeZone: "UTC"});
}

const LoadTypeGroupRow = ({
    group,
    showSource,
}: {
    group: ReturnType<typeof groupReportRowsByLoadType<ReportRow>>[number];
    showSource: boolean;
}) => {
    const [open, setOpen] = useState(false);
    const [page, setPage] = useState(0);
    const pagedRows = group.rows.slice(page * TICKETS_PER_GROUP_PAGE, (page + 1) * TICKETS_PER_GROUP_PAGE);
    const colCount = showSource ? 8 : 7;

    return (
        <>
            <TableRow sx={{backgroundColor: "#f5f5f5"}}>
                <TableCell padding="none" sx={{width: 48}}>
                    <IconButton
                        aria-label={open ? `Collapse ${group.loadType}` : `Expand ${group.loadType}`}
                        size="small"
                        onClick={() => setOpen((prev) => !prev)}
                    >
                        {open ? <KeyboardArrowUpIcon /> : <KeyboardArrowDownIcon />}
                    </IconButton>
                </TableCell>
                <TableCell>{group.loadType}</TableCell>
                <TableCell align="right">{group.totalLoads}</TableCell>
                <TableCell align="right">{formatTonnage(group.totalTonnage)}</TableCell>
                <TableCell align="right">{formatCurrency(group.totalAmount)}</TableCell>
            </TableRow>
            <TableRow>
                <TableCell style={{paddingBottom: 0, paddingTop: 0}} colSpan={5}>
                    <Collapse in={open} timeout="auto" unmountOnExit>
                        <Box sx={{margin: 1}}>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        <TableCell>Date</TableCell>
                                        <TableCell>Ticket #</TableCell>
                                        {showSource ? <TableCell>Source</TableCell> : null}
                                        <TableCell align="right">Tonnage</TableCell>
                                        <TableCell align="right">Rate</TableCell>
                                        <TableCell align="right">Amount</TableCell>
                                        <TableCell>Customer</TableCell>
                                        <TableCell>To / Delivery</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {pagedRows.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={colCount}>No tickets in this load type.</TableCell>
                                        </TableRow>
                                    ) : (
                                        pagedRows.map((row) => (
                                            <TableRow key={row.ID}>
                                                <TableCell>{formatTicketDate(row.StartDate)}</TableCell>
                                                <TableCell>{row.TicketNumber}</TableCell>
                                                {showSource ? <TableCell>{row.Source ?? ""}</TableCell> : null}
                                                <TableCell align="right">{formatTonnage(row.Weight)}</TableCell>
                                                <TableCell align="right">{formatCurrency(row.TotalRate)}</TableCell>
                                                <TableCell align="right">{formatCurrency(row.TotalAmount)}</TableCell>
                                                <TableCell>{row.Customer}</TableCell>
                                                <TableCell>{row.DeliveryLocation}</TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                            {group.rows.length > TICKETS_PER_GROUP_PAGE ? (
                                <TablePagination
                                    component="div"
                                    rowsPerPageOptions={[TICKETS_PER_GROUP_PAGE]}
                                    count={group.rows.length}
                                    rowsPerPage={TICKETS_PER_GROUP_PAGE}
                                    page={page}
                                    onPageChange={(_event, nextPage) => setPage(nextPage)}
                                />
                            ) : null}
                        </Box>
                    </Collapse>
                </TableCell>
            </TableRow>
        </>
    );
};

const AuditReportPage = ({mode}: {mode: Mode}) => {
    const {active: cutoverActive} = useSourcesCutover();
    const now = useMemo(() => new Date(), []);
    const defaultRange = getMonthRange(now);
    const [entityId, setEntityId] = useState(0);
    const [startDate, setStartDate] = useState(formatDateInput(defaultRange.start));
    const [endDate, setEndDate] = useState(formatDateInput(defaultRange.end));
    const [shouldRun, setShouldRun] = useState(false);
    const [report, setReport] = useState<ReportPayload | null>(null);

    const queryKey = mode === "source"
        ? ["reports.sourceAudit", {sourceId: entityId, startDate: new Date(startDate), endDate: new Date(endDate)}]
        : ["reports.customerAudit", {customerId: entityId, startDate: new Date(startDate), endDate: new Date(endDate)}];

    const {isFetching, data} = trpc.useQuery(queryKey as any, {
        enabled: shouldRun && entityId > 0,
        refetchOnWindowFocus: false,
        onSuccess(data) {
            setReport(data as ReportPayload);
            setShouldRun(false);
        },
        onError(error) {
            toast(error.message, {autoClose: 3000, type: "error"});
            setShouldRun(false);
        },
    });
    const shownReport = report ?? (data as ReportPayload | undefined) ?? null;

    const runReport = () => {
        if (!entityId) {
            toast(`Please select a ${mode} first.`, {autoClose: 2000, type: "warning"});
            return;
        }
        if (!startDate || !endDate) {
            toast("Please provide both start and end dates.", {autoClose: 2000, type: "warning"});
            return;
        }
        setShouldRun(true);
    };

    const applyPreset = (preset: "month" | "quarter" | "year") => {
        const base = new Date();
        const range = preset === "month" ? getMonthRange(base) : preset === "quarter" ? getQuarterRange(base) : getYearRange(base);
        setStartDate(formatDateInput(range.start));
        setEndDate(formatDateInput(range.end));
    };

    const downloadPdf = () => {
        if (!shownReport) {
            toast("Run a report first.", {autoClose: 2000, type: "warning"});
            return;
        }
        const name = mode === "source" ? shownReport.source?.Name : shownReport.customer?.Name;
        toast("Generating PDF...", {autoClose: 2000, type: "info"});
        const element = document.createElement("a");
        element.href =
            mode === "source"
                ? `/api/getPDF/report/${entityId}|${encodeURIComponent(startDate)}|${encodeURIComponent(endDate)}`
                : `/api/getPDF/reportCustomer/${entityId}|${encodeURIComponent(startDate)}|${encodeURIComponent(endDate)}`;
        element.download = `${mode}-report-${(name ?? "unknown").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${startDate}-to-${endDate}.pdf`;
        document.body.appendChild(element);
        element.click();
        document.body.removeChild(element);
    };

    const groups = useMemo(
        () =>
            groupReportRowsByLoadType(
                shownReport?.rows ?? [],
                shownReport?.summary.byLoadType.map((row) => row.loadType),
            ),
        [shownReport],
    );

    const entityName = mode === "source" ? shownReport?.source?.Name : shownReport?.customer?.Name;
    const entityLabel = mode === "source" ? "Source" : "Customer";
    const autoLabel = mode === "source" ? "Source" : "Customer";
    const autoQuery = mode === "source" ? "sources" : "customers";
    const autoOptionLabel = mode === "source" ? "Name" : "Name+|+Street+,+City";
    const showSource = mode === "customer";

    if (!cutoverActive) {
        return (
            <Box>
                <Typography variant="h5" sx={{mb: 1}}>Reports</Typography>
                <Typography variant="body1" color="text.secondary">
                    Reports are not available until the Sources cutover on Aug 2, 2026.
                </Typography>
            </Box>
        );
    }

    return (
        <Box>
            <Typography variant="h5" sx={{mb: 1}}>Reports</Typography>
            <Typography variant="body2" color="text.secondary" sx={{mb: 2}}>
                Audit by {mode} over a calendar month, quarter, year, or custom date range.
            </Typography>
            <Grid2 container spacing={2} sx={{mb: 2}}>
                <Grid2 xs={12} md={4}>
                    <BasicAutocomplete
                        label={autoLabel}
                        optionLabel={autoOptionLabel}
                        optionValue="ID"
                        searchQuery={autoQuery}
                        defaultValue={null}
                        onSelect={(value: number) => setEntityId(value)}
                    />
                </Grid2>
                <Grid2 xs={12} md={2}>
                    <TextField label="Start Date" type="date" size="small" fullWidth InputLabelProps={{shrink: true}} value={startDate} onChange={(e) => setStartDate(e.currentTarget.value)} />
                </Grid2>
                <Grid2 xs={12} md={2}>
                    <TextField label="End Date" type="date" size="small" fullWidth InputLabelProps={{shrink: true}} value={endDate} onChange={(e) => setEndDate(e.currentTarget.value)} />
                </Grid2>
                <Grid2 xs={12} md={4} sx={{display: "flex", gap: 1, flexWrap: "wrap"}}>
                    <Button variant="outlined" onClick={() => applyPreset("month")}>Month</Button>
                    <Button variant="outlined" onClick={() => applyPreset("quarter")}>Quarter</Button>
                    <Button variant="outlined" onClick={() => applyPreset("year")}>Year</Button>
                    <Button variant="contained" onClick={runReport} disabled={isFetching}>
                        {isFetching ? "Running..." : "Run Report"}
                    </Button>
                    <Button variant="outlined" onClick={downloadPdf} disabled={!shownReport || isFetching}>Download PDF</Button>
                </Grid2>
            </Grid2>

            <Box sx={{position: "relative", minHeight: isFetching && !shownReport ? 160 : undefined}}>
                {isFetching ? (
                    <Box
                        sx={{
                            position: shownReport ? "absolute" : "relative",
                            inset: shownReport ? 0 : undefined,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 1,
                            py: shownReport ? 0 : 6,
                            zIndex: 1,
                            pointerEvents: "none",
                            bgcolor: shownReport ? "rgba(255,255,255,0.65)" : "transparent",
                        }}
                    >
                        <CircularProgress size={28} aria-label="Loading report" />
                        <Typography variant="body2">Loading report...</Typography>
                    </Box>
                ) : null}

                {shownReport ? (
                    <>
                        <Typography variant="h6" sx={{mb: 1}}>{entityLabel}: {entityName ?? "Unknown"}</Typography>
                        <Grid2 container spacing={2}>
                            <Grid2 xs={12} md={4}><Box sx={{p: 2, border: "1px solid #ddd", borderRadius: 1}}><Typography variant="subtitle2">Total Loads</Typography><Typography variant="h6">{shownReport.summary.totalLoads}</Typography></Box></Grid2>
                            <Grid2 xs={12} md={4}><Box sx={{p: 2, border: "1px solid #ddd", borderRadius: 1}}><Typography variant="subtitle2">Total Tonnage</Typography><Typography variant="h6">{formatTonnage(shownReport.summary.totalTonnage)}</Typography></Box></Grid2>
                            <Grid2 xs={12} md={4}><Box sx={{p: 2, border: "1px solid #ddd", borderRadius: 1}}><Typography variant="subtitle2">Total Amount</Typography><Typography variant="h6">{formatCurrency(shownReport.summary.totalAmount)}</Typography></Box></Grid2>
                        </Grid2>
                        <Divider sx={{my: 2}} />
                        <Typography variant="h6" sx={{mb: 1}}>Loads by type</Typography>
                        <Typography variant="body2" color="text.secondary" sx={{mb: 1}}>
                            Expand a load type to see tickets. Only the open group is rendered, 10 tickets at a time.
                        </Typography>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell />
                                    <TableCell>Load Type</TableCell>
                                    <TableCell align="right">Loads</TableCell>
                                    <TableCell align="right">Tonnage</TableCell>
                                    <TableCell align="right">Amount</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {groups.length === 0 ? (
                                    <TableRow><TableCell colSpan={5}>No rows found for this filter.</TableCell></TableRow>
                                ) : (
                                    groups.map((group) => (
                                        <LoadTypeGroupRow key={group.loadType} group={group} showSource={showSource} />
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </>
                ) : !isFetching ? (
                    <Typography variant="body2" color="text.secondary">Run a report to view totals and detailed load rows.</Typography>
                ) : null}
            </Box>
        </Box>
    );
};

export default AuditReportPage;
