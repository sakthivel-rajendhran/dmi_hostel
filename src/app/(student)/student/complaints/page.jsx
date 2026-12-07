"use client";

import React, { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileImage,
  History,
  MapPin,
  MessageSquareWarning,
  RotateCcw,
  Send,
  Wrench,
  X,
  Eye,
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

export default function StudentComplaintsPage() {
  const searchParams = useSafeSearchParams();
  const requestedId = searchParams.get("id");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [complaints, setComplaints] = useState([]);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [reopening, setReopening] = useState(false);

  const fetchComplaints = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/complaints?limit=50", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setComplaints(json.data || []);
      }
    } catch {
      toast.error("Failed to load your complaints.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  const fetchComplaintDetail = useCallback(async (id) => {
    if (!id) return;
    setSelectedId(id);
    setLoadingDetail(true);
    setReopenOpen(false);
    setReopenReason("");
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(id)}`, { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setDetail(json.data);
      } else {
        toast.error(json.message || "Unable to load complaint details.");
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
      void fetchComplaintDetail(requestedId);
    }, 0);
    return () => clearTimeout(t);
  }, [requestedId, fetchComplaintDetail]);

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(String(file.type).toLowerCase())) {
      e.target.value = "";
      toast.error("Only JPG, PNG, or WEBP images are allowed.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image size must be 5 MB or less.");
      return;
    }
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const clearPhoto = () => {
    setPhotoFile(null);
    setPhotoPreview("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || title.trim().length < 3) {
      toast.error("Please enter a complaint title (at least 3 characters).");
      return;
    }
    if (!description.trim() || description.trim().length < 5) {
      toast.error("Please enter a detailed description.");
      return;
    }
    if (!location.trim()) {
      toast.error("Please specify the location of the problem.");
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("title", title.trim());
      fd.append("description", description.trim());
      fd.append("location", location.trim());
      if (photoFile) fd.append("photo", photoFile);

      const res = await fetch("/api/complaints", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.message || "Failed to submit complaint.");
        return;
      }

      toast.success(json.message || "Complaint submitted successfully!");
      setTitle("");
      setDescription("");
      clearPhoto();
      await fetchComplaints();
    } catch {
      toast.error("Network error while submitting complaint.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReopen = async () => {
    if (!detail?.id) return;
    if (!reopenReason.trim()) {
      toast.error("Please enter a reason for reopening this complaint.");
      return;
    }
    setReopening(true);
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(detail.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reopen", reopenReason: reopenReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.message || "Failed to reopen complaint.");
        return;
      }
      toast.success(json.message || "Complaint reopened.");
      setReopenOpen(false);
      setReopenReason("");
      await Promise.all([fetchComplaints(), fetchComplaintDetail(detail.id)]);
    } catch {
      toast.error("Network error while reopening complaint.");
    } finally {
      setReopening(false);
    }
  };

  const complaintPhotos = (detail?.attachments || []).filter((a) => a.fileType === "complaint_photo");
  const resolutionPhotos = (detail?.attachments || []).filter((a) => a.fileType === "resolution_photo");

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Hostel Complaints
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Report hostel maintenance, utility, or facility issues directly to your assigned Warden.
          </p>
        </div>
      </div>

      {/* Submit Complaint Form */}
      <Card className="p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <MessageSquareWarning className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Submit a New Complaint
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your complaint will be routed automatically to your assigned Hostel Warden.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Complaint Title <span className="text-red-500">*</span>
              </label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Short summary of the issue (e.g. Ceiling fan not working)"
                maxLength={200}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Location <span className="text-red-500">*</span>
              </label>
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Room 204 / 2nd Floor Washroom"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Detailed Description <span className="text-red-500">*</span>
            </label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Describe the issue clearly, when it started, and any helpful details..."
              required
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Photo Attachment (Optional, JPG/PNG/WEBP, max 5 MB)
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                  <FileImage className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>{photoFile ? "Change Photo" : "Upload Photo"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handlePhotoChange}
                  />
                </label>
                {photoPreview && (
                  <div className="flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photoPreview}
                      alt="Complaint preview"
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={clearPhoto}
                      className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      title="Remove photo"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <Button type="submit" disabled={submitting} className="sm:self-end">
              <Send className="w-4 h-4 mr-2" />
              {submitting ? "Submitting..." : "Submit Complaint"}
            </Button>
          </div>
        </form>
      </Card>

      {/* My Complaints Tracking Section */}
      <Card className="p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              My Complaints
            </h2>
          </div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {complaints.length} total
          </span>
        </div>

        {loadingList ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : complaints.length === 0 ? (
          <EmptyState
            title="No complaints submitted yet"
            description="When you submit a hostel complaint using the form above, you can track its status and Warden updates here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500 dark:text-slate-400">
                  <th className="py-3 pr-4 font-semibold">Complaint ID</th>
                  <th className="py-3 pr-4 font-semibold">Title & Category</th>
                  <th className="py-3 pr-4 font-semibold">Priority</th>
                  <th className="py-3 pr-4 font-semibold">Status</th>
                  <th className="py-3 pr-4 font-semibold">Assigned Warden</th>
                  <th className="py-3 pr-4 font-semibold">Submitted</th>
                  <th className="py-3 pr-4 font-semibold">Last Updated</th>
                  <th className="py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {complaints.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => fetchComplaintDetail(c.id)}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 pr-4 font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                      {c.complaintNumber}
                    </td>
                    <td className="py-3.5 pr-4">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{c.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{c.category}</p>
                    </td>
                    <td className="py-3.5 pr-4 whitespace-nowrap">
                      <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-semibold", PRIORITY_STYLES[c.priority])}>
                        {c.priority}
                      </span>
                    </td>
                    <td className="py-3.5 pr-4 whitespace-nowrap">
                      <span className={cn("px-2.5 py-1 rounded-full text-xs font-semibold border", STATUS_STYLES[c.status])}>
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {c.assignedWardenName || "Hostel Warden"}
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(c.createdAt)}
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(c.updatedAt)}
                    </td>
                    <td className="py-3.5 text-right whitespace-nowrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          fetchComplaintDetail(c.id);
                        }}
                      >
                        <Eye className="w-3.5 h-3.5 mr-1.5" />
                        View
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Complaint Details Modal */}
      <Modal
        isOpen={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setDetail(null);
        }}
        title={detail ? `Complaint ${detail.complaintNumber}` : "Complaint Details"}
        size="lg"
      >
        {loadingDetail || !detail ? (
          <div className="space-y-3 py-4">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{detail.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
              <div>
                <p className="text-slate-400">Assigned Warden</p>
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  {detail.assignedWardenName || "Hostel Warden"}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Location</p>
                <p className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                  {detail.location}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Room Number</p>
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  {detail.roomNumber || "N/A"}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Description
              </h4>
              <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                {detail.description}
              </p>
            </div>

            {complaintPhotos.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Uploaded Complaint Photo
                </h4>
                <div className="flex flex-wrap gap-3">
                  {complaintPhotos.map((att) => (
                    <a
                      key={att.id}
                      href={att.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={att.fileUrl}
                        alt="Complaint attachment"
                        className="max-h-48 object-cover"
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {(detail.wardenRemarks || detail.resolutionDescription || detail.rejectionReason) && (
              <div className="space-y-2.5 p-3.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40">
                {detail.wardenRemarks && (
                  <div>
                    <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">Warden Remarks</p>
                    <p className="text-slate-700 dark:text-slate-200 mt-0.5">{detail.wardenRemarks}</p>
                  </div>
                )}
                {detail.resolutionDescription && (
                  <div>
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Resolution Details
                    </p>
                    <p className="text-slate-700 dark:text-slate-200 mt-0.5">{detail.resolutionDescription}</p>
                  </div>
                )}
                {detail.rejectionReason && (
                  <div>
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" /> Rejection Reason
                    </p>
                    <p className="text-slate-700 dark:text-slate-200 mt-0.5">{detail.rejectionReason}</p>
                  </div>
                )}
              </div>
            )}

            {resolutionPhotos.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-2">
                  Resolution Photo
                </h4>
                <div className="flex flex-wrap gap-3">
                  {resolutionPhotos.map((att) => (
                    <a
                      key={att.id}
                      href={att.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-xl overflow-hidden border border-emerald-200 dark:border-emerald-800"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={att.fileUrl}
                        alt="Resolution attachment"
                        className="max-h-48 object-cover"
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Reopen Resolved Complaint */}
            {detail.status === "Resolved" && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                {!reopenOpen ? (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Issue still not fixed? You can reopen this complaint.
                    </p>
                    <Button variant="outline" size="sm" onClick={() => setReopenOpen(true)}>
                      <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                      Reopen Complaint
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2.5 bg-orange-50/70 dark:bg-orange-950/20 p-3.5 rounded-xl border border-orange-200 dark:border-orange-900/50">
                    <label className="block text-xs font-semibold text-orange-800 dark:text-orange-300">
                      Reason for Reopening <span className="text-red-500">*</span>
                    </label>
                    <Textarea
                      value={reopenReason}
                      onChange={(e) => setReopenReason(e.target.value)}
                      rows={2}
                      placeholder="Explain why the issue still persists..."
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setReopenOpen(false)}>
                        Cancel
                      </Button>
                      <Button size="sm" onClick={handleReopen} disabled={reopening}>
                        {reopening ? "Reopening..." : "Confirm Reopen"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Status History */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" /> Status History
              </h4>
              <div className="space-y-2.5">
                {(detail.history || []).map((h) => (
                  <div
                    key={h.id}
                    className="flex items-start gap-3 text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800"
                  >
                    <Clock className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {h.previousStatus ? `${h.previousStatus} → ${h.newStatus}` : h.newStatus}
                        </span>
                        <span className="text-slate-400">{formatDateTime(h.createdAt)}</span>
                      </div>
                      {h.remarks && (
                        <p className="text-slate-600 dark:text-slate-300 mt-0.5">{h.remarks}</p>
                      )}
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        By {h.performedByName || h.performedBy} ({h.performedByRole})
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
