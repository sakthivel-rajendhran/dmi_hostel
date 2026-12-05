"use client";

import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Search, UserMinus, Loader2, AlertCircle, Trash2, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";
import { Input } from "@/components/ui/Input.jsx";
import { Avatar } from "@/components/ui/Avatar.jsx";
import { Button } from "@/components/ui/Button.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { WORKFLOW_CONFIG } from "@/config/workflow.js";

const DEPTS = ["all", ...WORKFLOW_CONFIG.departments.map((d) => d.code)];
const YEARS = ["all", "1", "2", "3", "4"];

function fmtDate(d) {
  if (!d) return "—";
  try {
    return new Date(d).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

export default function VacatedStudentsPage() {
  const [search, setSearch] = useState("");
  const [dept, setDept] = useState("all");
  const [year, setYear] = useState("all");
  const [rows, setRows] = useState([]);
  const [wardenHostel, setWardenHostel] = useState("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const openDeleteDialog = (row) => {
    setDeleteTarget(row);
    setConfirmChecked(false);
  };

  const closeDeleteDialog = () => {
    if (isDeleting) return;
    setDeleteTarget(null);
    setConfirmChecked(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !confirmChecked || isDeleting) return;
    const targetId = deleteTarget.id || deleteTarget.student_id;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/warden/vacated-students/${encodeURIComponent(targetId)}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmPermanentDelete: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        toast.error(json.message || "Failed to permanently delete student record.");
        return;
      }

      setRows((prev) => prev.filter((r) => (r.id || r.student_id) !== targetId));
      setDeleteTarget(null);
      setConfirmChecked(false);
      toast.success(json.message || "Vacated student permanently deleted.");
    } catch {
      toast.error("Network error while deleting student record.");
    } finally {
      setIsDeleting(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const delay = search.trim() ? 200 : 0;

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (dept !== "all") params.set("dept", dept);
        if (year !== "all") params.set("year", year);
        if (search.trim()) params.set("search", search.trim());

        const res = await fetch(`/api/warden/vacated-students?${params.toString()}`, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok || !json.ok) {
          throw new Error(json.message || "Failed to load vacated students.");
        }
        setRows(json.data || []);
        setWardenHostel(json.wardenHostel || "ALL");
        setErrorMsg("");
      } catch (err) {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        setErrorMsg(err.message || "Failed to load vacated students.");
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, delay);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [dept, year, search]);

  const hostelScopeLabel =
    wardenHostel === "BOYS"
      ? "Boys Hostel"
      : wardenHostel === "GIRLS"
      ? "Girls Hostel"
      : "All Hostels";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vacated Students"
        subtitle={`Historical record of vacated hostel residents (${hostelScopeLabel})`}
        icon={UserMinus}
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, reg no, room..."
              className="pl-9"
            />
          </div>

          <select
            value={dept}
            onChange={(e) => setDept(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            {DEPTS.map((d) => (
              <option key={d} value={d}>
                {d === "all" ? "All Departments" : d}
              </option>
            ))}
          </select>

          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y === "all" ? "All Years" : `Year ${y}`}
              </option>
            ))}
          </select>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-16 gap-3 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
            <span className="text-sm">Loading vacated students...</span>
          </div>
        ) : errorMsg ? (
          <div className="flex items-center justify-center py-16 gap-3 text-rose-500 px-4">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span className="text-sm">{errorMsg}</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center px-4">
            <UserMinus className="w-10 h-10 text-slate-300 dark:text-slate-600 mb-3" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              No vacated students found
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Students marked as vacated from Student Allocation will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="p-4 font-semibold">Student</th>
                    <th className="p-4 font-semibold">Student No.</th>
                    <th className="p-4 font-semibold">Register No.</th>
                    <th className="p-4 font-semibold">Department</th>
                    <th className="p-4 font-semibold">Hostel</th>
                    <th className="p-4 font-semibold">Previous Room</th>
                    <th className="p-4 font-semibold">Vacated Date</th>
                    <th className="p-4 font-semibold">Vacated By</th>
                    <th className="p-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((row) => (
                    <tr
                      key={row.id || row.student_id}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="p-4 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={row.name} src={row.photo_url} size="sm" />
                          <span className="font-bold text-slate-900 dark:text-white">
                            {row.name}
                          </span>
                        </div>
                      </td>
                      <td className="p-4 font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {row.student_id || row.id}
                      </td>
                      <td className="p-4 font-mono font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {row.reg_no || "—"}
                      </td>
                      <td className="p-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {row.department} · Year {row.year}
                      </td>
                      <td className="p-4 whitespace-nowrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {row.hostel_label || "—"}
                        </span>
                      </td>
                      <td className="p-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {row.previous_room_number
                          ? row.previous_floor
                            ? `${row.previous_floor} · ${row.previous_room_number}`
                            : row.previous_room_number
                          : "—"}
                      </td>
                      <td className="p-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {fmtDate(row.vacated_at)}
                      </td>
                      <td className="p-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {row.vacated_by_name || row.vacated_by || "—"}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => openDeleteDialog(row)}
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                          Delete Student
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((row) => (
                <div key={`card-${row.id || row.student_id}`} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={row.name} src={row.photo_url} size="sm" />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {row.name}
                        </p>
                        <p className="text-xs font-mono text-indigo-600 dark:text-indigo-400">
                          {row.student_id || row.id}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                      {row.hostel_label || "—"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400 pt-1">
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Reg No.</span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{row.reg_no || "—"}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Department</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">{row.department} · Year {row.year}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Previous Room</span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {row.previous_room_number || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Vacated Date</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">{fmtDate(row.vacated_at)}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase text-slate-400 block">Vacated By Warden</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {row.vacated_by_name || row.vacated_by || "—"}
                      </span>
                    </div>
                  </div>
                  <div className="pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      className="w-full"
                      onClick={() => openDeleteDialog(row)}
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                      Delete Student
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* Permanent Deletion Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={closeDeleteDialog}
        title="Confirm Permanent Student Deletion"
        size="md"
      >
        {deleteTarget && (
          <div className="space-y-4 text-sm">
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold text-red-800 dark:text-red-200 leading-relaxed">
                This action permanently deletes the selected student&apos;s records from the database. This operation cannot be undone.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <span className="text-slate-400 block">Student Name</span>
                <span className="font-bold text-slate-900 dark:text-white">{deleteTarget.name}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Student Number</span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                  {deleteTarget.student_id || deleteTarget.id}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Register Number</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {deleteTarget.reg_no || "—"}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Department & Year</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {deleteTarget.department} · Year {deleteTarget.year}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Hostel</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {deleteTarget.hostel_label || "—"}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Previous Room Number</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {deleteTarget.previous_room_number || "—"}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-slate-400 block">Vacating Date</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {fmtDate(deleteTarget.vacated_at)}
                </span>
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                disabled={isDeleting}
                className="mt-0.5 rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>
                I understand that this permanently deletes the student&apos;s personal account and records and cannot be undone.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="ghost" size="sm" onClick={closeDeleteDialog} disabled={isDeleting}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={!confirmChecked || isDeleting}
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                    Confirm Permanent Delete
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
