"use client";

import React from "react";
import { Check, Clock, X, Minus, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils/cn.js";

function buildStageStates(pass) {
  const isHome = (pass.type || "").toLowerCase().includes("home") || pass.workflowType === "HOME";
  const passStatus = (pass.status || "").toLowerCase();

  const staffRaw = (
    pass.staffApprovalStatus ||
    pass.staff_approval_status ||
    (isHome ? "PENDING" : "NOT_REQUIRED")
  ).toUpperCase();

  const hodRaw = (
    pass.hodApprovalStatus ||
    pass.hod_approval_status ||
    (isHome ? "PENDING" : "NOT_REQUIRED")
  ).toUpperCase();

  const wardenRaw = (pass.wardenApprovalStatus || pass.warden_approval_status || "").toUpperCase();
  const isWardenApproved =
    wardenRaw === "APPROVED" ||
    ["approved", "gate_pass_issued", "out", "returned", "overdue"].includes(passStatus);
  const isWardenRejected =
    wardenRaw === "REJECTED" ||
    (passStatus === "rejected" && staffRaw !== "REJECTED" && hodRaw !== "REJECTED");

  return {
    staff: {
      key: "staff",
      label: "Staff",
      state: !isHome
        ? "not_required"
        : staffRaw === "APPROVED"
        ? "completed"
        : staffRaw === "REJECTED"
        ? "rejected"
        : "pending",
    },
    hod: {
      key: "hod",
      label: "HOD",
      state: !isHome
        ? "not_required"
        : hodRaw === "APPROVED"
        ? "completed"
        : hodRaw === "REJECTED"
        ? "rejected"
        : "pending",
    },
    warden: {
      key: "warden",
      label: "Warden",
      state: isWardenApproved ? "completed" : isWardenRejected ? "rejected" : "pending",
    },
  };
}

function StageIndicator({ stage }) {
  const isDone = stage.state === "completed";
  const isRejected = stage.state === "rejected";
  const isNotRequired = stage.state === "not_required";

  const Icon = isDone ? Check : isRejected ? X : isNotRequired ? Minus : Clock;

  return (
    <div
      className="flex flex-col items-center justify-center gap-1 min-w-[52px]"
      aria-label={`${stage.label}: ${stage.state}`}
    >
      <Icon
        className={cn(
          "w-5 h-5 stroke-[2.5]",
          isDone
            ? "text-emerald-600 dark:text-emerald-400"
            : isRejected
            ? "text-rose-600 dark:text-rose-400"
            : isNotRequired
            ? "text-slate-300 dark:text-slate-600"
            : "text-amber-500 dark:text-amber-400"
        )}
      />
      <span
        className={cn(
          "text-xs font-semibold",
          isNotRequired
            ? "text-slate-400 dark:text-slate-500"
            : "text-slate-800 dark:text-slate-100"
        )}
      >
        {stage.label}
      </span>
    </div>
  );
}

/**
 * Minimal Role-Based Approval History
 * - staff: Do not show approval tracking.
 * - hod: Show the Staff checkmark/status only.
 * - warden: Show Staff and HOD checkmarks/statuses, followed by Warden's final decision.
 */
export function ApprovalHistory({ pass, viewerRole = "warden", className = "" }) {
  if (!pass) return null;

  const role = String(viewerRole || "warden").toLowerCase();

  if (role === "staff") {
    return null;
  }

  const { staff, hod, warden } = buildStageStates(pass);
  const stages = role === "hod" ? [staff] : [staff, hod, warden];

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 sm:gap-5 px-3 py-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800",
        className
      )}
    >
      {stages.map((stage, idx) => (
        <React.Fragment key={stage.key}>
          <StageIndicator stage={stage} />
          {idx < stages.length - 1 && (
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

export default ApprovalHistory;
