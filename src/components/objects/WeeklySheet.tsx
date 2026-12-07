import ExpandMore from "@mui/icons-material/ExpandMore";
import ChevronRight from "@mui/icons-material/ChevronRight";
import DoneIcon from '@mui/icons-material/Done';
import UndoIcon from '@mui/icons-material/Undo';
import Button from "@mui/material/Button";
import Grid2 from "@mui/material/Unstable_Grid2";
import moment from "moment";
import React, {useEffect, useState} from "react";
import TextField from "@mui/material/TextField";
import {toast} from "react-toastify";
import {z} from "zod";

import {
    LoadsModel,
    DriversModel,
    JobsModel,
    TrucksModel,
    LoadTypesModel, DeliveryLocationsModel,
    InvoicesModel, WeekliesModel,
} from "../../../prisma/zod";
import type {DailySheetJob} from "./DailySheet";
import Tooltip from '@mui/material/Tooltip';
import {confirmDestructive, confirmProceed} from "../../utils/appConfirm";
import {buildCloseWeeklyMessage, buildReopenWeeklyMessage} from "../../utils/workflowUndo";
import {formatMaterial} from "../../utils/formatMaterial";
import {trpc} from "../../utils/trpc";
import {calendarNavButtonSx, sheetUndoButtonSx} from "../../theme/muiShared";
import NextLink from "next/link";
import {formatDriverDisplayName} from "../../utils/entityDisplay";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import CloseIcon from "@mui/icons-material/Close";
import DeleteIcon from "@mui/icons-material/Delete";
import PayStub from "./PayStub";
import Modal from "@mui/material/Modal";
import BasicAutocomplete from "../../elements/Autocomplete";

type DeliveryLocation = z.infer<typeof DeliveryLocationsModel>;

type LoadType = z.infer<typeof LoadTypesModel>;

type Weekly = z.infer<typeof WeekliesModel>;

export interface CustomerSheet extends Weekly {
    Customers: {ID: number; Name: string},
    Jobs: DailySheetJob[],
    DeliveryLocations: {ID: number; Description: string},
    LoadTypes: {ID: number; Description: string},
}

// const printDailySheet = trpc.useMutation("dailies.postPrinted", {
//     async onSuccess() {
//         toast("Successfully Generated!", { autoClose: 2000, type: "success" });
//     },
// });

