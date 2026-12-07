"use client";

import React, { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileImage,
  History,
  MapPin,
  MessageSquarePlus,
  Play,
  Search,
  ShieldAlert,
  User,
  X,
  XCircle,
  CheckCircle2,
} from "lucide-react";
import { useSafeSearchParams } from "@/hooks/useSafeSearchParams.js";
import { formatDateTime } from "@/lib/utils/format.js";
import { Card } from "@/components/ui/Card.jsx";
import { Button } from "@/components/ui/Button.jsx";
import { Input } from "@/components/ui/Input.jsx";
import { Textarea } from "@/components/ui/Textarea.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { Skeleton } from "@/components/ui/Skeleton.jsx";
import { EmptyState } from "@/components/ui/EmptyState.jsx";
import { cn } from "@/lib/utils/cn.js";

const CATEGORIES = [
  "Electrical Problems",
  "Plumbing Problems",
  "Water Supply Problems",
  "Bathroom / Toilet Problems",
  "Room Maintenance",
  "Furniture Problems",
  "Cleaning / Housekeeping",
  "Internet / Wi-Fi Problems",
  "Food / Mess Problems",
  "Safety and Security",
  "Pest Control",
  "Other",
];

const PRIORITIES = ["Low", "Medium", "High", "Urgent"];
const STATUSES = ["Submitted", "Under Review", "In Progress", "Resolved", "Reopened", "Rejected"];

const STATUS_STYLES = {
  Submitted: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
  "Under Review": "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60",
  "In Progress": "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
  Resolved: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
  Reopened: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60",
  Rejected: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/60",
};

const PRIORITY_STYLES = {
  Low: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  Medium: "bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
  High: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  Urgent: "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300",
};

