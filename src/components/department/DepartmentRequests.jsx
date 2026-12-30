"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useSafeSearchParams } from "@/hooks/useSafeSearchParams.js";
import {
  CheckCircle2,
  XCircle,
  Search,
  Layers,
  HelpCircle,
  ChevronDown,
  Phone,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";
import { Button } from "@/components/ui/Button.jsx";
import { Input } from "@/components/ui/Input.jsx";
import { Textarea } from "@/components/ui/Textarea.jsx";
import { Select } from "@/components/ui/Select.jsx";
import { Avatar } from "@/components/ui/Avatar.jsx";
import { ApprovalHistory } from "@/components/common/ApprovalHistory.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { Tabs } from "@/components/ui/Tabs.jsx";
import { Skeleton } from "@/components/ui/Skeleton.jsx";
import { useAuth } from "@/hooks/use-auth.js";
import {
  useRecommendQueue,
  useRecommendStats,
  useRecommendPass,
  useBulkRecommend,
  useUndoRecommendation,
} from "@/hooks/queries/useDepartment.js";
import { formatDateTime, formatDate } from "@/lib/utils/format.js";
import { resolveParentContact } from "@/lib/utils/contactResolution.js";
import { cn } from "@/lib/utils/cn.js";
import { toast } from "sonner";

const QUICK_REASON_CHIPS = [
  "Low Academic Attendance (< 75%)",
  "Scheduled CIA Model Lab / Unit Test Tomorrow",
  "Guardian Call Not Answered / Unverified",
  "Disciplinary Review Pending with Hostel Admin",
  "Exceeds Permissible Department Leave Limit",
];

function getReviewStatusDisplay(pass, viewerRole = "staff") {
  const rawStatus = (pass.status || "").toLowerCase();
  const staffStatus = (pass.staffApprovalStatus || pass.staff_approval_status || "").toUpperCase();
  const hodStatus = (pass.hodApprovalStatus || pass.hod_approval_status || "").toUpperCase();
  const isHome = (pass.type || "").toLowerCase().includes("home");

  // Staff sees only Staff-stage status (no future HOD/Warden progress indicators)
  if (viewerRole === "staff") {
    if (staffStatus === "APPROVED") {
      return {
        label: "Recommended",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
      };
    }
    if (staffStatus === "REJECTED" || rawStatus === "rejected") {
      return {
        label: "Not Recommended",
        badgeClass: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
      };
    }
    return {
      label: "Pending Review",
      badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    };
  }

  // HOD sees Staff -> HOD status (no Warden final stage)
  if (rawStatus === "rejected") {
    if (staffStatus === "REJECTED") {
      return {
        label: "Not Recommended (Staff)",
        badgeClass: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
      };
    }
    return {
      label: "Not Recommended",
      badgeClass: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
    };
  }

  if (isHome) {
    if (hodStatus === "APPROVED" || rawStatus === "recommended") {
      return {
        label: "Recommended",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
      };
    }
    if (staffStatus === "APPROVED") {
      return {
        label: "Staff Recommended",
        badgeClass: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800",
      };
    }
    return {
      label: "Awaiting Staff",
      badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    };
  }

  return {
    label: "Pending Review",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
  };
}

export function DepartmentRequests({ role = "staff" }) {
  const { user } = useAuth();
  const isHod = role === "hod";
  const deptCode = user?.dept || user?.department || "CSE";
  const assignedYears = user?.assignedYears || [];

  const searchParams = useSafeSearchParams();
  const queryPassId = searchParams.get("pass");

  // State
  const [activeTab, setActiveTab] = useState("awaiting_recommendation");
  const [searchTerm, setSearchTerm] = useState("");
  const [yearFilter, setYearFilter] = useState("all");
  const [floorFilter, setFloorFilter] = useState("all");
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [expandedPassId, setExpandedPassId] = useState(queryPassId || null);

  // Dialog states
  const [actionPass, setActionPass] = useState(null);
  const [isRecommendModalOpen, setIsRecommendModalOpen] = useState(false);
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [recommendNote, setRecommendNote] = useState("Academic standing verified and cleared.");
  const [declineNote, setDeclineNote] = useState("");
  const [approvalEnabled, setApprovalEnabled] = useState(true);
  const [staffMembers, setStaffMembers] = useState([]);
  const [staffMembersLoading, setStaffMembersLoading] = useState(false);
  const [staffMembersError, setStaffMembersError] = useState("");
  const [selectedStaffMemberId, setSelectedStaffMemberId] = useState("");
  const [staffIdentityError, setStaffIdentityError] = useState("");

  const loadStaffMembers = useCallback(async () => {
    if (isHod) return;
    setStaffMembersLoading(true);
    setStaffMembersError("");
    try {
      const r = await fetch("/api/staff/members", { credentials: "include", cache: "no-store" });
      const json = await r.json().catch(() => null);
      if (!r.ok || !json?.ok || !Array.isArray(json.data)) {
        setStaffMembersError(json?.message || "Failed to load department staff list.");
        return;
      }
      setStaffMembers(json.data);
    } catch {
      setStaffMembersError("Could not load department staff list.");
    } finally {
      setStaffMembersLoading(false);
    }
  }, [isHod]);

  useEffect(() => {
    if (isHod) return;
    const t = setTimeout(() => {
      void loadStaffMembers();
    }, 0);
    return () => clearTimeout(t);
  }, [isHod, loadStaffMembers]);

  useEffect(() => {
    if (!isHod && isRecommendModalOpen) {
      const t = setTimeout(() => {
        void loadStaffMembers();
      }, 0);
      return () => clearTimeout(t);
    }
  }, [isHod, isRecommendModalOpen, loadStaffMembers]);

  const searchInputRef = useRef(null);

  useEffect(() => {
    let active = true;
    const endpoint = isHod
      ? "/api/hod/settings/approval-status"
      : "/api/staff/settings/approval-status";
    fetch(endpoint, { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.ok && typeof json.enabled === "boolean") {
          setApprovalEnabled(json.enabled);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isHod]);

  // Queries & Mutations
  const { data: passes = [], isLoading, refetch } = useRecommendQueue({
    tab: activeTab,
    search: searchTerm,
    year: yearFilter,
    floor: floorFilter,
    emergency: emergencyOnly,
  });

  const { data: stats, refetch: refetchStats } = useRecommendStats();
  const recommendMutation = useRecommendPass();
  const bulkRecommendMutation = useBulkRecommend();
  const undoMutation = useUndoRecommendation();

  const expandedPass = passes.find((p) => p.id === expandedPassId || p.passNumber === expandedPassId) || null;
  const resolvedExpandedId = expandedPass?.id || null;
  const modalPass = actionPass || expandedPass;

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) {
        return;
      }

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        if (passes.length === 0) return;
        const curIdx = passes.findIndex((p) => p.id === expandedPassId);
        if (curIdx === -1) {
          setExpandedPassId(passes[0].id);
        } else if (curIdx < passes.length - 1) {
          setExpandedPassId(passes[curIdx + 1].id);
        }
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        const curIdx = passes.findIndex((p) => p.id === expandedPassId);
        if (curIdx > 0) {
          setExpandedPassId(passes[curIdx - 1].id);
        }
      } else if (
        e.key === "r" ||
        e.key === "R" ||
        (isHod && (e.key === "f" || e.key === "F"))
      ) {
        if (expandedPass) {
          e.preventDefault();
          const isHome = (expandedPass.type || "").toLowerCase().includes("home");
          const isStaffOk =
            expandedPass.staffApprovalStatus === "APPROVED" ||
            expandedPass.staff_approval_status === "APPROVED";
          if (isHod && isHome && !isStaffOk) {
            toast.warning("Home Outpass requires Faculty Advisor recommendation before HOD forwarding.");
            return;
          }
          setActionPass(expandedPass);
          setRecommendNote("Academic standing verified and cleared.");
          setIsRecommendModalOpen(true);
        }
      } else if (e.key === "n" || e.key === "N") {
        if (expandedPass) {
          e.preventDefault();
          setActionPass(expandedPass);
          setDeclineNote("");
          setIsDeclineModalOpen(true);
        }
      } else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "?") {
        e.preventDefault();
        setIsHelpModalOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [passes, expandedPassId, expandedPass, isHod]);

  // Handle Recommend / Endorse & Forward Action
  const handleConfirmRecommend = async () => {
    if (!modalPass || recommendMutation.isPending) return;
    if (!isHod && !selectedStaffMemberId) {
      setStaffIdentityError("Please select your name from 'Recommended By' before submitting.");
      toast.error("Please select your name before recommending this pass.");
      return;
    }
    setStaffIdentityError("");
    const passId = modalPass.id;

    try {
      await recommendMutation.mutateAsync({
        passId,
        verdict: "recommend",
        note: isHod ? "" : recommendNote,
        staffMemberId: !isHod ? selectedStaffMemberId : undefined,
      });

      setIsRecommendModalOpen(false);
      setSelectedStaffMemberId("");
      setActionPass(null);
      refetch?.();
      refetchStats?.();
      toast.success(
        <div className="flex items-center justify-between gap-3 w-full">
          <span>
            {isHod
              ? `Endorsed and forwarded pass for ${modalPass.studentName}`
              : `Endorsed and forwarded pass for ${modalPass.studentName}`}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-[10px] px-2 bg-white text-slate-900 border-slate-300"
            onClick={async () => {
              await undoMutation.mutateAsync({ passId });
              refetch?.();
              refetchStats?.();
              toast.info(`Action undone for Pass #${passId}`);
            }}
          >
            Undo (10s)
          </Button>
        </div>,
        { duration: 10000 }
      );
    } catch (err) {
      toast.error(err.message || "Failed to recommend pass");
    }
  };

  // Handle Decline (Do Not Recommend) Action
  const handleConfirmDecline = async () => {
    if (!modalPass) return;
    if (!declineNote.trim()) {
      toast.error("Please provide a reason note when declining recommendation");
      return;
    }
    const passId = modalPass.id;

    try {
      await recommendMutation.mutateAsync({
        passId,
        verdict: "do_not_recommend",
        note: declineNote.trim(),
      });

      setIsDeclineModalOpen(false);
      setActionPass(null);
      refetch?.();
      refetchStats?.();
      toast.warning(
        <div className="flex items-center justify-between gap-3 w-full">
          <span>
            {isHod
              ? `Endorsement declined for ${modalPass.studentName}`
              : `Advisory verdict recorded: Do Not Recommend`}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-[10px] px-2 bg-white text-slate-900 border-slate-300"
            onClick={async () => {
              await undoMutation.mutateAsync({ passId });
              refetch?.();
              refetchStats?.();
              toast.info(`Action undone for Pass #${passId}`);
            }}
          >
            Undo (10s)
          </Button>
        </div>,
        { duration: 10000 }
      );
    } catch (err) {
      toast.error(err.message || "Failed to record verdict");
    }
  };

  // Bulk Recommend
  const handleConfirmBulk = async () => {
    const eligibleIds = passes
      .filter((p) => {
        if (isHod) {
          return (
            (p.staffApprovalStatus === "APPROVED" || p.staff_approval_status === "APPROVED") &&
            p.hodApprovalStatus !== "APPROVED" &&
            p.hod_approval_status !== "APPROVED" &&
            (p.status || "").toLowerCase() !== "rejected"
          );
        }
        return (
          (p.status || "").toLowerCase() === "pending" &&
          p.staffApprovalStatus !== "APPROVED" &&
          p.staff_approval_status !== "APPROVED"
        );
      })
      .map((p) => p.id);

    if (eligibleIds.length === 0) {
      toast.info("No eligible pending passes in this view to recommend");
      setIsBulkModalOpen(false);
      refetch?.();
      refetchStats?.();
      return;
    }

    try {
      const res = await bulkRecommendMutation.mutateAsync({
        passIds: eligibleIds,
        note: "Bulk academic recommendation verified for department cohort.",
      });

      setIsBulkModalOpen(false);
      refetch?.();
      refetchStats?.();
      if (res.skippedCount > 0) {
        toast.warning(
          `Recommended ${res.recommendedCount} passes. Skipped ${res.skippedCount} student(s).`
        );
      } else {
        toast.success(`Successfully recommended ${res.recommendedCount} passes!`);
      }
    } catch (err) {
      toast.error(err.message || "Bulk recommendation failed");
    }
  };

  // Tab definitions
  const tabs = [
    {
      id: "awaiting_recommendation",
      label: `Awaiting My Review (${stats?.awaiting ?? 0})`,
    },
    {
      id: "recommended_by_me",
      label: `Reviewed by Me (${stats?.recommendedByMe ?? 0})`,
    },
    {
      id: "all",
      label: `All Department Passes (${stats?.all ?? passes.length})`,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title={`Pass Recommendation Queue (${deptCode})`}>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsHelpModalOpen(true)}
            leftIcon={HelpCircle}
            className="text-xs"
          >
            Shortcuts
          </Button>
          <Button
            size="sm"
            disabled={!approvalEnabled}
            onClick={() => setIsBulkModalOpen(true)}
            leftIcon={Layers}
            className={cn(
              "text-xs font-semibold text-white",
              isHod ? "bg-violet-600 hover:bg-violet-700" : "bg-teal-600 hover:bg-teal-700"
            )}
          >
            Bulk Recommend
          </Button>
        </div>
      </PageHeader>

      {!approvalEnabled && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs font-medium text-amber-900 dark:text-amber-200">
          {isHod
            ? "HOD Approval Status is currently turned OFF in HOD Settings. New approval and rejection decisions are disabled while existing requests and decisions remain intact."
            : "Staff Approval Status is currently turned OFF in Staff Settings. New recommendations are disabled while existing requests and recommendations remain intact."}
        </div>
      )}

      {/* Tabs */}
      <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 scrollbar-none pb-0.5">
        <Tabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={(t) => {
            setActiveTab(t);
            setExpandedPassId(null);
          }}
        />
      </div>

      {/* Filters Bar */}
      <Card className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
          <div className="lg:col-span-5">
            <Input
              ref={searchInputRef}
              placeholder="Search student, register #, room, destination... (/)"
              leftIcon={Search}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="text-xs h-9"
            />
          </div>

          <div className="lg:col-span-2">
            <Select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="text-xs h-9"
            >
              <option value="all">All Academic Years</option>
              {(!isHod && assignedYears.length > 0 ? assignedYears : [1, 2, 3, 4]).map((yr) => (
                <option key={yr} value={yr}>
                  Year {yr}
                </option>
              ))}
            </Select>
          </div>

          <div className="lg:col-span-2">
            <Select
              value={floorFilter}
              onChange={(e) => setFloorFilter(e.target.value)}
              className="text-xs h-9"
            >
              <option value="all">All Floors</option>
              <option value="GF">Ground Floor</option>
              <option value="F2">2nd Floor</option>
              <option value="F3">3rd Floor</option>
              <option value="F4">4th Floor</option>
            </Select>
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-between gap-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={emergencyOnly}
                onChange={(e) => setEmergencyOnly(e.target.checked)}
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 w-4 h-4"
              />
              <span className="font-semibold text-xs text-rose-600 dark:text-rose-400">
                Emergency only
              </span>
            </label>
            <span className="font-mono font-bold text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
              {passes.length} {passes.length === 1 ? "request" : "requests"}
            </span>
          </div>
        </div>
      </Card>

      {/* Compact Expandable Pass Request Cards */}
      <div className="space-y-2.5">
        {isLoading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        ) : passes.length === 0 ? (
          <div className="p-10 text-center bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs text-slate-400 shadow-2xs">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
            <p className="font-bold text-slate-800 dark:text-slate-200">Queue is clear</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              No pass requests match the selected tab and filters.
            </p>
          </div>
        ) : (
          passes.map((pass) => {
            const isExpanded = resolvedExpandedId === pass.id;
            const reviewBadge = getReviewStatusDisplay(pass, role);
            const isHomePass = (pass.type || "").toLowerCase().includes("home");
            const isStaffApproved =
              (pass.staffApprovalStatus || pass.staff_approval_status || "").toUpperCase() === "APPROVED";
            const isStaffRejected =
              (pass.staffApprovalStatus || pass.staff_approval_status || "").toUpperCase() === "REJECTED";
            const isHodApproved =
              (pass.hodApprovalStatus || pass.hod_approval_status || "").toUpperCase() === "APPROVED";
            const isHodRejected =
              (pass.hodApprovalStatus || pass.hod_approval_status || "").toUpperCase() === "REJECTED";
            const isAlreadyDecided = ["approved", "rejected", "gate_pass_issued", "out", "returned", "overdue", "cancelled"].includes(
              (pass.status || "").toLowerCase()
            );
            const isStaffPendingForHod = isHod && isHomePass && !isStaffApproved;
            const alreadyActedByMe = isHod ? isHodApproved || isHodRejected : isStaffApproved || isStaffRejected;

            const parentContact = resolveParentContact(pass);
            const studentContact = parentContact.studentPhone || pass.studentPhone || pass.student_phone || "";
            const roomDisplay = pass.room || pass.roomNo || pass.roomNumber || "—";
            const regNoDisplay = pass.regNo || pass.reg_no || pass.studentId || "—";
            const studentIdDisplay = pass.studentId || pass.student_id || "—";
            const deptDisplay = pass.department || pass.dept || deptCode;
            const appliedDate = formatDate(pass.appliedAt || pass.createdAt, "dd MMM yyyy");
            const photoUrl = pass.photoUrl || pass.studentPhoto || pass.photo_url || null;

            return (
              <div
                key={pass.id}
                className={cn(
                  "rounded-xl border bg-white dark:bg-slate-900 transition-colors shadow-2xs overflow-hidden",
                  isExpanded
                    ? isHod
                      ? "border-violet-400 dark:border-violet-700 ring-1 ring-violet-500/20"
                      : "border-teal-400 dark:border-teal-700 ring-1 ring-teal-500/20"
                    : "border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                )}
              >
                {/* 1. COLLAPSED CARD HEADER (Click to expand/collapse) */}
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedPassId((prev) => (prev === pass.id ? null : pass.id))}
                  className="w-full text-left p-3.5 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  {/* Left: Student Identity & Academic / Room */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {pass.studentName}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {regNoDisplay}
                      </span>
                      {pass.emergency && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                          Emergency
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {deptDisplay} · Year {pass.year}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">•</span>
                      <span>Room {roomDisplay}</span>
                    </div>
                  </div>

                  {/* Right: Pass Category, Application Date, Review Status, Chevron */}
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-3 shrink-0 flex-wrap">
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded text-[11px] font-semibold border",
                        isHomePass
                          ? "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800"
                          : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                      )}
                    >
                      {pass.type || "Home Pass"}
                    </span>

                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {appliedDate}
                    </span>

                    <span
                      className={cn(
                        "px-2.5 py-0.5 rounded-full text-[11px] font-semibold border",
                        reviewBadge.badgeClass
                      )}
                    >
                      {reviewBadge.label}
                    </span>

                    <ChevronDown
                      className={cn(
                        "w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0",
                        isExpanded && "rotate-180 text-slate-700 dark:text-slate-200"
                      )}
                    />
                  </div>
                </button>

                {/* 2. EXPANDED CARD CONTENT (Smooth CSS Grid Expansion) */}
                <div
                  className={cn(
                    "grid transition-all duration-200 ease-out",
                    isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  )}
                >
                  <div className="overflow-hidden">
                    {isExpanded && (
                      <div className="px-3.5 sm:px-4 pb-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3.5 text-xs">
                        {/* A. STUDENT INFORMATION & B. PASS DETAILS */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                          {/* A. Student Information with Circular Photo & Highlighted Contact */}
                          <div className="lg:col-span-6 p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3">
                            <div className="flex items-center gap-3 pb-2.5 border-b border-slate-200/60 dark:border-slate-700/60">
                              <Avatar
                                src={photoUrl}
                                name={pass.studentName}
                                size="md"
                                className="w-11 h-11 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <h4 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                  {pass.studentName}
                                </h4>
                                <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                  <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200">
                                    Reg: {regNoDisplay}
                                  </span>
                                  <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
                                    ID: {studentIdDisplay}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                              <div>
                                <span className="text-[10px] text-slate-400 block">Department & Year</span>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {deptDisplay} · Year {pass.year}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 block">Hostel Room</span>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Room {roomDisplay}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 block">Student Mobile Number</span>
                                {studentContact ? (
                                  <a
                                    href={`tel:${studentContact}`}
                                    className="font-mono font-semibold text-slate-800 dark:text-slate-200 hover:underline"
                                  >
                                    {studentContact}
                                  </a>
                                ) : (
                                  <span className="text-slate-400">Not Provided</span>
                                )}
                              </div>
                              <div className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/50">
                                <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 block">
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
                          </div>

                          {/* B. Pass Details (Highlighted) */}
                          <div className="lg:col-span-6 p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/60 dark:border-slate-700/60">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Pass Details
                              </span>
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded text-[11px] font-bold border",
                                  isHomePass
                                    ? "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800"
                                    : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800"
                                )}
                              >
                                {pass.type || "Home Pass"}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <div className="sm:col-span-2 p-2 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                                <span className="text-[10px] text-slate-400 block">Destination</span>
                                <span className="font-bold text-sm text-slate-900 dark:text-white break-words">
                                  {pass.destination}
                                </span>
                              </div>
                              <div className="p-2 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                                <span className="text-[10px] text-slate-400 block">Expected Departure</span>
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {formatDateTime(pass.departureTime || pass.fromTime, "dd MMM yyyy, hh:mm a")}
                                </span>
                              </div>
                              <div className="p-2 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                                <span className="text-[10px] text-slate-400 block">Expected Return</span>
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {formatDateTime(pass.expectedReturnTime || pass.toTime, "dd MMM yyyy, hh:mm a")}
                                </span>
                              </div>
                              <div className="sm:col-span-2">
                                <span className="text-[10px] text-slate-400 block">Reason for the Pass</span>
                                <p className="text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                                  {pass.reason}
                                </p>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* C. ROLE-BASED APPROVAL HISTORY (Hidden for incoming Staff review; Staff shown for HOD) */}
                        <ApprovalHistory pass={pass} viewerRole={role} />

                        {/* D. STAFF ACTIONS */}
                        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <span className="text-[11px] text-slate-400 font-mono">
                            Pass #{pass.passNumber || pass.id}
                          </span>

                          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                            <Button
                              variant="danger"
                              size="sm"
                              className="flex-1 sm:flex-none text-xs whitespace-nowrap"
                              leftIcon={XCircle}
                              disabled={!approvalEnabled || recommendMutation.isPending || isAlreadyDecided || alreadyActedByMe}
                              onClick={(e) => {
                                e.stopPropagation();
                                setActionPass(pass);
                                setDeclineNote("");
                                setIsDeclineModalOpen(true);
                              }}
                            >
                              Not Recommended
                            </Button>

                            <Button
                              size="sm"
                              className="flex-1 sm:flex-none text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap"
                              leftIcon={CheckCircle2}
                              disabled={
                                !approvalEnabled ||
                                recommendMutation.isPending ||
                                isAlreadyDecided ||
                                alreadyActedByMe ||
                                isStaffPendingForHod
                              }
                              title={
                                isStaffPendingForHod
                                  ? "Sequential workflow: Faculty Advisor recommendation required before HOD forwarding"
                                  : undefined
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isStaffPendingForHod) {
                                  toast.warning("Faculty Advisor recommendation required before HOD forwarding.");
                                  return;
                                }
                                setActionPass(pass);
                                setRecommendNote("Academic standing verified and cleared.");
                                setIsRecommendModalOpen(true);
                              }}
                            >
                              {isStaffPendingForHod ? "Awaiting Staff Review" : "Recommend"}
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal: Recommend / Endorse & Forward Pass */}
      <Modal
        isOpen={isRecommendModalOpen}
        onClose={() => {
          if (recommendMutation.isPending) return;
          setIsRecommendModalOpen(false);
          setSelectedStaffMemberId("");
          setStaffIdentityError("");
          setActionPass(null);
        }}
        title={isHod ? "Confirm Recommendation" : `Recommend Outpass for ${modalPass?.studentName}`}
        description={
          isHod
            ? undefined
            : "Select your faculty name and provide an optional academic standing verification note before forwarding to HOD."
        }
        maxWidth={isHod ? "max-w-sm" : "max-w-md"}
      >
        <div className="space-y-4 pt-2 text-xs">
          {isHod ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Are you sure you want to recommend this outpass request to the Warden?
            </p>
          ) : (
            <>
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Recommended By <span className="text-rose-500">*</span>
                </label>
                <select
                  aria-label="Recommended By"
                  value={selectedStaffMemberId}
                  disabled={staffMembersLoading && staffMembers.length === 0}
                  onChange={(e) => {
                    setSelectedStaffMemberId(e.target.value);
                    if (e.target.value) setStaffIdentityError("");
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60"
                >
                  <option value="">
                    {staffMembersLoading && staffMembers.length === 0
                      ? "Loading staff members..."
                      : "Select Staff Member"}
                  </option>
                  {staffMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.staffName}
                    </option>
                  ))}
                </select>
                {staffMembersError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 flex items-center justify-between gap-2">
                    <span>{staffMembersError}</span>
                    <button
                      type="button"
                      onClick={loadStaffMembers}
                      className="underline font-semibold shrink-0 cursor-pointer"
                    >
                      Retry
                    </button>
                  </p>
                )}
                {!staffMembersLoading && !staffMembersError && staffMembers.length === 0 && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                    No faculty names found for {deptCode}. Please add staff names in{" "}
                    <Link href="/staff/profile" className="underline font-bold hover:text-amber-700">
                      Staff Profile
                    </Link>{" "}
                    first.
                  </p>
                )}
                {staffIdentityError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 font-semibold">
                    {staffIdentityError}
                  </p>
                )}
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Advisory Recommendation Note (Optional)
                </label>
                <Textarea
                  rows={3}
                  value={recommendNote}
                  onChange={(e) => setRecommendNote(e.target.value)}
                  placeholder="e.g. Academic attendance verified, cleared for leave..."
                  className="text-xs"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={recommendMutation.isPending}
              onClick={() => {
                setIsRecommendModalOpen(false);
                setSelectedStaffMemberId("");
                setStaffIdentityError("");
                setActionPass(null);
              }}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmRecommend}
              isLoading={recommendMutation.isPending}
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {isHod ? "Confirm Recommendation" : "Recommend"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Do Not Recommend Pass (Requires Note) */}
      <Modal
        isOpen={isDeclineModalOpen}
        onClose={() => {
          setIsDeclineModalOpen(false);
          setActionPass(null);
        }}
        title={`Not Recommended – ${modalPass?.studentName}`}
        description="A clear advisory reason is required when withholding academic recommendation."
      >
        <div className="space-y-4 pt-2 text-xs">
          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
              Select Common Reason:
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASON_CHIPS.map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setDeclineNote(chip)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-amber-400 bg-slate-50 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-300 text-left transition"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              Advisory Reason Note <span className="text-rose-500">*</span>
            </label>
            <Textarea
              rows={3}
              value={declineNote}
              onChange={(e) => setDeclineNote(e.target.value)}
              placeholder="Explain why this pass is not recommended..."
              className="text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={recommendMutation.isPending}
              onClick={() => {
                setIsDeclineModalOpen(false);
                setActionPass(null);
              }}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={handleConfirmDecline}
              isLoading={recommendMutation.isPending}
              className="text-xs"
            >
              Not Recommended
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Bulk Recommend */}
      <Modal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        title="Bulk Recommend Eligible Passes"
        description="Verify and recommend all pending outpass requests currently in view."
      >
        <div className="space-y-4 pt-2 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 space-y-1">
            <p>
              • Pending passes in current filter:{" "}
              <strong>{passes.filter((p) => (p.status || "").toLowerCase() === "pending").length}</strong>
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setIsBulkModalOpen(false)} className="text-xs">
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmBulk}
              isLoading={bulkRecommendMutation.isPending}
              className={cn(
                "text-xs text-white",
                isHod ? "bg-violet-600 hover:bg-violet-700" : "bg-teal-600 hover:bg-teal-700"
              )}
            >
              Recommend All Eligible
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Keyboard Shortcuts Cheat Sheet */}
      <Modal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        title="Pass Review Keyboard Shortcuts"
      >
        <div className="space-y-3 pt-2 text-xs">
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            <div className="flex items-center justify-between py-2">
              <span className="text-slate-600 dark:text-slate-400">Next / Expand Pass in Queue</span>
              <kbd className="px-2 py-0.5 rounded font-mono bg-slate-100 dark:bg-slate-800 border">J or ↓</kbd>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-slate-600 dark:text-slate-400">Previous Pass in Queue</span>
              <kbd className="px-2 py-0.5 rounded font-mono bg-slate-100 dark:bg-slate-800 border">K or ↑</kbd>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-slate-600 dark:text-slate-400">Recommend Expanded Pass</span>
              <kbd className="px-2 py-0.5 rounded font-mono bg-slate-100 dark:bg-slate-800 border">
                {isHod ? "F or R" : "R"}
              </kbd>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-slate-600 dark:text-slate-400">Mark Expanded Pass Not Recommended</span>
              <kbd className="px-2 py-0.5 rounded font-mono bg-slate-100 dark:bg-slate-800 border">N</kbd>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-slate-600 dark:text-slate-400">Focus Search Bar</span>
              <kbd className="px-2 py-0.5 rounded font-mono bg-slate-100 dark:bg-slate-800 border">/</kbd>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-slate-600 dark:text-slate-400">Toggle Shortcuts Dialog</span>
              <kbd className="px-2 py-0.5 rounded font-mono bg-slate-100 dark:bg-slate-800 border">?</kbd>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default DepartmentRequests;