const WeeklySheet = ({
                         weekly,
                         week,
                         forceExpand,
                         initialExpand = null,
                         forceRefresh = null,
                     }: { weekly: CustomerSheet, week: string, forceExpand: boolean, initialExpand: any, forceRefresh: any }) => {
    const [isOpen, setIsOpen] = useState(forceExpand);
    const [openWeeklyModal, setOpenWeeklyModal] = useState(false)

    const [weeklyCustomer, setWeeklyCustomer] = useState(weekly.CustomerID)
    const [weeklyLoadType, setWeeklyLoadType] = useState(weekly.LoadTypeID)
    const [weeklyDeliveryLocation, setWeeklyDeliveryLocation] = useState(weekly.DeliveryLocationID)

    const updateWeekly = trpc.useMutation("weeklies.post", {
        async onSuccess(data) {
            toast("Successfully Paid!", {autoClose: 2000, type: "success"});
            setOpenWeeklyModal(false);
            if (typeof(forceRefresh) === 'function') {
                forceRefresh(true);
            }
        },
    });

    useEffect(() => {
        setIsOpen(initialExpand || forceExpand)
    }, [forceExpand, initialExpand])

    const [sheet, setSheet] = useState<CustomerSheet>(weekly);
    const [pdfWeeklyBusy, setPdfWeeklyBusy] = useState(false);

    return (
        <div style={{padding: 5}}>
            <Grid2 container columnSpacing={2}>
                <Grid2 xs={"auto"}>
                    <Button
                        variant="text"
                        type={"button"}
                        size="small"
                        sx={calendarNavButtonSx}
                        color="inherit"
                        onClick={() => {
                            setIsOpen(!isOpen);
                        }}
                    >
                        {isOpen || initialExpand ? (
                            <ExpandMore sx={{fontSize: 30}}/>
                        ) : (
                            <ChevronRight sx={{fontSize: 30}}/>
                        )}
                    </Button>
                </Grid2>
                <Grid2 xs={"auto"} sx={{display: "flex"}}>
                    <b style={{fontSize: 18, marginLeft: 3}}>
                        {sheet.Customers.Name} | {sheet.LoadTypes.Description} | {sheet.DeliveryLocations.Description}
                    </b>
                </Grid2>
                <Grid2 xs={true}></Grid2>
                {sheet.LastPrinted && <Grid2 xs={"auto"} sx={{display: 'grid', alignItems: 'center'}}>
                    Last Printed: {moment(sheet.LastPrinted).format('MM/DD h:mm A')}
                </Grid2>}
                <Grid2 xs={"auto"} sx={{paddingRight: 2}}>
                    <Button
                        variant="contained"
                        color="warning"
                        onClick={() => {
                            const needsCascadeConfirm =
                                sheet.Revenue !== null || sheet.InvoiceID != null;
                            confirmProceed({
                                title: "Confirm Weekly Edit",
                                message:
                                    "Editing this Weekly will apply the changes to ALL associated Loads, Jobs, and Dailies. If you need to change only SOME Loads, Jobs, or Dailies please edit the Loads individually. Are you sure you want to change ALL loads for ALL drivers?",
                                confirmLabel: "Yes",
                                cancelLabel: "No",
                                onConfirm: () => {
                                    if (needsCascadeConfirm) {
                                        confirmProceed({
                                            title: "Closed or invoiced weekly",
                                            message:
                                                "This weekly is closed or invoiced. Cascading will change all attached loads and jobs. Continue?",
                                            confirmLabel: "Yes",
                                            cancelLabel: "No",
                                            onConfirm: () => setOpenWeeklyModal(true),
                                        });
                                    } else {
                                        setOpenWeeklyModal(true);
                                    }
                                },
                            });
                        }}
                    >
                        Edit Weekly
                    </Button>
                </Grid2>
                <Grid2 xs={"auto"} sx={{paddingRight: 2}}>
                    <Button
                        variant="contained"
                        color="warning"
                        disabled={pdfWeeklyBusy}
                        onClick={() => {
                            if (pdfWeeklyBusy) return;
                            setPdfWeeklyBusy(true);
                            window.setTimeout(() => setPdfWeeklyBusy(false), 2000);
                            toast("Generating PDF...", {autoClose: 2000, type: "info"});
                            const element = document.createElement("a");
                            element.href = `/api/getPDF/weekly/${sheet.ID}|${week}`;
                            element.download = "weekly-download.pdf";
                            document.body.appendChild(element);
                            element.click();
                            document.body.removeChild(element);
                            setSheet({...sheet, LastPrinted: new Date});
                        }}
                    >
                        Print Week
                    </Button>
                </Grid2>
                {sheet.InvoiceID && <Grid2 xs={"auto"} sx={{paddingRight: 2}}>
                    <NextLink
                        href={`invoices/${sheet.InvoiceID}`}
                        passHref
                    >
                        <a target={"_blank"}>
                            <Button color="primary" variant="contained">
                                To Invoice
                            </Button>
                        </a>
                    </NextLink>
                </Grid2>}
            </Grid2>
            <div
                style={{
                    overflow: "hidden",
                    height: isOpen ? "auto" : 0,
                    paddingBottom: 10,
                }} className={'weekly-sheets-container-' + sheet.ID}
            >
                <Sheet weekly={sheet} key={"sheet-" + sheet.ID} week={week}/>
            </div>

            <Modal
                open={openWeeklyModal}
                onClose={async () => {
                    setOpenWeeklyModal(false)
                }}
            >
                <Box
                    sx={{
                        position: 'absolute',
                        top: '50%',
                        left: '50%',
                        transform: 'translate(-50%, -50%)',
                        width: '75rem',
                        bgcolor: 'background.paper',
                        boxShadow: 24,
                        borderRadius: 2,
                        p: 2,
                        display: 'flex',
                        flexDirection: 'column',
                        overflow: 'hidden',
                        '&::-webkit-scrollbar': {display: 'none'},
                        scrollbarWidth: 'none',
                    }}
                >
                    {/* Modal Header */}
                    <Box
                        sx={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            borderBottom: '1px solid #e0e0e0',
                        }}
                    >
                        <Typography variant="h6" id="weekly-modal-title">
                            Weekly Edit
                        </Typography>
                    </Box>

                    {/* Modal Content */}
                    <Box
                        sx={{
                            flex: 1,
                            overflowX: 'hidden', // Ensure content never scrolls
                            overflowY: 'scroll',
                            padding: '10px'
                        }}
                    >
                        <div style={{display: "flex", flexDirection: "column"}}>
                            <div style={{width: "100%", paddingBottom: 5}}>
                                <BasicAutocomplete
                                    optionLabel={"Name+|+Street+,+City"}
                                    optionValue={"ID"}
                                    searchQuery={"customers"}
                                    label={"Customer"}
                                    defaultValue={weeklyCustomer}
                                    onSelect={(customer: any) => {
                                        setWeeklyCustomer(customer);
                                    }}
                                />
                            </div>
                            <div
                                style={{
                                    display: "flex",
                                    flexDirection: "row",
                                    justifyContent: "space-between",
                                    paddingBottom: 5,
                                }}
                            >
                                <div style={{width: "48%"}}>
                                    <BasicAutocomplete
                                        optionLabel={"Description"}
                                        optionValue={"ID"}
                                        searchQuery={"loadtypes"}
                                        label={"Load Type"}
                                        defaultValue={weeklyLoadType}
                                        onSelect={(loadType: any) => {
                                            setWeeklyLoadType(loadType);
                                        }}
                                    />
                                </div>
                                <div style={{width: "48%"}}>
                                    <BasicAutocomplete
                                        optionLabel={"Description"}
                                        optionValue={"ID"}
                                        searchQuery={"deliverylocations"}
                                        label={"Delivery Location"}
                                        defaultValue={weeklyDeliveryLocation}
                                        onSelect={(deliveryLocation: any) => {
                                            setWeeklyDeliveryLocation(deliveryLocation);
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                    </Box>

                    <Box sx={{mt: 2, justifyContent: 'space-between', display: "flex"}}>
                        <Button
                            variant="contained"
                            color="success"
                            disabled={updateWeekly.isLoading}
                            onClick={async () => {
                                const changed = JSON.parse(JSON.stringify(sheet));
                                changed.DeliveryLocationID =
                                    weeklyDeliveryLocation === 0 ? sheet.DeliveryLocationID : weeklyDeliveryLocation;
                                changed.LoadTypeID =
                                    weeklyLoadType === 0 ? sheet.LoadTypeID : weeklyLoadType;
                                changed.CustomerID =
                                    weeklyCustomer === 0 ? sheet.CustomerID : weeklyCustomer;
                                const cascadeLocked =
                                    sheet.Revenue !== null || sheet.InvoiceID != null;
                                await updateWeekly.mutateAsync({
                                    ...changed,
                                    ...(cascadeLocked ? {confirmCascade: true} : {}),
                                });
                            }}
                        >
                            Confirm Edit
                        </Button>

                        <Button
                            variant="contained"
                            color="secondary"
                            onClick={async () => {
                                setWeeklyDeliveryLocation(weekly.DeliveryLocationID)
                                setWeeklyCustomer(weekly.CustomerID)
                                setWeeklyLoadType(weekly.LoadTypeID)
                                setOpenWeeklyModal(false)
                            }}
                        >
                            Cancel
                        </Button>
                    </Box>
                </Box>
            </Modal>
        </div>
    );
};

export default WeeklySheet;

const Sheet = ({weekly, week}: { weekly: CustomerSheet, week: string }) => {
    const [sheetState, setSheetState] = useState<CustomerSheet>(weekly);

    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    const sums: any = {};

    weekly.Jobs.map((job) => {
        for (let i = 0; i < 7; i++) {
            sums[moment(week).add(i, "days").format("MM/DD")] = sums[moment(week).add(i, "days").format("MM/DD")] ?? 0
            sums[moment(week).add(i, "days").format("MM/DD")] += (job.Loads ?? []).filter((item) => moment.utc(item.StartDate, "YYYY-MM-DD").format("MM/DD") === moment(week).add(i, "days").format("MM/DD")).reduce((acc, obj) => {
                return acc + (obj.Hours ? obj.Hours : obj.Weight ? obj.Weight : 0)
            }, 0)
        }
    })

    const [sumsState, setSumsState] = useState(sums);

    return (
        <div key={"sheet-" + weekly.ID + '|' + weekly.DeliveryLocationID} style={{paddingBottom: 10}}>

            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                paddingTop: 15,
                paddingLeft: 5,
                paddingRight: 5
            }}>
                <b style={{fontSize: 22}}>Material Delivered - {formatMaterial({description: weekly.LoadTypes?.Description, source: (weekly as {Sources?: {Name?: string; ShortName?: string}}).Sources})}</b>
                <b style={{fontSize: 22}}>Job Site - {weekly.DeliveryLocations?.Description}</b>
            </div>

            <HeaderRow week={week} weekly={sheetState} setSheetState={setSheetState}/>
            {sheetState.Jobs.map((job, index) => {
                return (
                    <span key={'sheet-container' + job.ID}>

                        <Job job={job} index={index} week={week}
                             key={"job-" + job.ID}/>

                        {index === sheetState.Jobs.length - 1 &&
                            <TotalsRow weekly={sheetState} setSheetState={setSheetState} index={index} sums={sums}
                                       key={"totalrow-" + job.ID}
                                       week={week} job={job} forceRefresh={forceRefresh}/>}

                    </span>
                )
            })}
        </div>
    );
}