export default function WardenComplaintsPage() {
  const searchParams = useSafeSearchParams();
  const requestedId = searchParams.get("id");

  const [complaints, setComplaints] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    newComplaints: 0,
    underReview: 0,
    inProgress: 0,
    resolved: 0,
    urgent: 0,
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [priority, setPriority] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [remarks, setRemarks] = useState("");
  const [resolutionDescription, setResolutionDescription] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [resolutionPhoto, setResolutionPhoto] = useState(null);
  const [resolutionPreview, setResolutionPreview] = useState("");
  const [actionMode, setActionMode] = useState("none"); // 'none' | 'under_review' | 'in_progress' | 'resolve' | 'reject'
  const [acting, setActing] = useState(false);

  const fetchComplaints = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (category !== "ALL") qs.set("category", category);
      if (priority !== "ALL") qs.set("priority", priority);
      if (status !== "ALL") qs.set("status", status);
      if (dateFilter) qs.set("date", dateFilter);
      qs.set("page", String(page));
      qs.set("limit", "10");

      const res = await fetch(`/api/complaints?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setComplaints(json.data || []);
        if (json.stats) setStats(json.stats);
        if (json.pagination) setPagination(json.pagination);
      } else {
        toast.error(json.message || "Failed to load complaints.");
      }
    } catch {
      toast.error("Failed to fetch complaints.");
    } finally {
      setLoading(false);
    }
  }, [search, category, priority, status, dateFilter, page]);

  const fetchDetail = useCallback(async (id) => {
    if (!id) return;
    setSelectedId(id);
    setLoadingDetail(true);
    setActionMode("none");
    setRemarks("");
    setResolutionDescription("");
    setRejectionReason("");
    setResolutionPhoto(null);
    setResolutionPreview("");
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(id)}`, { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setDetail(json.data);
      } else {
        toast.error(json.message || "Unable to view complaint.");
        setSelectedId(null);
      }
    } catch {
      toast.error("Failed to load complaint details.");
      setSelectedId(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchComplaints();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchComplaints]);

  useEffect(() => {
    if (!requestedId) return;
    const t = setTimeout(() => {
      void fetchDetail(requestedId);
    }, 0);
    return () => clearTimeout(t);
  }, [requestedId, fetchDetail]);

  const handleResolutionPhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Only JPG, PNG, or WEBP images are allowed.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image size must be 5 MB or less.");
      return;
    }
    setResolutionPhoto(file);
    setResolutionPreview(URL.createObjectURL(file));
  };

  const runAction = async (action) => {
    if (!detail?.id) return;

    if (action === "add_update" && !remarks.trim()) {
      toast.error("Please enter investigation remarks before saving an update.");
      return;
    }
    if (action === "resolve" && !resolutionDescription.trim()) {
      toast.error("Resolution description is required before marking as Resolved.");
      return;
    }
    if (action === "reject" && !rejectionReason.trim()) {
      toast.error("Please provide a mandatory rejection reason.");
      return;
    }

    setActing(true);
    try {
      let res;
      if (action === "resolve" && resolutionPhoto) {
        const fd = new FormData();
        fd.append("action", "resolve");
        fd.append("resolutionDescription", resolutionDescription.trim());
        if (remarks.trim()) fd.append("remarks", remarks.trim());
        fd.append("photo", resolutionPhoto);
        res = await fetch(`/api/complaints/${encodeURIComponent(detail.id)}`, {
          method: "PATCH",
          body: fd,
        });
      } else {
        res = await fetch(`/api/complaints/${encodeURIComponent(detail.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            remarks: remarks.trim(),
            resolutionDescription: resolutionDescription.trim(),
            rejectionReason: rejectionReason.trim(),
          }),
        });
      }

      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.message || "Failed to update complaint.");
        return;
      }

      toast.success(json.message || "Complaint updated.");
      await Promise.all([fetchComplaints(), fetchDetail(detail.id)]);
    } catch {
      toast.error("Network error while updating complaint.");
    } finally {
      setActing(false);
    }
  };

  const summaryCards = [
    { label: "Total Complaints", value: stats.total },
    { label: "New Complaints", value: stats.newComplaints },
    { label: "Under Review", value: stats.underReview },
    { label: "Resolved", value: stats.resolved },
  ];

  const isLegacyNonSequential = (h) => {
    if (!h.previousStatus) return false;
    const validPairs = new Set([
      "Submitted->Under Review",
      "Reopened->Under Review",
      "Under Review->In Progress",
      "In Progress->Resolved",
      "Resolved->Reopened",
      "Submitted->Rejected",
      "Reopened->Rejected",
      "Under Review->Rejected",
      "In Progress->Rejected",
    ]);
    if (h.previousStatus === h.newStatus && h.action === "WARDEN_REMARK_ADDED") return false;
    return !validPairs.has(`${h.previousStatus}->${h.newStatus}`);
  };

  const complaintPhotos = (detail?.attachments || []).filter((a) => a.fileType === "complaint_photo");
  const resolutionPhotos = (detail?.attachments || []).filter((a) => a.fileType === "resolution_photo");

  return (
    <div className="space-y-4 pb-8">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
          Complaint Management
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Review, investigate, and resolve hostel complaints submitted by students in your assigned hostel.
        </p>
      </div>

      {/* Compact 4-Card Summary Row (Text & Numbers Only) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {summaryCards.map((card) => (
          <Card key={card.label} className="p-3.5 flex flex-col justify-between">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{card.value}</p>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <Card className="p-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search Complaint ID, Student Name, or Student ID..."
              className="pl-9"
            />
          </div>

          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <Input
            type="date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Complaint List */}
      <Card className="p-3.5 sm:p-4">
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : complaints.length === 0 ? (
          <EmptyState
            title="No matching complaints found"
            description="Adjust your search or filters, or wait for students in your hostel to submit complaints."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 font-semibold">Complaint ID</th>
                    <th className="py-2.5 pr-3 font-semibold">Student</th>
                    <th className="py-2.5 pr-3 font-semibold">Dept / Year / Room</th>
                    <th className="py-2.5 pr-3 font-semibold">Category & Title</th>
                    <th className="py-2.5 pr-3 font-semibold">Priority</th>
                    <th className="py-2.5 pr-3 font-semibold">Submitted</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {complaints.map((c) => (
                    <tr
                      key={c.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {c.complaintNumber}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{c.studentName || "Student"}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{c.studentId}</p>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {c.department || "—"} · Yr {c.year || "—"} · Rm {c.roomNumber || "N/A"}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{c.title}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{c.category}</p>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span className={cn("px-2 py-0.5 rounded-full text-[11px] font-semibold", PRIORITY_STYLES[c.priority])}>
                          {c.priority}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(c.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span className={cn("px-2.5 py-0.5 rounded-full text-[11px] font-semibold border", STATUS_STYLES[c.status])}>
                          {c.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <Button size="sm" variant="outline" onClick={() => fetchDetail(c.id)}>
                          <Eye className="w-3.5 h-3.5 mr-1.5" />
                          View Details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="w-4 h-4 mr-1" />
                  Prev
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Complaint Details & Management Modal */}
      <Modal
        isOpen={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setDetail(null);
        }}
        title={detail ? `Manage Complaint ${detail.complaintNumber}` : "Complaint Details"}
        size="lg"
      >
        {loadingDetail || !detail ? (
          <div className="space-y-3 py-4">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <div className="space-y-5 text-sm">
            {/* Student Information */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <User className="w-3.5 h-3.5 text-indigo-600" />
                Student Information
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-slate-400">Name</p>
                  <p className="font-semibold text-slate-900 dark:text-white">{detail.studentName}</p>
                </div>
                <div>
                  <p className="text-slate-400">Student ID</p>
                  <p className="font-semibold text-slate-900 dark:text-white">{detail.studentId}</p>
                </div>
                <div>
                  <p className="text-slate-400">Register No.</p>
                  <p className="font-semibold text-slate-900 dark:text-white">{detail.regNo || "—"}</p>
                </div>
                <div>
                  <p className="text-slate-400">Department / Year</p>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {detail.department} · Year {detail.year}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Hostel</p>
                  <p className="font-semibold text-indigo-600 dark:text-indigo-400">{detail.hostelLabel}</p>
                </div>
                <div>
                  <p className="text-slate-400">Room Number</p>
                  <p className="font-semibold text-slate-900 dark:text-white">{detail.roomNumber || "N/A"}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-slate-400">Location</p>
                  <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                    {detail.location}
                  </p>
                </div>
              </div>
            </div>

            {/* Complaint Information */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{detail.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {detail.category} · Submitted {formatDateTime(detail.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-semibold", PRIORITY_STYLES[detail.priority])}>
                    {detail.priority}
                  </span>
                  <span className={cn("px-2.5 py-1 rounded-full text-xs font-semibold border", STATUS_STYLES[detail.status])}>
                    {detail.status}
                  </span>
                </div>
              </div>

              <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                {detail.description}
              </p>

              {complaintPhotos.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Uploaded Student Photo
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {complaintPhotos.map((att) => (
                      <a key={att.id} href={att.fileUrl} target="_blank" rel="noopener noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={att.fileUrl}
                          alt="Complaint photo"
                          className="max-h-48 rounded-xl border border-slate-200 dark:border-slate-700 object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {resolutionPhotos.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 mb-2">
                    Resolution Photo
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {resolutionPhotos.map((att) => (
                      <a key={att.id} href={att.fileUrl} target="_blank" rel="noopener noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={att.fileUrl}
                          alt="Resolution photo"
                          className="max-h-48 rounded-xl border border-emerald-200 dark:border-emerald-800 object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Warden Sequential Management Actions */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-indigo-600" />
                Sequential Workflow Action
              </h4>

              {detail.status === "Resolved" || detail.status === "Rejected" ? (
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    {detail.status === "Resolved"
                      ? `Resolved on ${formatDateTime(detail.resolvedAt || detail.updatedAt)}`
                      : "Complaint Rejected (No further action)"}
                  </p>
                  {detail.resolutionDescription && (
                    <p className="text-emerald-700 dark:text-emerald-300">
                      <strong>Resolution:</strong> {detail.resolutionDescription}
                    </p>
                  )}
                  {detail.rejectionReason && (
                    <p className="text-red-700 dark:text-red-300">
                      <strong>Rejection Reason:</strong> {detail.rejectionReason}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Investigation / Maintenance Remarks
                    </label>
                    <Textarea
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      rows={2}
                      placeholder="Optional remark for status transition, or enter a note and click Save Remarks..."
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(detail.status === "Submitted" || detail.status === "Reopened") && (
                      <Button
                        size="sm"
                        disabled={acting}
                        onClick={() => setActionMode(actionMode === "under_review" ? "none" : "under_review")}
                      >
                        <Eye className="w-3.5 h-3.5 mr-1.5" />
                        Mark Under Review
                      </Button>
                    )}

                    {detail.status === "Under Review" && (
                      <Button
                        size="sm"
                        disabled={acting}
                        onClick={() => setActionMode(actionMode === "in_progress" ? "none" : "in_progress")}
                      >
                        <Play className="w-3.5 h-3.5 mr-1.5" />
                        Mark In Progress
                      </Button>
                    )}

                    {detail.status === "In Progress" && (
                      <Button
                        size="sm"
                        disabled={acting}
                        onClick={() => setActionMode(actionMode === "resolve" ? "none" : "resolve")}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                        Resolve Complaint
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      disabled={acting || !remarks.trim()}
                      onClick={() => runAction("add_update")}
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5 mr-1.5" />
                      Save Remarks
                    </Button>

                    <Button
                      size="sm"
                      variant="danger"
                      disabled={acting}
                      onClick={() => setActionMode(actionMode === "reject" ? "none" : "reject")}
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1.5" />
                      Reject
                    </Button>
                  </div>

                  {actionMode === "under_review" && (
                    <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/50 flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                        Confirm transition: {detail.status} → Under Review
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button size="sm" variant="ghost" onClick={() => setActionMode("none")} disabled={acting}>
                          Cancel
                        </Button>
                        <Button size="sm" onClick={() => runAction("under_review")} disabled={acting}>
                          {acting ? "Updating..." : "Confirm"}
                        </Button>
                      </div>
                    </div>
                  )}

                  {actionMode === "in_progress" && (
                    <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                        Confirm transition: Under Review → In Progress
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button size="sm" variant="ghost" onClick={() => setActionMode("none")} disabled={acting}>
                          Cancel
                        </Button>
                        <Button size="sm" onClick={() => runAction("in_progress")} disabled={acting}>
                          {acting ? "Updating..." : "Confirm"}
                        </Button>
                      </div>
                    </div>
                  )}

                  {actionMode === "resolve" && (
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 space-y-3">
                      <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                        Confirm transition: In Progress → Resolved
                      </p>
                      <div>
                        <label className="block text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-1">
                          Resolution Description <span className="text-red-500">*</span>
                        </label>
                        <Textarea
                          value={resolutionDescription}
                          onChange={(e) => setResolutionDescription(e.target.value)}
                          rows={2}
                          placeholder="Describe how the issue was fixed..."
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer">
                            <FileImage className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{resolutionPhoto ? "Change Resolution Photo" : "Upload Resolution Photo (Optional)"}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={handleResolutionPhotoChange}
                            />
                          </label>
                          {resolutionPreview && (
                            <div className="flex items-center gap-1">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={resolutionPreview} alt="Resolution preview" className="w-8 h-8 rounded object-cover" />
                              <button
                                type="button"
                                onClick={() => {
                                  setResolutionPhoto(null);
                                  setResolutionPreview("");
                                }}
                                className="text-slate-400 hover:text-red-600"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Button size="sm" variant="ghost" onClick={() => setActionMode("none")} disabled={acting}>
                            Cancel
                          </Button>
                          <Button size="sm" disabled={acting} onClick={() => runAction("resolve")}>
                            {acting ? "Resolving..." : "Confirm Mark Resolved"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  {actionMode === "reject" && (
                    <div className="p-3.5 rounded-xl bg-red-50/70 dark:bg-red-950/20 border border-red-200 dark:border-red-900/50 space-y-2.5">
                      <p className="text-xs font-semibold text-red-900 dark:text-red-200">
                        Confirm Rejection: {detail.status} → Rejected
                      </p>
                      <label className="block text-xs font-semibold text-red-800 dark:text-red-300">
                        Mandatory Rejection Reason <span className="text-red-500">*</span>
                      </label>
                      <Textarea
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        rows={2}
                        placeholder="Explain why this complaint is invalid or duplicate..."
                      />
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setActionMode("none")} disabled={acting}>
                          Cancel
                        </Button>
                        <Button size="sm" variant="danger" disabled={acting} onClick={() => runAction("reject")}>
                          {acting ? "Rejecting..." : "Confirm Reject"}
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Complaint History */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" /> Audit & Status History
              </h4>
              <div className="space-y-2">
                {(detail.history || []).map((h) => {
                  const legacyInvalid = isLegacyNonSequential(h);
                  return (
                    <div
                      key={h.id}
                      className="flex items-start gap-3 text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800"
                    >
                      <Clock className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {h.previousStatus ? `${h.previousStatus} → ${h.newStatus}` : h.newStatus}
                            </span>
                            {legacyInvalid && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                                Historical non-sequential transition
                              </span>
                            )}
                          </div>
                          <span className="text-slate-400">{formatDateTime(h.createdAt)}</span>
                        </div>
                        {h.remarks && <p className="text-slate-600 dark:text-slate-300 mt-0.5">{h.remarks}</p>}
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {h.action} · By {h.performedByName || h.performedBy} ({h.performedByRole})
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
