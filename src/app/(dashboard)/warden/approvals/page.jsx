"use client";

import React, { useState, useMemo, useEffect } from "react";
import { toast } from "sonner";
import {
  CheckSquare,
  Check,
  X,
  Search,
  FileText,
  Trash2,
  ChevronDown,
  ChevronUp,
  Phone,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";
import { Button } from "@/components/ui/Button.jsx";
import { Input } from "@/components/ui/Input.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { Avatar } from "@/components/ui/Avatar.jsx";
import { StatusChip } from "@/components/ui/StatusChip.jsx";
import { ApprovalHistory } from "@/components/common/ApprovalHistory.jsx";
import { usePasses } from "@/hooks/queries/usePasses.js";
import { usePolicy } from "@/hooks/usePolicy.js";
import { passService } from "@/lib/services/passService.js";
import { letterService } from "@/lib/services/letterService.js";
import { formatDateTime } from "@/lib/utils/format.js";
import { resolveParentContact } from "@/lib/utils/contactResolution.js";
import { cn } from "@/lib/utils/cn.js";
import { WORKFLOW_CONFIG } from "@/config/workflow.js";

export default function WardenApprovalsPage() {
  const { data: passes = [], isLoading, refetch } = usePasses({ pageSize: 500 });
  const { policy } = usePolicy();
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [selectedDept, setSelectedDept] = useState("all");
  const [previewLetter, setPreviewLetter] = useState(null);
  const [rejectingPass, setRejectingPass] = useState(null);
  const [approvingPass, setApprovingPass] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [passToDelete, setPassToDelete] = useState(null);
  const [isDeletingPass, setIsDeletingPass] = useState(false);
  const [expandedPassId, setExpandedPassId] = useState(null);

  const isRejectedLocalFilter = filterType === "rejected_local";

  // Filter pending queues vs rejected local queue
  const targetList = useMemo(() => {
    return isRejectedLocalFilter
      ? passes.filter((p) => {
          const status = (p.status || "").toLowerCase();
          const isHome = (p.type || "").toLowerCase().includes("home") || p.workflowType === "HOME";
          return status === "rejected" && !isHome;
        })
      : passes.filter((p) => {
          const status = (p.status || "").toLowerCase();
          return ["pending", "recommended"].includes(status);
        });
  }, [passes, isRejectedLocalFilter]);

  // Priority sorting: emergency passes first, then newest departure/creation
  const sortedTargetList = useMemo(() => {
    return [...targetList].sort((a, b) => {
      if (a.emergency && !b.emergency) return -1;
      if (!a.emergency && b.emergency) return 1;
      const timeA = new Date(a.departureTime || a.fromTime || a.appliedAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.departureTime || b.fromTime || b.appliedAt || b.createdAt || 0).getTime();
      return timeB - timeA;
    });
  }, [targetList]);

  // Compute category counts for filter tabs
  const counts = useMemo(() => {
    const pendingList = passes.filter((p) => {
      const status = (p.status || "").toLowerCase();
      return ["pending", "recommended"].includes(status);
    });

    const rejectedLocalList = passes.filter((p) => {
      const status = (p.status || "").toLowerCase();
      const isHome = (p.type || "").toLowerCase().includes("home") || p.workflowType === "HOME";
      return status === "rejected" && !isHome;
    });

    return {
      all: pendingList.length,
      local: pendingList.filter((p) => !((p.type || "").toLowerCase().includes("home"))).length,
      home: pendingList.filter((p) => (p.type || "").toLowerCase().includes("home")).length,
      emergency: pendingList.filter((p) => p.emergency || (p.type || "").toLowerCase().includes("emergency")).length,
      rejected_local: rejectedLocalList.length,
    };
  }, [passes]);

  // Filter by search query, department, and category tab
  const filtered = useMemo(() => {
    return sortedTargetList.filter((p) => {
      const term = searchTerm.toLowerCase();
      const matchSearch =
        !term ||
        (p.studentName?.toLowerCase() || "").includes(term) ||
        (p.studentId?.toLowerCase() || "").includes(term) ||
        (p.regNo?.toLowerCase() || "").includes(term) ||
        (p.department?.toLowerCase() || "").includes(term) ||
        (p.passNumber?.toLowerCase() || "").includes(term) ||
        (p.destination?.toLowerCase() || "").includes(term) ||
        (p.reason?.toLowerCase() || "").includes(term);

      const passDept = p.department || p.dept || "";
      const matchDept = selectedDept === "all" || passDept.toUpperCase() === selectedDept.toUpperCase();

      if (isRejectedLocalFilter) return matchSearch && matchDept;

      const matchType =
        filterType === "all" ||
        (filterType === "emergency"
          ? Boolean(p.emergency) || (p.type || "").toLowerCase().includes("emergency")
          : (p.type || "").toLowerCase().includes(filterType.toLowerCase()));

      return matchSearch && matchDept && matchType;
    });
  }, [sortedTargetList, searchTerm, selectedDept, filterType, isRejectedLocalFilter]);

  const handleConfirmDeletePass = async () => {
    if (!passToDelete) return;
    setIsDeletingPass(true);
    try {
      const res = await fetch(`/api/outpass/${encodeURIComponent(passToDelete.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "warden" }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        toast.success(`Rejected Local Outpass #${passToDelete.passNumber || passToDelete.id} deleted successfully.`);
        setPassToDelete(null);
        refetch();
      } else {
        toast.error(json.message || "Failed to delete pass.");
      }
    } catch (e) {
      toast.error("Could not connect to service to delete pass.");
    } finally {
      setIsDeletingPass(false);
    }
  };

  const getWardenEligibility = (pass) => {
    const isHome = (pass?.type || "").toLowerCase().includes("home") || pass?.workflowType === "HOME";
    const status = (pass?.status || "").toLowerCase();
    const hodSt = (pass?.hodApprovalStatus || pass?.hod_approval_status || "PENDING").toUpperCase();
    const wardenSt = (pass?.wardenApprovalStatus || pass?.warden_approval_status || "PENDING").toUpperCase();

    if (hodSt === "APPROVED") {
      return { canAct: false, isFallback: false, statusLabel: "Approved by HOD" };
    }
    if (hodSt === "REJECTED") {
      return { canAct: false, isFallback: false, statusLabel: "Rejected by HOD" };
    }
    if (wardenSt === "APPROVED" || wardenSt === "REJECTED" || !["pending", "recommended"].includes(status)) {
      return { canAct: false, isFallback: false, statusLabel: "Decision Already Recorded" };
    }
    return {
      canAct: true,
      isFallback: isHome,
      statusLabel: "Pending Warden Decision",
    };
  };

  const formatStageBadge = (raw, roleType) => {
    const val = String(raw || "PENDING").toUpperCase();
    if (val === "NOT_REQUIRED") return { text: "Not Required", cls: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700" };
    if (val === "APPROVED") {
      return roleType === "staff"
        ? { text: "Recommended", cls: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800" }
        : { text: "Approved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800" };
    }
    if (val === "NOT_RECOMMENDED" || val === "REJECTED") {
      return roleType === "staff"
        ? { text: "Not Recommended", cls: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800" }
        : { text: "Rejected", cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800" };
    }
    return { text: "Pending", cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800" };
  };

  const handleConfirmApprove = async () => {
    if (!approvingPass || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const id = approvingPass.id;
      const res = await passService.approvePass(id, "Dr. John Xavier (Chief Warden)", "Approved for campus exit");
      if (res.ok) {
        toast.success(`Pass #${id} approved successfully!`);
        setApprovingPass(null);
        setExpandedPassId(null);
        refetch();
      } else if (res.code === "LETTER_REQUIRED") {
        toast.error(res.message, {
          duration: 6000,
          description: "An approved Correspondent special permission letter is required for this extended pass.",
        });
      } else {
        toast.error(res.message || "Failed to approve pass");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenReject = (pass) => {
    setRejectingPass(pass);
    setRejectReason("Application declined after administrative review.");
  };

  const handleConfirmReject = async () => {
    if (!rejectingPass) return;
    setIsSubmitting(true);
    try {
      const res = await passService.rejectPass(
        rejectingPass.id,
        "Dr. John Xavier (Chief Warden)",
        rejectReason || "Application declined"
      );
      if (res.ok) {
        toast.error(`Pass #${rejectingPass.id} rejected.`);
        setRejectingPass(null);
        setExpandedPassId(null);
        refetch();
      } else {
        toast.error(res.message || "Failed to reject pass.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleViewLetter = async (letterId) => {
    const res = await letterService.getById(letterId);
    if (res.ok) {
      setPreviewLetter(res.data);
    } else {
      toast.error("Could not load attached letter.");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Pending Outpass Clearance Queue" />

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="w-full md:w-80">
          <Input
            placeholder="Search student, ID, reg #, pass #, destination..."
            leftIcon={Search}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Department Filter */}
          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-primary shadow-sm"
          >
            <option value="all">All Depts</option>
            {WORKFLOW_CONFIG.departments.map((d) => (
              <option key={d.code} value={d.code}>
                {d.code} - {d.name}
              </option>
            ))}
          </select>

          {/* Category Tabs */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 max-w-full no-scrollbar">
            {[
              { id: "all", label: "All Pending", count: counts.all },
              { id: "local", label: "Local Passes", count: counts.local },
              { id: "home", label: "Home Passes", count: counts.home },
              { id: "emergency", label: "Emergency / Medical", count: counts.emergency },
              { id: "rejected_local", label: "Rejected Local Passes", count: counts.rejected_local },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setFilterType(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize transition flex items-center gap-1.5 flex-none ${
                  filterType === t.id
                    ? "bg-primary text-white shadow-sm"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={cn(
                    "px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono",
                    filterType === t.id
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                  )}
                >
                  {t.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content: Compact Student Application Cards */}
      {isLoading ? (
        <Card className="p-12 text-center text-xs text-slate-400">Loading applications...</Card>
      ) : filtered.length === 0 ? (
        <Card className="p-12 text-center">
          <CheckSquare className="w-10 h-10 text-slate-400 mx-auto mb-2" />
          <h4 className="font-bold text-sm text-text-dark dark:text-white">No outpass applications match criteria.</h4>
          <p className="text-xs text-text-muted dark:text-slate-400 mt-1">
            All student outpasses are verified and clear.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((pass) => {
            const isHome = (pass.type || "").toLowerCase().includes("home") || pass.workflowType === "HOME";
            const parentContact = resolveParentContact(pass);
            const studentMobile = parentContact.studentPhone || pass.studentPhone || "";
            const eligibility = getWardenEligibility(pass);
            const isFallbackEligible = eligibility.isFallback;
            const isBlockedByWorkflow = !eligibility.canAct;
            const isExpanded = expandedPassId === pass.id;
            const staffBadge = formatStageBadge(pass.staffApprovalStatus || pass.staff_approval_status, "staff");
            const hodBadge = formatStageBadge(pass.hodApprovalStatus || pass.hod_approval_status, "hod");

            return (
              <div
                key={pass.id}
                className={cn(
                  "bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm transition space-y-3",
                  pass.emergency && "border-rose-300 dark:border-rose-900 bg-rose-50/20 dark:bg-rose-950/10"
                )}
              >
                {/* A. Default Compact Card */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={pass.photoUrl || pass.studentPhoto || null}
                      name={pass.studentName}
                      size="md"
                      className="w-10 h-10 shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm text-slate-900 dark:text-white tracking-tight truncate">
                          {pass.studentName}
                        </h4>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                          {pass.department || pass.dept} · Year {pass.year || 1}
                        </span>
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border",
                            isHome
                              ? "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800"
                              : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800"
                          )}
                        >
                          {pass.emergency ? "EMERGENCY" : isHome ? "HOME" : "LOCAL"}
                        </span>
                        <StatusChip status={pass.status} className="py-0.5 px-2 text-[10px]" />
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          Reg: {pass.regNo || "—"}
                        </span>
                        <span>• Room {pass.roomNo || pass.room || "—"}</span>
                        <span className="font-mono">• #{pass.passNumber || pass.id}</span>
                      </div>

                      <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Applied: <strong className="text-slate-700 dark:text-slate-300">{formatDateTime(pass.appliedAt || pass.createdAt, "dd MMM, hh:mm a")}</strong>
                        </span>
                        <span>
                          Out: <strong className="text-slate-700 dark:text-slate-300">{formatDateTime(pass.departureTime || pass.fromTime, "dd MMM, hh:mm a")}</strong>
                        </span>
                        <span>
                          Return: <strong className="text-slate-700 dark:text-slate-300">{formatDateTime(pass.expectedReturnTime || pass.toTime, "dd MMM, hh:mm a")}</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold border", staffBadge.cls)}>
                        Staff: {staffBadge.text}
                      </span>
                      <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold border", hodBadge.cls)}>
                        HOD: {hodBadge.text}
                      </span>
                    </div>

                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedPassId(isExpanded ? null : pass.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <span>View</span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* B. Expanded Card Details (Only shown for selected card) */}
                {isExpanded && (
                  <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                      <div className="md:col-span-5 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Student ID:</span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{pass.studentId}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Student Mobile:</span>
                          {studentMobile ? (
                            <a href={`tel:${studentMobile}`} className="font-mono font-semibold text-slate-800 dark:text-slate-200 hover:underline">
                              {studentMobile}
                            </a>
                          ) : (
                            <span className="text-slate-400">Not Provided</span>
                          )}
                        </div>
                        <div className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/50">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
                            Parent / Guardian Contact
                          </span>
                          {parentContact.hasParentPhone ? (
                            <div className="flex items-center justify-between gap-2 mt-0.5 flex-wrap">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {parentContact.parentPhone}
                              </span>
                              <a
                                href={`tel:${parentContact.parentPhone}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold transition"
                              >
                                <Phone className="w-2.5 h-2.5" />
                                <span>Call Parent</span>
                              </a>
                            </div>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-500">Not Provided</span>
                          )}
                        </div>
                      </div>

                      <div className="md:col-span-7 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2">
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Destination
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white break-words">
                            {pass.destination}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Purpose / Reason
                          </span>
                          <span className="text-slate-700 dark:text-slate-300">
                            {pass.reason}
                          </span>
                        </div>
                        {(pass.staffRemarks || pass.hodRemarks) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                            {pass.staffRemarks && (
                              <div>
                                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Staff Remarks</span>
                                <span className="text-slate-700 dark:text-slate-300">{pass.staffRemarks}</span>
                              </div>
                            )}
                            {pass.hodRemarks && (
                              <div>
                                <span className="text-[10px] font-semibold uppercase text-slate-400 block">HOD Remarks</span>
                                <span className="text-slate-700 dark:text-slate-300">{pass.hodRemarks}</span>
                              </div>
                            )}
                          </div>
                        )}
                        {policy?.studentLetters?.enabled && pass.letterId && (
                          <button
                            type="button"
                            onClick={() => handleViewLetter(pass.letterId)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-[11px] font-semibold transition"
                          >
                            <FileText className="w-3 h-3" />
                            <span>Attached Letter #{pass.letterId}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <ApprovalHistory pass={pass} viewerRole="warden" />

                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        {isFallbackEligible && (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70">
                            Warden Fallback Decision
                          </span>
                        )}
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {eligibility.statusLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setExpandedPassId(null)}
                          className="min-h-[36px] text-xs"
                        >
                          Close Details
                        </Button>

                        {isRejectedLocalFilter || (pass.status || "").toLowerCase() === "rejected" ? (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setPassToDelete(pass)}
                            leftIcon={Trash2}
                            className="min-h-[36px] text-xs"
                          >
                            Delete Pass
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={isBlockedByWorkflow || isSubmitting}
                              title={isBlockedByWorkflow ? eligibility.statusLabel : undefined}
                              onClick={() => handleOpenReject(pass)}
                              leftIcon={X}
                              className="min-h-[36px] text-xs whitespace-nowrap"
                            >
                              Reject
                            </Button>
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm min-h-[36px] text-xs whitespace-nowrap"
                              disabled={isBlockedByWorkflow || isSubmitting}
                              title={isBlockedByWorkflow ? eligibility.statusLabel : undefined}
                              onClick={() => setApprovingPass(pass)}
                              leftIcon={Check}
                            >
                              Approve
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Approve Confirmation Modal */}
      {approvingPass && (
        <Modal
          isOpen={Boolean(approvingPass)}
          onClose={() => !isSubmitting && setApprovingPass(null)}
          title={`Approve Outpass #${approvingPass.passNumber || approvingPass.id}`}
          description={`Student: ${approvingPass.studentName || approvingPass.studentId} • Type: ${approvingPass.type}`}
          maxWidth="max-w-md"
        >
          <div className="space-y-4 text-xs">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {(approvingPass.type || "").toLowerCase().includes("home")
                ? "Are you sure you want to approve this outpass request using Warden fallback authority?"
                : "Confirm approving this Local Outpass and generating the student's Gate Pass?"}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                size="sm"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setApprovingPass(null)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={isSubmitting}
                onClick={handleConfirmApprove}
                leftIcon={Check}
              >
                {isSubmitting ? "Approving..." : "Confirm Approve"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Reject Reason Confirmation Modal */}
      {rejectingPass && (
        <Modal
          isOpen={Boolean(rejectingPass)}
          onClose={() => setRejectingPass(null)}
          title={`Decline Pass Application #${rejectingPass.id}`}
          description={`Student: ${rejectingPass.studentName || rejectingPass.studentId} • Type: ${rejectingPass.type}`}
        >
          <div className="space-y-4 text-xs">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {(rejectingPass.type || "").toLowerCase().includes("home")
                ? "Are you sure you want to reject this outpass request using Warden fallback authority?"
                : "Confirm rejecting this Local Outpass application?"}
            </p>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Rejection Reason (will be logged in timeline and notified to resident)
              </label>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                placeholder="Specify the reason for declining this outpass application..."
                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-red-500 text-slate-800 dark:text-slate-200"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setRejectingPass(null)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                className="whitespace-nowrap"
                onClick={handleConfirmReject}
                isLoading={isSubmitting}
                leftIcon={X}
              >
                Confirm Reject
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Letter Preview Modal */}
      {previewLetter && (
        <Modal
          isOpen={Boolean(previewLetter)}
          onClose={() => setPreviewLetter(null)}
          title={`Attached Permission Letter (${previewLetter.id})`}
          description={`Submitted by ${previewLetter.studentName} (${previewLetter.studentId})`}
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="font-bold text-text-dark dark:text-white block">{previewLetter.subject}</span>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{previewLetter.details}</p>
            </div>

            <div className="flex justify-between items-center text-slate-500">
              <span>Status: <strong className="capitalize text-primary">{previewLetter.status}</strong></span>
              <span>Document: {previewLetter.fileName}</span>
            </div>

            <div className="flex justify-end pt-2">
              <Button size="sm" variant="outline" onClick={() => setPreviewLetter(null)}>
                Close Preview
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Rejected Local Outpass Modal */}
      {passToDelete && (
        <Modal
          isOpen={Boolean(passToDelete)}
          onClose={() => setPassToDelete(null)}
          title="Delete Rejected Local Outpass"
          maxWidth="max-w-sm"
        >
          <div className="space-y-4 text-xs">
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Are you sure you want to permanently delete rejected local outpass{" "}
              <strong className="text-slate-900 dark:text-white">
                #{passToDelete.passNumber || passToDelete.id}
              </strong>{" "}
              for resident{" "}
              <strong className="text-slate-900 dark:text-white">
                {passToDelete.studentName || passToDelete.studentId}
              </strong>?
              This record will be permanently purged from the database.
            </p>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPassToDelete(null)}
                disabled={isDeletingPass}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={handleConfirmDeletePass}
                isLoading={isDeletingPass}
                leftIcon={Trash2}
              >
                Confirm Delete
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