const TotalsRow = ({
                       index,
                       weekly,
                       sums,
                       week,
                       job,
                       setSheetState,
                       forceRefresh,
                   }: {
    index: number,
    weekly: CustomerSheet,
    sums: any[],
    week: string,
    job: DailySheetJob,
    setSheetState: any,
    forceRefresh: any,
}) => {
    const loads = job.Loads ?? [];
    const [isInvoiced, setIsInvoiced] = useState(loads[0]?.Invoiced);
    const [isPaid, setIsPaid] = useState(loads[0]?.Invoices?.Paid)
    const [isClosed, setIsClosed] = useState(weekly.Revenue !== null);
    const revenuesLocked = isClosed || Boolean(weekly.InvoiceID);
    const weightSum = Object.keys(sums).reduce((acc, obj) => {
        //eslint-disable-next-line @typescript-eslint/ban-ts-comment
        //@ts-ignore
        return acc + sums[obj]
    }, 0);

    const postWeeklyClosed = trpc.useMutation("weeklies.postClosed", {
        async onSuccess() {
            toast("Success!", {autoClose: 2000, type: "success"});
        },
        async onError(error) {
            toast(error.message, {autoClose: 10000, type: "error"});
        },
    });

    const postWeeklyReopen = trpc.useMutation("weeklies.postReopen", {
        async onSuccess() {
            toast("Weekly reopened.", {autoClose: 2000, type: "success"});
        },
        async onError(error) {
            toast(error.message, {autoClose: 10000, type: "error"});
        },
    });

    const deleteUninvoicedWeekly = trpc.useMutation("weeklies.deleteUninvoiced", {
        async onSuccess() {
            toast("Weekly removed.", {autoClose: 2000, type: "success"});
            if (typeof forceRefresh === "function") {
                forceRefresh(true);
            }
        },
        async onError(error) {
            toast(error.message, {autoClose: 10000, type: "error"});
        },
    });

    return (
        <Grid2
            container
            rowSpacing={2}
            sx={{
                border: "1px solid black",
                marginTop: 1,
                backgroundColor: weekly.InvoiceID ? "#88ff83" : isClosed ? "#8991ff" : "#bababa",
            }}
        >
            <b style={{width: 70, display: 'grid', alignItems: 'center', justifyItems: 'center'}}>
                <Tooltip
                    title={
                        weekly.InvoiceID
                            ? "This weekly is invoiced. Delete the invoice first to reopen it."
                            : isClosed
                              ? "Reopen this weekly so matching loads can join it again."
                              : "Save the revenue for this weekly (close it)."
                    }>
                    <span>
                        <Button
                            variant="contained"
                            aria-label={
                                weekly.InvoiceID
                                    ? "Weekly is invoiced"
                                    : isClosed
                                      ? "Reopen weekly"
                                      : "Close weekly"
                            }
                            sx={
                                weekly.InvoiceID
                                    ? {
                                        minWidth: 30,
                                        minHeight: 30,
                                        maxWidth: 30,
                                        maxHeight: 30,
                                        bgcolor: "success.dark",
                                        color: "common.white",
                                        "&:hover": {bgcolor: "success.main"},
                                    }
                                    : isClosed
                                      ? sheetUndoButtonSx
                                      : {
                                        minWidth: 30,
                                        minHeight: 30,
                                        maxWidth: 30,
                                        maxHeight: 30,
                                        bgcolor: "info.main",
                                        color: "common.white",
                                        "&:hover": {bgcolor: "info.dark"},
                                      }
                            }
                            disabled={
                                Boolean(weekly.InvoiceID) ||
                                postWeeklyClosed.isLoading ||
                                postWeeklyReopen.isLoading
                            }
                            onClick={() => {
                                if (isClosed) {
                                    confirmDestructive({
                                        title: "Reopen weekly",
                                        message: buildReopenWeeklyMessage(),
                                        confirmLabel: "Reopen",
                                        onConfirm: async () => {
                                            try {
                                                const data = await postWeeklyReopen.mutateAsync({ID: weekly.ID});
                                                setSheetState((prevState: any) => ({
                                                    ...prevState,
                                                    ...data,
                                                }));
                                                setIsClosed(false);
                                            } catch {
                                                // onError toast already shown
                                            }
                                        },
                                    });
                                    return;
                                }
                                confirmDestructive({
                                    title: "Close weekly",
                                    message: buildCloseWeeklyMessage(),
                                    confirmLabel: "Yes",
                                    cancelLabel: "No",
                                    onConfirm: async () => {
                                        try {
                                            const data = await postWeeklyClosed.mutateAsync({
                                                ...weekly,
                                                Revenue: weekly.Revenue
                                                    ? parseFloat(weekly.Revenue.toString())
                                                    : Math.round(
                                                          weightSum *
                                                              (weekly.CompanyRate ? weekly.CompanyRate : 0) *
                                                              100,
                                                      ) / 100,
                                                TotalWeight: Math.round(weightSum * 100) / 100,
                                            });
                                            setSheetState((prevState: any) => ({
                                                ...prevState,
                                                ...data,
                                            }));
                                            setIsClosed(true);
                                        } catch {
                                            // onError toast already shown
                                        }
                                    },
                                });
                            }}
                        >
                        {isClosed ? <UndoIcon fontSize="small"/> : <DoneIcon/>}
                    </Button>
                    </span>
                </Tooltip>
                {!weekly.InvoiceID && !isClosed ? (
                    <Tooltip title="Remove this uninvoiced weekly. This cannot be undone if it has no remaining loads.">
                        <span>
                            <Button
                                variant="contained"
                                aria-label="Delete uninvoiced weekly"
                                color="error"
                                sx={{
                                    minWidth: 30,
                                    minHeight: 30,
                                    maxWidth: 30,
                                    maxHeight: 30,
                                    mt: 0.5,
                                }}
                                disabled={deleteUninvoicedWeekly.isLoading}
                                onClick={() => {
                                    confirmDestructive({
                                        title: "Delete weekly",
                                        message: "This permanently deletes this uninvoiced weekly. It cannot be undone. Weeklies with loads, invoices, or closed revenue cannot be deleted.",
                                        confirmLabel: "Delete",
                                        onConfirm: async () => {
                                            try {
                                                await deleteUninvoicedWeekly.mutateAsync({ID: weekly.ID});
                                            } catch {
                                                // onError toast already shown
                                            }
                                        },
                                    });
                                }}
                            >
                                <DeleteIcon fontSize="small"/>
                            </Button>
                        </span>
                    </Tooltip>
                ) : null}
            </b>
            <Grid2
                sx={{
                    textAlign: "center",
                    borderRight: "2px solid black",
                    borderLeft: "2px solid black",
                }}
                xs={2}
            >
                <b style={{fontSize: 21}}></b>
            </Grid2>

            {["MON", "TUE", "WED", "THUR", "FRI", "SAT", "SUN"].map((day, index) =>

                <Grid2
                    sx={{textAlign: "center", borderRight: "2px solid black"}}
                    xs={true}
                    key={'day-totals-' + day}
                >

                    {/*                    eslint-disable-next-line @typescript-eslint/ban-ts-comment*/}
                    {/*@ts-ignore*/}
                    <b style={{fontSize: 17}}>{(Math.round(sums[moment(week).add(index, "days").format("MM/DD")] * 100) / 100)}</b>

                </Grid2>
            )}

            <Grid2
                sx={{textAlign: "center", borderRight: "2px solid black"}}
                xs={true}
            >


                <b style={{fontSize: 17}}>{weekly.TotalWeight ?? (Math.round(weightSum * 100) / 100)}</b>


            </Grid2>

            <Grid2
                sx={{textAlign: "center", borderRight: "2px solid black"}}
                xs={true}
            >
                <TextField
                    variant={'standard'}
                    disabled={revenuesLocked}
                    sx={{paddingLeft: 1, fontWeight: 'bolder'}}
                    value={weekly.Revenue !== null ? weekly.Revenue : (Math.round(weightSum * (weekly.CompanyRate ? weekly.CompanyRate : 0) * 100) / 100)}
                    onChange={(e) => {
                        if (revenuesLocked) {
                            return;
                        }
                        let value = 0;
                        if (e.currentTarget?.value) {
                            const str = e.currentTarget.value.replace(/[^0-9.]/g, '')
                            if (str.indexOf('.') === str.length - 1 || str.indexOf('0') === str.length - 1) {
                                // eslint-disable-next-line @typescript-eslint/ban-ts-comment
                                // @ts-ignore
                                value = str;
                            } else {
                                value = parseFloat(str)
                            }
                        } else {
                            value = 0;
                        }
                        setSheetState((prevState: any) => ({
                            ...prevState,
                            Revenue: value,
                        }));
                    }}
                />
            </Grid2>
        </Grid2>
    )
}

