"use client";

import React, { useState } from "react";
import { useSafeSearchParams } from "@/hooks/useSafeSearchParams.js";
import {
  Users,
  Search,
  Download,
  Phone,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";
import { Button } from "@/components/ui/Button.jsx";
import { Input } from "@/components/ui/Input.jsx";
import { Select } from "@/components/ui/Select.jsx";
import { StatusChip } from "@/components/ui/StatusChip.jsx";
import { Avatar } from "@/components/ui/Avatar.jsx";
import { Drawer } from "@/components/ui/Drawer.jsx";
import { Tabs } from "@/components/ui/Tabs.jsx";
import { Skeleton } from "@/components/ui/Skeleton.jsx";
import { useAuth } from "@/hooks/use-auth.js";
import { useDeptStudents, useDeptStudent } from "@/hooks/queries/useDepartment.js";
import { formatDate } from "@/lib/utils/format.js";
import { cn } from "@/lib/utils/cn.js";
import { toast } from "sonner";

function getCampusPresenceDisplay(campusStatus) {
  if (campusStatus === "overdue") {
    return {
      label: "Overdue Curfew",
      className:
        "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
    };
  }
  if (campusStatus === "out") {
    return {
      label: "Outside Campus",
      className:
        "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
    };
  }
  return {
    label: "In Campus",
    className:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  };
}

export function DepartmentStudents({ role = "staff" }) {
  const searchParams = useSafeSearchParams();
  const initialStudentId = searchParams.get("student");

  const { user } = useAuth();
  const isHod = role === "hod";
  const deptCode = user?.dept || user?.department || "CSE";
  const assignedYears = user?.assignedYears || [];

  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [yearFilter, setYearFilter] = useState("all");
  const [floorFilter, setFloorFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") || "all");

  // Query hook
  const { data: students = [], isLoading } = useDeptStudents({
    search: searchTerm,
    year: yearFilter,
    floor: floorFilter,
    campusStatus: statusFilter,
  });

  // Drawer state
  const [drawerStudentId, setDrawerStudentId] = useState(initialStudentId || null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(Boolean(initialStudentId));
  const [drawerTab, setDrawerTab] = useState("profile");

  // Fetch scoped student details if drawer opened
  const {
    data: studentDetail,
    isLoading: isDetailLoading,
    error: detailError,
  } = useDeptStudent(drawerStudentId);

  const handleOpenStudent = (id) => {
    setDrawerStudentId(id);
    setIsDrawerOpen(true);
  };

  const handleCloseDrawer = () => {
    setIsDrawerOpen(false);
    setDrawerStudentId(null);
  };

  const hasActiveFilters =
    Boolean(searchTerm) ||
    yearFilter !== "all" ||
    floorFilter !== "all" ||
    statusFilter !== "all";

  // CSV Export
  const handleExportCSV = () => {
    if (!students || students.length === 0) {
      toast.error("No students available to export");
      return;
    }

    const headers = [
      "Student ID",
      "Register Number",
      "Name",
      "Department",
      "Year",
      "Floor",
      "Room",
      "Campus Presence",
      "Late Returns (90D)",
      "Student Phone",
      "Guardian Name",
      "Guardian Phone",
    ];

    const rows = students.map((s) => [
      `"${s.studentId || ""}"`,
      `"${s.regNo || ""}"`,
      `"${s.name || ""}"`,
      `"${s.department || ""}"`,
      `"Year ${s.year || ""}"`,
      `"${s.floorLabel || s.floor || ""}"`,
      `"${s.roomNo || s.room || ""}"`,
      `"${getCampusPresenceDisplay(s.campusStatus).label}"`,
      `"${s.lateReturnsCount || 0}"`,
      `"${s.phone || ""}"`,
      `"${s.guardianName || ""}"`,
      `"${s.guardianPhone || ""}"`,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateStr = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute("download", `DMI_${deptCode}_Students_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(`Exported ${students.length} students to CSV`);
  };

  return (
    <div className="space-y-5">
      <PageHeader title={`Department Students (${deptCode})`}>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={Download}
            onClick={handleExportCSV}
            className="text-xs"
          >
            Export CSV
          </Button>
        </div>
      </PageHeader>

      {/* Filters & Search Bar */}
      <Card className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          {/* Left: Three Filter Controls */}
          <div className="grid grid-cols-3 sm:flex sm:items-center gap-2 w-full lg:w-auto">
            <div className="min-w-0 sm:w-36">
              <Select
                aria-label="Filter by academic year"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="text-xs h-9 rounded-xl px-2.5 pr-7 sm:px-3 sm:pr-8"
              >
                <option value="all">All Years</option>
                {(!isHod && assignedYears.length > 0 ? assignedYears : [1, 2, 3, 4]).map((yr) => (
                  <option key={yr} value={yr}>
                    Year {yr}
                  </option>
                ))}
              </Select>
            </div>

            <div className="min-w-0 sm:w-36">
              <Select
                aria-label="Filter by hostel floor"
                value={floorFilter}
                onChange={(e) => setFloorFilter(e.target.value)}
                className="text-xs h-9 rounded-xl px-2.5 pr-7 sm:px-3 sm:pr-8"
              >
                <option value="all">All Floors</option>
                <option value="GF">Ground Floor</option>
                <option value="F2">2nd Floor</option>
                <option value="F3">3rd Floor</option>
                <option value="F4">4th Floor</option>
              </Select>
            </div>

            <div className="min-w-0 sm:w-40">
              <Select
                aria-label="Filter by campus presence"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs h-9 rounded-xl px-2.5 pr-7 sm:px-3 sm:pr-8"
              >
                <option value="all">All Presence</option>
                <option value="in_campus">In Campus</option>
                <option value="out">Outside Campus</option>
                <option value="overdue">Overdue Curfew</option>
              </Select>
            </div>
          </div>

          {/* Right: Search Bar */}
          <div className="w-full lg:w-72 xl:w-80 lg:ml-auto">
            <Input
              placeholder="Search name, ID, register #, room..."
              leftIcon={Search}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="text-xs h-9 rounded-xl"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Showing <strong>{students.length}</strong>{" "}
            {students.length === 1 ? "resident" : "residents"} ({deptCode})
          </span>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm("");
                setYearFilter("all");
                setFloorFilter("all");
                setStatusFilter("all");
              }}
              className="text-primary hover:underline text-xs font-semibold"
            >
              Reset Filters
            </button>
          )}
        </div>
      </Card>

      {/* Student Cards Listing */}
      {isLoading ? (
        <div className="space-y-2.5">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : students.length === 0 ? (
        <div className="py-14 text-center bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 text-slate-400 text-xs shadow-2xs">
          <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p className="font-semibold text-slate-700 dark:text-slate-300">No students match current filters</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Try clearing your search query or resetting filters.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {students.map((student) => {
            const presence = getCampusPresenceDisplay(student.campusStatus);
            const roomDisplay = student.roomNo || student.roomNumber || student.room || "—";
            const deptDisplay = student.department || student.dept || deptCode;

            return (
              <div
                key={student.id}
                onClick={() => handleOpenStudent(student.id)}
                className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 p-3.5 sm:px-4 sm:py-3.5 shadow-2xs transition cursor-pointer"
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 items-start md:items-center">
                  {/* 1. Student Identity (Left) */}
                  <div className="md:col-span-4 flex items-center gap-3 min-w-0">
                    <Avatar
                      name={student.name}
                      src={student.photoUrl || student.photo || student.avatar}
                      size="md"
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {student.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {student.studentId} • Reg: {student.regNo || "—"}
                      </p>
                    </div>
                  </div>

                  {/* 2. Academic Info */}
                  <div className="md:col-span-2 text-xs">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 block font-semibold">
                      Academic
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {deptDisplay} · Year {student.year}
                    </span>
                  </div>

                  {/* 3. Hostel Allocation */}
                  <div className="md:col-span-2 text-xs">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 block font-semibold">
                      Hostel Room
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Room {roomDisplay}
                    </span>
                    {student.floor && (
                      <span className="block text-[11px] text-slate-400">{student.floor}</span>
                    )}
                  </div>

                  {/* 4. Campus Presence */}
                  <div className="md:col-span-3 flex flex-col items-start gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold md:hidden">
                      Campus Presence
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border",
                        presence.className
                      )}
                    >
                      {presence.label}
                    </span>
                    {student.lateReturnsCount > 0 && (
                      <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                        {student.lateReturnsCount} late {student.lateReturnsCount === 1 ? "return" : "returns"} (90d)
                      </span>
                    )}
                  </div>

                  {/* 5. Details Action (Right) */}
                  <div
                    className="md:col-span-1 flex items-center justify-end"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenStudent(student.id)}
                      className="h-8 text-xs px-3 font-semibold"
                    >
                      Details
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Slide-out Read-Only Student Drawer */}
      <Drawer
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
        title={studentDetail?.name || "Resident Details"}
        width="max-w-lg"
      >
        {detailError ? (
          <div className="p-6 text-center space-y-3">
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              Unauthorized Student Access
            </h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {detailError.message || "This student record belongs outside your department or assigned academic years."}
            </p>
            <Button size="sm" variant="outline" onClick={handleCloseDrawer} className="mt-2 text-xs">
              Close Panel
            </Button>
          </div>
        ) : isDetailLoading ? (
          <div className="p-6 space-y-4">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        ) : studentDetail ? (
          <div className="space-y-4">
            {/* Profile Header */}
            <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800">
              <Avatar
                name={studentDetail.name}
                src={studentDetail.photo || studentDetail.photoDataUrl}
                size="lg"
              />
              <div className="min-w-0">
                <h4 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {studentDetail.name}
                </h4>
                <p className="text-xs text-slate-500 font-mono">
                  {studentDetail.studentId} • Reg: {studentDetail.regNo || "—"}
                </p>
                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                  <span className="text-[11px] px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 font-semibold">
                    {studentDetail.department} • Year {studentDetail.year}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-primary/10 text-primary font-semibold">
                    Room {studentDetail.roomNo || studentDetail.room || "—"}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-medium text-slate-600 dark:text-slate-300">
                    {studentDetail.floor || studentDetail.floorLabel || "Hostel Floor"}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Contact Buttons */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              {studentDetail.phone && (
                <a
                  href={`tel:${studentDetail.phone}`}
                  className="flex items-center justify-center gap-1.5 p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-semibold"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Call Resident</span>
                </a>
              )}
              {studentDetail.guardianPhone && (
                <a
                  href={`tel:${studentDetail.guardianPhone}`}
                  className="flex items-center justify-center gap-1.5 p-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold"
                >
                  <Phone className="w-3.5 h-3.5 text-rose-500" />
                  <span>Call Guardian</span>
                </a>
              )}
            </div>

            {/* Drawer Tabs */}
            <Tabs
              tabs={[
                { id: "profile", label: "Profile" },
                { id: "passes", label: `Pass History (${studentDetail.passes?.length || 0})` },
                { id: "activity", label: "Curfew & Incidents" },
              ]}
              activeTab={drawerTab}
              onChange={setDrawerTab}
            />

            {/* Tab 1: Profile */}
            {drawerTab === "profile" && (
              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Academic & Hostel Registration
                  </span>
                  <div className="grid grid-cols-2 gap-3 text-slate-700 dark:text-slate-300">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Academic Batch</span>
                      <strong className="font-semibold">{studentDetail.batch || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Programme & Section</span>
                      <strong className="font-semibold">
                        {studentDetail.programme || "B.E."} ({studentDetail.section || "A"})
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Hostel Floor</span>
                      <strong className="font-semibold">{studentDetail.floor || studentDetail.floorLabel || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Room Number</span>
                      <strong className="font-semibold">
                        Room {studentDetail.roomNo || studentDetail.room || "—"}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Guardian Contact Details
                  </span>
                  <div className="space-y-1.5 text-slate-700 dark:text-slate-300">
                    <p className="font-medium">
                      {studentDetail.guardianName || "—"} ({studentDetail.guardianRelation || "Parent"})
                    </p>
                    <p className="font-mono text-slate-600 dark:text-slate-400">
                      Primary: {studentDetail.guardianPhone || "—"}
                    </p>
                    {studentDetail.guardianAltPhone && (
                      <p className="font-mono text-slate-500 text-[11px]">
                        Alt: {studentDetail.guardianAltPhone}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
                      Permanent Address: {studentDetail.address || "—"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Pass History */}
            {drawerTab === "passes" && (
              <div className="space-y-3 text-xs">
                {studentDetail.passes && studentDetail.passes.length > 0 ? (
                  studentDetail.passes.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 dark:text-white">{p.type}</span>
                        <StatusChip status={p.status} size="sm" />
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 text-xs">
                        <strong>Destination:</strong> {p.destination}
                      </p>
                      <p className="text-[11px] text-slate-500 line-clamp-2">
                        <strong>Reason:</strong> {p.reason}
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span>Applied: {formatDate(p.appliedAt)}</span>
                        <span>Pass #{p.passNumber || p.id}</span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-center text-slate-400 py-8 text-xs">
                    No outpasses found on record for this student resident.
                  </p>
                )}
              </div>
            )}

            {/* Tab 3: Curfew & Incidents */}
            {drawerTab === "activity" && (
              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Hostel Curfew & Movement Summary
                  </span>
                  <div className="grid grid-cols-2 gap-2 text-slate-700 dark:text-slate-300">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Late Returns (90D)</span>
                      <strong className="text-base font-bold text-rose-600">
                        {studentDetail.lateReturnsCount || 0}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Campus Presence</span>
                      <strong className="text-sm font-bold text-slate-900 dark:text-white">
                        {getCampusPresenceDisplay(studentDetail.campusStatus).label}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}

export default DepartmentStudents;
