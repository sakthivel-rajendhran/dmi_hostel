"use client";

import React, { useState, useMemo } from "react";
import { toast } from "sonner";
import {
  CheckSquare,
  Check,
  X,
  Search,
  FileText,
  AlertTriangle,
  Trash2,
  Eye,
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
  const { data: passes = [], isLoading, refetch } = usePasses();
  const { policy } = usePolicy();
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [selectedDept, setSelectedDept] = useState("all");
  const [previewLetter, setPreviewLetter] = useState(null);
  const [rejectingPass, setRejectingPass] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [passToDelete, setPassToDelete] = useState(null);
  const [isDeletingPass, setIsDeletingPass] = useState(false);
  const [viewingPass, setViewingPass] = useState(null);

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
          if (!["pending", "recommended"].includes(status)) return false;

          const isHome = (p.type || "").toLowerCase().includes("home") || p.workflowType === "HOME";
          if (isHome) {
            return status === "recommended";
          }
          return status === "pending";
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
      if (!["pending", "recommended"].includes(status)) return false;
      const isHome = (p.type || "").toLowerCase().includes("home") || p.workflowType === "HOME";
      return isHome ? status === "recommended" : status === "pending";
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

  const handleApprove = async (id) => {
    const res = await passService.approvePass(id, "Dr. John Xavier (Chief Warden)", "Approved for campus exit");
    if (res.ok) {
      toast.success(`Pass #${id} approved successfully!`);
      if (viewingPass && viewingPass.id === id) setViewingPass(null);
      refetch();
    } else {
      if (res.code === "LETTER_REQUIRED") {
        toast.error(res.message, {
          duration: 6000,
          description: "An approved Correspondent special permission letter is required for this extended pass.",
        });
      } else {
        toast.error(res.message || "Failed to approve pass");
      }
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
        if (viewingPass && viewingPass.id === rejectingPass.id) setViewingPass(null);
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
        <div className="space-y-4">
          {filtered.map((pass) => {
            const isHome = (pass.type || "").toLowerCase().includes("home") || pass.workflowType === "HOME";
            const parentContact = resolveParentContact(pass);
            const studentMobile = parentContact.studentPhone || pass.studentPhone || "";
            const isStaffCleared = (pass.staffApprovalStatus || "").toUpperCase() === "APPROVED";
            const isHodCleared = (pass.hodApprovalStatus || "").toUpperCase() === "APPROVED";
            const isBlockedByWorkflow = isHome && !Boolean(pass.emergency) && (!isStaffCleared || !isHodCleared);

            return (
              <div
                key={pass.id}
                className={cn(
                  "bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-sm hover:shadow-md transition space-y-4",
                  pass.emergency && "border-rose-300 dark:border-rose-900 bg-rose-50/20 dark:bg-rose-950/10"
                )}
              >
                {/* 1. Header: Circular Student Photo + Highlighted Identity + Pass Type & Status */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={pass.photoUrl || pass.studentPhoto || null}
                      name={pass.studentName}
                      size="md"
                      className="w-11 h-11 shrink-0"
                    />

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm text-slate-900 dark:text-white tracking-tight">
                          {pass.studentName}
                        </h4>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                          {pass.department || pass.dept} · Year {pass.year || 1}
                        </span>
                        {pass.emergency && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300 animate-pulse">
                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                            Urgent Medical
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[11px]">
                        <span className="font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                          Reg: {pass.regNo || "—"}
                        </span>
                        <span className="font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          ID: {pass.studentId}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          • Room {pass.roomNo || pass.room || "—"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Pass Category, Status & Applied Timestamp */}
                  <div className="flex flex-row sm:flex-col sm:items-end justify-between items-center gap-1.5 shrink-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        #{pass.passNumber || pass.id}
                      </span>
                      <span
                        className={cn(
                          "px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border",
                          isHome
                            ? "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800"
                            : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800"
                        )}
                      >
                        {pass.type}
                      </span>
                      <StatusChip status={pass.status} className="py-0.5 px-2.5 text-[10px]" />
                    </div>
                    <span className="text-[10px] text-slate-400">
                      Applied: {formatDateTime(pass.appliedAt || pass.createdAt, "dd MMM yyyy, hh:mm a")}
                    </span>
                  </div>
                </div>

                {/* 2. Highlighted Student Contact, Parent Contact & Travel Schedule */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                  {/* Contact Highlight Box */}
                  <div className="md:col-span-5 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2">
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                        Student Mobile Number
                      </span>
                      {studentMobile ? (
                        <a
                          href={`tel:${studentMobile}`}
                          className="font-mono font-semibold text-slate-800 dark:text-slate-200 hover:underline"
                        >
                          {studentMobile}
                        </a>
                      ) : (
                        <span className="text-slate-400">Not Provided</span>
                      )}
                    </div>
                    <div className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/50">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
                        Parent Contact Number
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
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Not Provided
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Destination, Schedule & Purpose */}
                  <div className="md:col-span-7 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                          Departure
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatDateTime(pass.departureTime || pass.fromTime, "dd MMM yyyy, hh:mm a")}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                          Expected Return
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatDateTime(pass.expectedReturnTime || pass.toTime, "dd MMM yyyy, hh:mm a")}
                        </span>
                      </div>
                    </div>
                    <div className="pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                        Purpose / Reason
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 line-clamp-2">
                        {pass.reason}
                      </span>
                    </div>
                    {policy?.studentLetters?.enabled && pass.letterId && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => handleViewLetter(pass.letterId)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 hover:bg-amber-500/20 transition"
                        >
                          <FileText className="w-3 h-3" />
                          <span>Attached Letter #{pass.letterId}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Three-Stage Approval History (Staff -> HOD -> Warden) */}
                <ApprovalHistory pass={pass} viewerRole="warden" />

                {/* 4. Action Strip */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    <span>Approval Authority: </span>
                    <strong className="text-slate-700 dark:text-slate-300">Warden Final Decision</strong>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap sm:flex-nowrap">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setViewingPass(pass)}
                      leftIcon={Eye}
                      title="Inspect full application and history"
                      className="min-h-[38px] text-xs"
                    >
                      Details
                    </Button>

                    {isRejectedLocalFilter || (pass.status || "").toLowerCase() === "rejected" ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => setPassToDelete(pass)}
                        leftIcon={Trash2}
                        className="flex-1 sm:flex-none justify-center min-h-[38px] text-xs"
                      >
                        Delete Pass
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2 flex-1 sm:flex-none">
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => handleOpenReject(pass)}
                          leftIcon={X}
                          className="flex-1 sm:flex-none justify-center min-h-[38px] text-xs whitespace-nowrap"
                        >
                          Not Recommended
                        </Button>
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex-1 sm:flex-none justify-center min-h-[38px] text-xs whitespace-nowrap"
                          disabled={isBlockedByWorkflow}
                          title={
                            isBlockedByWorkflow
                              ? "Home Outpass requires Staff and HOD recommendations before Warden approval."
                              : undefined
                          }
                          onClick={() => handleApprove(pass.id)}
                          leftIcon={Check}
                        >
                          Recommend
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View Full Pass Details Modal */}
      {viewingPass && (
        <Modal
          isOpen={Boolean(viewingPass)}
          onClose={() => setViewingPass(null)}
          title={`Outpass Application #${viewingPass.passNumber || viewingPass.id}`}
          description={`Resident: ${viewingPass.studentName} (${viewingPass.studentId})`}
          maxWidth="max-w-xl"
        >
          <div className="space-y-4 text-xs">
            {/* Student & Room Info */}
            {(() => {
              const modalParent = resolveParentContact(viewingPass);
              const modalStudentMobile = modalParent.studentPhone || viewingPass.studentPhone || "";
              return (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center gap-3 pb-2.5 border-b border-slate-200/60 dark:border-slate-800">
                    <Avatar
                      src={viewingPass.photoUrl || viewingPass.studentPhoto || null}
                      name={viewingPass.studentName}
                      size="md"
                    />
                    <div className="min-w-0">
                      <h5 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {viewingPass.studentName}
                      </h5>
                      <p className="text-[11px] font-mono text-slate-500">
                        Reg: {viewingPass.regNo || "—"} • ID: {viewingPass.studentId}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-slate-700 dark:text-slate-300">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Department & Year</span>
                      <span className="font-semibold">{viewingPass.department} • Year {viewingPass.year}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Room Allocation</span>
                      <span className="font-semibold">Room {viewingPass.roomNo || viewingPass.room || "—"}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Student Mobile Number</span>
                      {modalStudentMobile ? (
                        <a href={`tel:${modalStudentMobile}`} className="font-semibold font-mono hover:underline">
                          {modalStudentMobile}
                        </a>
                      ) : (
                        <span className="text-slate-400">Not Provided</span>
                      )}
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Parent Contact Number</span>
                      {modalParent.hasParentPhone ? (
                        <a href={`tel:${modalParent.parentPhone}`} className="font-bold font-mono text-emerald-700 dark:text-emerald-400 hover:underline">
                          {modalParent.parentPhone}
                        </a>
                      ) : (
                        <span className="text-slate-400">Not Provided</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Travel Schedule */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <h5 className="font-bold text-slate-900 dark:text-white uppercase text-[11px] tracking-wider">
                Travel Schedule & Reason
              </h5>
              <div className="space-y-1.5 text-slate-700 dark:text-slate-300">
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-400">Pass Category:</span>
                  <span className="font-bold capitalize">{viewingPass.type}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-400">Destination:</span>
                  <span className="font-semibold">{viewingPass.destination}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-400">Purpose / Reason:</span>
                  <span className="font-medium text-right max-w-xs">{viewingPass.reason}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-400">Exit Departure:</span>
                  <span className="font-semibold font-mono">{formatDateTime(viewingPass.departureTime || viewingPass.fromTime)}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-400">Expected Campus Return:</span>
                  <span className="font-semibold font-mono">{formatDateTime(viewingPass.expectedReturnTime || viewingPass.toTime)}</span>
                </div>
              </div>
            </div>

            {/* Three-Stage Approval History */}
            <ApprovalHistory pass={viewingPass} viewerRole="warden" />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button size="sm" variant="outline" onClick={() => setViewingPass(null)}>
                Close
              </Button>
              {(viewingPass.status || "").toLowerCase() === "pending" ||
              (viewingPass.status || "").toLowerCase() === "recommended" ? (
                <>
                  <Button
                    size="sm"
                    variant="danger"
                    className="whitespace-nowrap"
                    onClick={() => {
                      const p = viewingPass;
                      setViewingPass(null);
                      handleOpenReject(p);
                    }}
                    leftIcon={X}
                  >
                    Not Recommended
                  </Button>
                  <Button
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap"
                    onClick={() => handleApprove(viewingPass.id)}
                    leftIcon={Check}
                  >
                    Recommend
                  </Button>
                </>
              ) : null}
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
                Not Recommended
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