const Job = ({
                 job,
                 index,
                 week,

             }: { job: DailySheetJob, index: number, week: string }) => {
    const loads = job.Loads ?? [];
    if (!loads[0]) {
        return null;
    }
    return (
        <Grid2
            container
            rowSpacing={2}
            sx={{border: "1px solid black", marginTop: 1}}
        >
            <b style={{
                marginLeft: 5,
                paddingRight: 5,
                width: 65,
                fontSize: 16
            }}>{loads[0].Trucks?.Notes ? loads[0].Trucks?.Notes.split('#').length > 1 ? loads[0].Trucks?.Notes.split('#')[1] : 'N/A' : 'N/A'}</b>
            <Grid2
                sx={{
                    textAlign: "center",
                    borderRight: "2px solid black",
                    borderLeft: "2px solid black",
                }}
                xs={2}
            >
                <b style={{fontSize: 17}}>{formatDriverDisplayName(job.Drivers)}</b>
            </Grid2>

            {["MON", "TUE", "WED", "THUR", "FRI", "SAT", "SUN"].map((day, index) =>
                <Grid2
                    sx={{textAlign: "center", borderRight: "2px solid black"}}
                    xs={true}
                    key={'day-data-' + day}
                >

                    {/*                    eslint-disable-next-line @typescript-eslint/ban-ts-comment*/}
                    {/*@ts-ignore*/}
                    <b style={{fontSize: 17}}>{(Math.round(loads.filter((item) => moment.utc(item.StartDate, "YYYY-MM-DD").format("MM/DD") === moment(week).add(index, "days").format("MM/DD")).reduce((acc, obj) => {
                        return acc + (obj.Hours ? obj.Hours : obj.Weight ? obj.Weight : 0)
                    }, 0) * 100) / 100)}</b>

                </Grid2>
            )}

            <Grid2
                sx={{textAlign: "center", borderRight: "2px solid black"}}
                xs={true}
            >

                <b style={{fontSize: 17}}>{(Math.round(loads.reduce((acc, obj) => {
                    return acc + (obj.Hours ? obj.Hours : obj.Weight ? obj.Weight : 0)
                }, 0) * 100) / 100)}</b>

            </Grid2>

            <Grid2
                sx={{textAlign: "center", borderRight: "2px solid black"}}
                xs={true}
            >

                <b style={{fontSize: 17}}>{/*textfield for rate?*/}</b>

            </Grid2>
        </Grid2>
    );
}

const HeaderRow = ({week, weekly, setSheetState}: { week: string, weekly: CustomerSheet, setSheetState: any }) => {
    return (
        <Grid2
            container
            rowSpacing={2}
            sx={{border: "1px solid black", marginTop: 1}}
        >
            <b style={{marginLeft: 5, paddingRight: 5, width: 65, fontSize: 16}}>TRK #</b>
            <Grid2
                sx={{
                    textAlign: "center",
                    borderRight: "2px solid black",
                    borderLeft: "2px solid black",
                    padding: 0
                }}
                xs={2}
            >
                <b style={{fontSize: 21}}>Driver</b>
            </Grid2>

            {["MON", "TUE", "WED", "THUR", "FRI", "SAT", "SUN"].map((day, index) =>
                <Grid2
                    sx={{textAlign: "center", borderRight: "2px solid black", padding: 0}}
                    xs={true}
                    key={"day-" + day}
                >
                    <Grid2 sx={{textAlign: "center", display: 'grid'}} container>
                        <Grid2 xs={12} sx={{padding: 0, borderBottom: 2}}>
                            <b style={{fontSize: 17}}>{day}</b>
                        </Grid2>
                        <Grid2 xs={12} sx={{padding: 0}}>
                            <b style={{fontSize: 17}}>{moment(week).add(index, "days").format("MM/DD")}</b>
                        </Grid2>
                    </Grid2>
                </Grid2>
            )}

            <Grid2
                sx={{textAlign: "center", borderRight: "2px solid black", padding: 0}}
                xs={true}
            >
                <Grid2 sx={{textAlign: "center", display: 'grid'}} container>
                    <Grid2 xs={12} sx={{padding: 0, borderBottom: 2}}>
                        <b style={{fontSize: 17}}>Total</b>
                    </Grid2>
                    <Grid2 xs={12} sx={{padding: 0}}>
                        <b style={{fontSize: 17}}>Weight</b>
                    </Grid2>
                </Grid2>
            </Grid2>

            <Grid2
                sx={{textAlign: "center", borderRight: "2px solid black", padding: 0}}
                xs={true}
            >
                <Grid2 sx={{textAlign: "center", display: 'grid'}} container>
                    <Grid2 xs={12} sx={{padding: 0, borderBottom: 2}}>
                        <b style={{fontSize: 17}}>C. Rate</b>
                    </Grid2>
                    <Grid2 xs={12} sx={{padding: 0}}>
                        <TextField
                            variant={'standard'}
                            sx={{paddingLeft: 1, fontWeight: 'bolder'}}
                            value={weekly.CompanyRate ? weekly.CompanyRate : 0}
                            onChange={(e) => {
                                let value = 0;
                                if (e.currentTarget?.value) {
                                    const str = e.currentTarget.value.replace(/[^0-9.]/g, '')
                                    if (str.indexOf('.') === str.length - 1 || str.indexOf('0') === str.length - 1) {
                                        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
                                        // @ts-ignore
                                        value = str;
                                    } else {
                                        value = parseFloat(str)
                                    }
                                } else {
                                    value = 0;
                                }
                                setSheetState((prevState: any) => ({
                                    ...prevState,
                                    CompanyRate: value,
                                }));
                            }}
                        />
                    </Grid2>
                </Grid2>
            </Grid2>
        </Grid2>
    )
}