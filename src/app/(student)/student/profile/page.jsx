"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  Camera,
  Pencil,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  Info,
  ChevronRight,
  User,
  Phone,
  Mail,
  Calendar,
  Heart,
  MapPin,
  Shield,
  Building,
  ChevronDown,
  ChevronUp,
  LogOut,
} from "lucide-react";

import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth.js";
import { useMyProfile, useProfileCompleteness, useUpdateProfile } from "@/hooks/queries/useStudents.js";
import { queryKeys } from "@/hooks/queries/queryKeys.js";
import { studentProfileSchema } from "@/lib/validators.js";
import { Button } from "@/components/ui/Button.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { ProfilePhotoCropModal } from "@/components/profile/ProfilePhotoCropModal.jsx";
import { PushNotificationCard } from "@/components/student/PushNotificationCard.jsx";
import { validatePhotoFile } from "@/lib/utils/image.js";
import { calculateProfileCompletion } from "@/lib/utils/profileCompletion.js";
import { cn } from "@/lib/utils/cn.js";

const BLOOD_GROUPS = ["A+ve", "A-ve", "B+ve", "B-ve", "O+ve", "O-ve", "AB+ve", "AB-ve"];

const YEAR_DISPLAY_MAP = {
  1: "1st Year",
  2: "2nd Year",
  3: "3rd Year",
  4: "4th Year",
};

// Helper to format student display name: First name in Title Case + Surname initial with period
function formatStudentDisplayName(rawName) {
  if (!rawName || typeof rawName !== "string") return "";
  const trimmed = rawName.trim();
  if (!trimmed) return "";

  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    return parts[0].charAt(0).toUpperCase() + parts[0].slice(1).toLowerCase();
  }

  const firstName = parts[0].charAt(0).toUpperCase() + parts[0].slice(1).toLowerCase();
  const surname = parts[parts.length - 1];
  const cleanSurname = surname.replace(/[^a-zA-Z]/g, "");
  if (!cleanSurname) {
    return trimmed;
  }
  const surnameInitial = cleanSurname.charAt(0).toUpperCase() + ".";
  return `${firstName} ${surnameInitial}`;
}

// Helper to extract student initials for fallback avatar
function getInitials(rawName) {
  if (!rawName || typeof rawName !== "string") return "ST";
  const trimmed = rawName.trim();
  if (!trimmed) return "ST";
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export default function StudentProfilePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const studentId = user?.studentId || user?.id;

  const { data: profile, isLoading } = useMyProfile(studentId);
  const { data: completeness } = useProfileCompleteness(studentId);
  const updateMutation = useUpdateProfile();

  // Section Edit Modes
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isEditingParent, setIsEditingParent] = useState(false);
  const [isParentExpanded, setIsParentExpanded] = useState(true);
  const [isEditingGuardian, setIsEditingGuardian] = useState(false);
  const [isSavingSection, setIsSavingSection] = useState(null); // 'profile' | 'parent' | 'guardian' | null
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Photo Crop States
  const fileInputRef = useRef(null);
  const [showCropModal, setShowCropModal] = useState(false);
  const [selectedCropFile, setSelectedCropFile] = useState(null);
  const [pendingPhotoFile, setPendingPhotoFile] = useState(null);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  // Completion Breakdown Modal
  const [showCompletionModal, setShowCompletionModal] = useState(false);

  // Form field refs for jump-to-field from completion modal
  const yearRef = useRef(null);
  const phoneRef = useRef(null);
  const dobRef = useRef(null);
  const bloodGroupRef = useRef(null);
  const addressRef = useRef(null);
  const guardianPhoneRef = useRef(null);
  const fatherNameRef = useRef(null);
  const fatherPhoneRef = useRef(null);
  const motherNameRef = useRef(null);
  const motherPhoneRef = useRef(null);

  // React Hook Form
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { isSubmitting, isDirty, errors },
  } = useForm({
    resolver: zodResolver(studentProfileSchema),
    mode: "onChange",
    defaultValues: {
      name: "",
      year: "",
      roomNumber: "",
      phone: "",
      dob: "",
      bloodGroup: "",
      address: "",
      fatherName: "",
      fatherPhone: "",
      motherName: "",
      motherPhone: "",
      guardianName: "",
      guardianPhone: "",
    },
  });

  // Populate form with existing student profile data
  useEffect(() => {
    if (profile) {
      reset({
        name: profile.name || user?.name || "",
        year: profile.year ? String(profile.year) : "",
        roomNumber: profile.roomNumber || profile.room || profile.roomNo || "",
        phone: profile.phone || "",
        dob: profile.dob || "",
        bloodGroup: profile.bloodGroup || "",
        address: profile.address || "",
        fatherName: profile.fatherName || "",
        fatherPhone: profile.fatherPhone || "",
        motherName: profile.motherName || "",
        motherPhone: profile.motherPhone || "",
        guardianName: profile.guardianName || "",
        guardianPhone: profile.guardianPhone || "",
      });
    }
  }, [profile, user, reset]);

  // Form values watcher for real-time local completion calculation
  const watchedValues = useWatch({ control });

  // 12-Field Profile Completion Calculation from saved MySQL database record
  const completionStats = useMemo(() => {
    const stats = calculateProfileCompletion(profile || {});
    const refMap = {
      year: yearRef,
      phone: phoneRef,
      dob: dobRef,
      bloodGroup: bloodGroupRef,
      address: addressRef,
      guardianPhone: guardianPhoneRef,
    };
    const fieldsWithRefs = stats.fields.map((f) => ({
      ...f,
      ref: refMap[f.key] || null,
    }));
    return {
      ...stats,
      fields: fieldsWithRefs,
    };
  }, [profile]);

  // Handle Photo File Selection
  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";

    const validation = await validatePhotoFile(file);
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }

    setSelectedCropFile(file);
    setShowCropModal(true);
  };

  // Sync updated Cloudinary URL to local session & React Query cache
  const syncUploadedPhoto = (photoUrl) => {
    if (!photoUrl) return;
    if (typeof window !== "undefined") {
      try {
        for (const storage of [localStorage, sessionStorage]) {
          const raw = storage.getItem("dmi_auth_session_v2");
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.user) {
              parsed.user.photo = photoUrl;
              parsed.user.photoUrl = photoUrl;
              parsed.user.avatarUrl = photoUrl;
              storage.setItem("dmi_auth_session_v2", JSON.stringify(parsed));
            }
          }
        }
        window.dispatchEvent(new Event("dmi_session_updated"));
      } catch {
        // Ignore storage sync errors
      }
    }
    queryClient.invalidateQueries({ queryKey: queryKeys.students.detail(studentId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.students.completeness(studentId) });
  };

  // Confirm Cropped Photo
  const handleConfirmCrop = (data) => {
    setPendingPhotoFile(data.blob);
    setPendingPhotoPreview(data.dataUrl);
    setShowCropModal(false);
    toast.success("Preview ready! Click Upload to save your new profile photo.");
  };

  // Upload Selected Photo directly to Cloudinary & MySQL without requiring other edits
  const handleUploadPendingPhoto = async () => {
    if (!pendingPhotoFile || isUploadingPhoto || isSavingSection) return;
    try {
      setIsUploadingPhoto(true);
      const formData = new FormData();
      formData.append("file", pendingPhotoFile, "profile-photo.jpg");

      const uploadRes = await fetch("/api/student/photo", {
        method: "POST",
        body: formData,
      });

      const uploadJson = await uploadRes.json();
      if (!uploadRes.ok || !uploadJson.ok || !uploadJson.url) {
        throw new Error(uploadJson.message || "Failed to upload profile photo.");
      }

      syncUploadedPhoto(uploadJson.url);
      setPendingPhotoFile(null);
      setPendingPhotoPreview(null);
      toast.success("Profile photo uploaded successfully!");
    } catch (err) {
      toast.error(err.message || "Failed to upload profile photo.");
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleCancelPendingPhoto = () => {
    if (isUploadingPhoto) return;
    setPendingPhotoFile(null);
    setPendingPhotoPreview(null);
  };

  // Jump to specific field from completion modal
  const handleJumpToField = (fieldRef) => {
    setShowCompletionModal(false);
    if (fieldRef && fieldRef.current) {
      setIsEditingProfile(true);
      setIsEditingParent(true);
      setTimeout(() => {
        fieldRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        fieldRef.current.focus();
      }, 200);
    }
  };

  // Section 1: Save Student Profile & Name
  const handleSaveProfileSection = async () => {
    if (isSavingSection || isUploadingPhoto) return;
    try {
      setIsSavingSection("profile");

      const cleanName = watchedValues.name ? String(watchedValues.name).trim() : "";
      if (!cleanName || cleanName.length < 2) {
        toast.error("Student name cannot be empty and must be at least 2 characters.");
        setIsSavingSection(null);
        return;
      }
      if (cleanName.length > 50) {
        toast.error("Student name cannot exceed 50 characters.");
        setIsSavingSection(null);
        return;
      }
      if (!/^[a-zA-Z\s.']+$/.test(cleanName)) {
        toast.error("Student name may only contain letters, spaces, dots, and apostrophes.");
        setIsSavingSection(null);
        return;
      }

      const cleanPhone = watchedValues.phone?.trim() || "";
      if (cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) {
        toast.error("Enter a valid 10-digit student mobile number.");
        setIsSavingSection(null);
        return;
      }

      const cleanGuardianPhone = watchedValues.guardianPhone?.trim() || "";
      if (cleanGuardianPhone && !/^[6-9]\d{9}$/.test(cleanGuardianPhone)) {
        toast.error("Enter a valid 10-digit Parent / Guardian mobile number.");
        setIsSavingSection(null);
        return;
      }
      if (cleanPhone && cleanGuardianPhone && cleanPhone === cleanGuardianPhone) {
        toast.error("Parent / Guardian mobile number cannot be the same as your own mobile number.");
        setIsSavingSection(null);
        return;
      }

      const selectedYear = Number(watchedValues.year || profile?.year || 0);
      if (![1, 2, 3, 4].includes(selectedYear)) {
        toast.error("Please select a supported Academic Year (1st Year to 4th Year).");
        setIsSavingSection(null);
        return;
      }

      const cleanRoomNumber = watchedValues.roomNumber ? String(watchedValues.roomNumber).trim().toUpperCase() : "";
      if (!cleanRoomNumber || !/^[A-Z0-9-]{1,20}$/.test(cleanRoomNumber)) {
        toast.error("Enter a valid Room Number (1–20 alphanumeric characters or hyphens).");
        setIsSavingSection(null);
        return;
      }

      let finalPhotoUrl = profile?.photo || profile?.photoDataUrl || null;

      if (pendingPhotoFile) {
        setIsUploadingPhoto(true);
        const formData = new FormData();
        formData.append("file", pendingPhotoFile);
        formData.append("studentId", studentId);

        const uploadRes = await fetch("/api/student/photo", {
          method: "POST",
          body: formData,
        });

        const uploadJson = await uploadRes.json();
        if (!uploadRes.ok || !uploadJson.ok) {
          throw new Error(uploadJson.message || "Failed to upload profile photo.");
        }
        finalPhotoUrl = uploadJson.url;
      }

      const patch = {
        name: cleanName,
        year: selectedYear,
        roomNumber: cleanRoomNumber,
        phone: cleanPhone,
        guardianPhone: cleanGuardianPhone,
        dob: watchedValues.dob || "",
        bloodGroup: watchedValues.bloodGroup || "",
        address: watchedValues.address?.trim() || "",
      };

      if (finalPhotoUrl) {
        patch.photo = finalPhotoUrl;
        patch.photoDataUrl = finalPhotoUrl;
      }

      await updateMutation.mutateAsync({ studentId, patch });
      if (finalPhotoUrl) {
        syncUploadedPhoto(finalPhotoUrl);
      }
      setPendingPhotoFile(null);
      setPendingPhotoPreview(null);
      setIsEditingProfile(false);
      toast.success("Student profile updated successfully!");
    } catch (err) {
      toast.error(err.message || "Failed to update profile.");
    } finally {
      setIsSavingSection(null);
      setIsUploadingPhoto(false);
    }
  };

  // Section 1: Cancel Student Profile
  const handleCancelProfileSection = () => {
    if (profile) {
      reset({
        ...watchedValues,
        name: profile.name || user?.name || "",
        year: profile.year ? String(profile.year) : "",
        roomNumber: profile.roomNumber || profile.room || profile.roomNo || "",
        phone: profile.phone || "",
        guardianPhone: profile.guardianPhone || "",
        dob: profile.dob || "",
        bloodGroup: profile.bloodGroup || "",
        address: profile.address || "",
      });
    }
    setPendingPhotoFile(null);
    setPendingPhotoPreview(null);
    setIsEditingProfile(false);
  };

  // Section 2: Save Parent Details (Optional section - may be left empty)
  const handleSaveParentSection = async () => {
    try {
      const fName = watchedValues.fatherName?.trim() || "";
      const fPhone = watchedValues.fatherPhone?.trim() || "";
      const mName = watchedValues.motherName?.trim() || "";
      const mPhone = watchedValues.motherPhone?.trim() || "";

      if (fName && fName.length < 2) {
        toast.error("Father name must be at least 2 characters if entered.");
        return;
      }
      if (fPhone && !/^[6-9]\d{9}$/.test(fPhone)) {
        toast.error("Father mobile number must be a valid 10-digit Indian mobile number.");
        return;
      }
      if (mName && mName.length < 2) {
        toast.error("Mother name must be at least 2 characters if entered.");
        return;
      }
      if (mPhone && !/^[6-9]\d{9}$/.test(mPhone)) {
        toast.error("Mother mobile number must be a valid 10-digit Indian mobile number.");
        return;
      }

      setIsSavingSection("parent");
      const patch = {
        fatherName: fName,
        fatherPhone: fPhone,
        motherName: mName,
        motherPhone: mPhone,
      };

      await updateMutation.mutateAsync({ studentId, patch });
      setIsEditingParent(false);
      toast.success("Parent details updated successfully!");
    } catch (err) {
      toast.error(err.message || "Failed to update parent details.");
    } finally {
      setIsSavingSection(null);
    }
  };

  // Section 2: Cancel Parent Details
  const handleCancelParentSection = () => {
    if (profile) {
      reset({
        ...watchedValues,
        fatherName: profile.fatherName || "",
        fatherPhone: profile.fatherPhone || "",
        motherName: profile.motherName || "",
        motherPhone: profile.motherPhone || "",
      });
    }
    setIsEditingParent(false);
  };

  // Section 3: Save Guardian Details
  const handleSaveGuardianSection = async () => {
    try {
      const gPhone = watchedValues.guardianPhone?.trim() || "";
      const sPhone = (watchedValues.phone || profile?.phone || "").trim();
      if (gPhone && !/^[6-9]\d{9}$/.test(gPhone)) {
        toast.error("Enter a valid 10-digit Guardian mobile number.");
        return;
      }
      if (gPhone && sPhone && gPhone === sPhone) {
        toast.error("Parent / Guardian mobile number cannot be the same as your own mobile number.");
        return;
      }
      setIsSavingSection("guardian");
      const patch = {
        guardianName: watchedValues.guardianName?.trim() || "",
        guardianPhone: gPhone,
      };

      await updateMutation.mutateAsync({ studentId, patch });
      setIsEditingGuardian(false);
      toast.success("Guardian details updated successfully!");
    } catch (err) {
      toast.error(err.message || "Failed to update guardian details.");
    } finally {
      setIsSavingSection(null);
    }
  };

  // Section 3: Cancel Guardian Details
  const handleCancelGuardianSection = () => {
    if (profile) {
      reset({
        ...watchedValues,
        guardianName: profile.guardianName || "",
        guardianPhone: profile.guardianPhone || "",
      });
    }
    setIsEditingGuardian(false);
  };

  // Student Info variables
  const studentName = profile?.name || user?.name || "Student";
  const formattedDisplayName = useMemo(
    () => formatStudentDisplayName(studentName),
    [studentName]
  );
  const department = profile?.dept || profile?.department || "—";
  const effectiveYearValue = watchedValues.year || profile?.year;
  const academicYear =
    YEAR_DISPLAY_MAP[Number(effectiveYearValue)] ||
    (effectiveYearValue ? `${effectiveYearValue}th Year` : "—");
  const regNo = profile?.regNo || profile?.regNumber || "—";
  const roomNo = profile?.roomNumber || profile?.room || profile?.roomNo || "—";
  const studentUid = profile?.studentId || user?.studentId || studentId;
  const studentInitials = useMemo(() => getInitials(studentName), [studentName]);
  const activePhoto =
    pendingPhotoPreview ||
    profile?.photo ||
    profile?.photoDataUrl ||
    "";
  const [photoLoadError, setPhotoLoadError] = useState(false);
  const [prevActivePhoto, setPrevActivePhoto] = useState(activePhoto);
  if (activePhoto !== prevActivePhoto) {
    setPrevActivePhoto(activePhoto);
    setPhotoLoadError(false);
  }
  const hasPhoto = Boolean(activePhoto) && !photoLoadError;

  // SVG Circular Ring Constants
  const ringRadius = 50;
  const ringCircumference = 2 * Math.PI * ringRadius; // ~314.159
  const ringOffset = ringCircumference * (1 - completionStats.percentage / 100);

  const handleConfirmSignOut = async () => {
    try {
      setIsSigningOut(true);
      await logout();
      setShowSignOutModal(false);
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-5 pb-28 md:pb-12 text-slate-800 select-none animate-in fade-in duration-300">
      {/* ========================================================= */}
      {/* 0. PROFILE COMPLETION PROGRESS BAR (80% REQUIREMENT)      */}
      {/* ========================================================= */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm px-4 py-3.5 sm:px-6 sm:py-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {completionStats.meets80Threshold ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
            )}
            <span className="text-xs sm:text-sm font-bold text-slate-800">
              Profile Completion
            </span>
            <span
              className={cn(
                "text-[10px] font-bold px-2 py-0.5 rounded-full border",
                completionStats.meets80Threshold
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              )}
            >
              {completionStats.meets80Threshold ? "Gate Pass Unlocked (80%+)" : "80% Required for Gate Pass"}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-xs sm:text-sm font-extrabold text-slate-900">
              {completionStats.percentage}%{" "}
              <span className="text-[11px] font-medium text-slate-500">
                ({completionStats.filledCount}/{completionStats.totalRequired})
              </span>
            </span>
            <button
              type="button"
              onClick={() => setShowCompletionModal(true)}
              className="text-xs font-bold text-primary hover:underline cursor-pointer"
            >
              View Checklist
            </button>
          </div>
        </div>

        <div className="relative w-full h-2.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200/60">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-500",
              completionStats.meets80Threshold ? "bg-emerald-500" : "bg-amber-500"
            )}
            style={{ width: `${completionStats.percentage}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-slate-500/60"
            style={{ left: "80%" }}
            title="80% Minimum Requirement"
          />
        </div>

        {!completionStats.meets80Threshold && (
          <p className="text-[11px] text-amber-800 font-medium">
            Complete at least 80% of your profile to apply for a Gate Pass.
            {completionStats.missingFields?.length > 0 && (
              <span className="text-slate-600">
                {" "}Missing: {completionStats.missingFields.join(", ")}.
              </span>
            )}
          </p>
        )}
      </div>
      
      {/* ========================================================= */}
      {/* 1. STUDENT PROFILE CARD (TWO SEPARATE AREAS: PHOTO & INFO)*/}
      {/* ========================================================= */}
      <div className="relative bg-white border border-slate-200/80 rounded-2xl sm:rounded-3xl shadow-sm overflow-hidden p-3.5 sm:p-6 md:p-8 space-y-4">
        {/* Responsive Layout: Horizontal on Mobile (<640px) with photo left & details right; Desktop unchanged */}
        <div className="flex flex-row items-stretch gap-3 sm:gap-6 md:gap-8">
          
          {/* ===================================================== */}
          {/* 1. PHOTO SECTION: Large Circular Profile Photo         */}
          {/* ===================================================== */}
          <div className="flex flex-col items-center justify-center shrink-0 w-24 sm:w-44 md:w-56 lg:w-[260px] my-auto self-center gap-2">
            <div
              role="button"
              tabIndex={0}
              data-testid="student-profile-photo-trigger"
              className={cn(
                "relative w-20 h-20 sm:w-40 sm:h-40 md:w-52 md:h-52 lg:w-[250px] lg:h-[250px] rounded-full overflow-hidden border-2 border-slate-200/90 bg-slate-100 shadow-sm flex items-center justify-center aspect-square group cursor-pointer",
                isUploadingPhoto && "opacity-70 cursor-wait"
              )}
              onClick={() => {
                if (!isUploadingPhoto) {
                  fileInputRef.current?.click();
                }
              }}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && !isUploadingPhoto) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              title="Click to change profile photo"
            >
              {hasPhoto ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={activePhoto}
                  alt={formattedDisplayName}
                  onError={() => setPhotoLoadError(true)}
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div
                  data-testid="student-initials-fallback"
                  className="w-full h-full flex items-center justify-center bg-primary/10 text-primary font-bold text-2xl sm:text-4xl lg:text-5xl select-none"
                >
                  {studentInitials}
                </div>
              )}

              {pendingPhotoPreview && (
                <span className="absolute top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full text-[9px] sm:text-xs font-extrabold bg-primary text-white shadow border border-white animate-pulse">
                  Preview
                </span>
              )}

              {/* Camera Overlay on hover or edit mode */}
              <div
                className={cn(
                  "absolute inset-0 bg-black/35 flex items-center justify-center transition-opacity",
                  isEditingProfile ? "opacity-90 hover:opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
              >
                <Camera className="w-6 h-6 sm:w-8 sm:h-8 text-white drop-shadow" />
              </div>
            </div>

            {/* Direct Photo Edit / Upload / Cancel Actions */}
            {pendingPhotoFile ? (
              <div className="flex flex-wrap items-center justify-center gap-1.5 w-full">
                <button
                  type="button"
                  data-testid="upload-profile-photo-btn"
                  onClick={handleUploadPendingPhoto}
                  disabled={isUploadingPhoto}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-white hover:bg-primary-hover text-[11px] sm:text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-60"
                >
                  {isUploadingPhoto ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    "Upload"
                  )}
                </button>
                <button
                  type="button"
                  data-testid="cancel-profile-photo-btn"
                  onClick={handleCancelPendingPhoto}
                  disabled={isUploadingPhoto}
                  className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-[11px] sm:text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="edit-profile-photo-btn"
                onClick={() => {
                  if (!isUploadingPhoto) {
                    fileInputRef.current?.click();
                  }
                }}
                disabled={isUploadingPhoto}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] sm:text-xs font-semibold transition cursor-pointer disabled:opacity-60"
              >
                <Camera className="w-3 h-3 text-primary" />
                {hasPhoto ? "Change Photo" : "Edit Photo"}
              </button>
            )}

            {/* Hidden file input */}
            <input
              type="file"
              ref={fileInputRef}
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelect}
              className="hidden"
              aria-hidden="true"
            />
          </div>

          {/* ===================================================== */}
          {/* 2. RIGHT SECTION: Separate Student Details Container  */}
          {/* Red-marked area reference                             */}
          {/* ===================================================== */}
          <div className="flex-1 min-w-0 bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3.5 sm:p-5 md:p-6 shadow-xs flex flex-col justify-between">
            {isEditingProfile ? (
              /* Editable Mode Form */
              <div className="space-y-3">
                {/* 1. Student Name - EDITABLE INPUT */}
                <div className="pb-2 border-b border-slate-200/70">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] sm:text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Student Name <span className="text-red-500">*</span>
                    </label>
                    <span className="text-[10px] font-medium text-slate-400">
                      {(watchedValues.name || "").length}/50
                    </span>
                  </div>
                  <input
                    type="text"
                    data-testid="student-name-input"
                    maxLength={50}
                    {...register("name")}
                    placeholder="Enter full student name"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-bold text-sm sm:text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 shadow-xs"
                  />
                  {errors.name && (
                    <p className="text-[10px] font-bold text-red-500 mt-1">
                      {errors.name.message}
                    </p>
                  )}
                </div>

                {/* 2. Student Details - MIDDLE (Two-column grid) */}
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  {/* Row 1: Year (Editable) | Department */}
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      Year
                    </label>
                    <select
                      {...register("year")}
                      ref={(el) => {
                        register("year").ref(el);
                        yearRef.current = el;
                      }}
                      data-testid="student-year-select"
                      className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20 text-xs sm:text-sm font-semibold"
                    >
                      <option value="">Select Year</option>
                      <option value="1">1st Year</option>
                      <option value="2">2nd Year</option>
                      <option value="3">3rd Year</option>
                      <option value="4">4th Year</option>
                    </select>
                    {errors.year && (
                      <p className="text-[9px] font-bold text-red-500 mt-0.5">
                        {errors.year.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      Department
                    </label>
                    <input
                      type="text"
                      value={department}
                      readOnly
                      disabled
                      className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100/80 text-slate-700 text-xs sm:text-sm font-semibold cursor-not-allowed uppercase"
                    />
                  </div>

                  {/* Row 2: Mobile No. | U.ID */}
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      Mobile No.
                    </label>
                    <input
                      type="tel"
                      maxLength={10}
                      ref={phoneRef}
                      {...register("phone")}
                      className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20 text-xs sm:text-sm font-semibold"
                      placeholder="10-digit mobile"
                    />
                    {errors.phone && (
                      <p className="text-[9px] font-bold text-red-500 mt-0.5">
                        {errors.phone.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      U.ID
                    </label>
                    <input
                      type="text"
                      value={studentUid}
                      readOnly
                      disabled
                      className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100/80 text-slate-700 text-xs sm:text-sm font-mono font-semibold cursor-not-allowed"
                    />
                  </div>

                  {/* Row 3: Room No. | B. Group */}
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      Room No.
                    </label>
                    <input
                      type="text"
                      {...register("roomNumber")}
                      placeholder="e.g. 204"
                      className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20 text-xs sm:text-sm font-semibold uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      B. Group
                    </label>
                    <select
                      ref={bloodGroupRef}
                      {...register("bloodGroup")}
                      className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20 text-xs sm:text-sm font-semibold"
                    >
                      <option value="">Select</option>
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Row 4: Register No. | D.O.B. */}
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      Register No.
                    </label>
                    <input
                      type="text"
                      value={regNo}
                      readOnly
                      disabled
                      className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100/80 text-slate-700 text-[11px] sm:text-xs font-mono font-semibold cursor-not-allowed tracking-tight"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                      D.O.B.
                    </label>
                    <input
                      type="date"
                      max={new Date().toISOString().split("T")[0]}
                      ref={dobRef}
                      {...register("dob")}
                      className="w-full px-1.5 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20 text-[11px] sm:text-xs font-semibold"
                    />
                  </div>

                  {/* Row 5: Gender | Parent / Guardian Mobile Number */}
                  <div className="col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                        Gender
                      </label>
                      <input
                        type="text"
                        value={watchedValues.gender || profile?.gender || "—"}
                        readOnly
                        disabled
                        className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100/80 text-slate-700 text-xs sm:text-sm font-semibold cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                        Parent / Guardian Mobile No.
                      </label>
                      <input
                        type="tel"
                        maxLength={10}
                        data-testid="student-guardian-phone-input"
                        {...register("guardianPhone")}
                        ref={(el) => {
                          register("guardianPhone").ref(el);
                          guardianPhoneRef.current = el;
                        }}
                        className="w-full px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20 text-xs sm:text-sm font-semibold"
                        placeholder="10-digit parent/guardian mobile"
                      />
                      {errors.guardianPhone && (
                        <p className="text-[9px] font-bold text-red-500 mt-0.5">
                          {errors.guardianPhone.message}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* 3. Address - BOTTOM */}
                <div className="pt-2 sm:pt-2.5 border-t border-slate-200/70">
                  <label className="block text-[10px] sm:text-xs font-semibold text-slate-600 mb-0.5 uppercase tracking-wider">
                    Address
                  </label>
                  <textarea
                    rows={2}
                    ref={addressRef}
                    {...register("address")}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs font-medium focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20 resize-none leading-relaxed"
                    placeholder="Enter full address"
                  />
                  {errors.address && (
                    <p className="text-[9px] font-bold text-red-500 mt-0.5">
                      {errors.address.message}
                    </p>
                  )}
                </div>

                {/* Edit Mode Actions */}
                <div className="pt-2.5 border-t border-slate-200/70 flex flex-row items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={handleCancelProfileSection}
                    disabled={isSavingSection === "profile"}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition active:scale-95 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <Button
                    type="button"
                    onClick={handleSaveProfileSection}
                    disabled={isSavingSection === "profile"}
                    loading={isSavingSection === "profile"}
                    leftIcon={isSavingSection === "profile" ? undefined : Save}
                    size="sm"
                    className="min-w-[90px] bg-primary hover:bg-primary-hover text-white font-bold"
                  >
                    Save
                  </Button>
                </div>
              </div>
            ) : (
              /* Clean Static Digital ID-Card Display */
              <div className="space-y-2.5 sm:space-y-3.5">
                {/* 1. Student Name - TOP with Edit Button at Top-Right of this section */}
                <div className="flex items-start sm:items-center justify-between gap-2 sm:gap-3 pb-2 border-b border-slate-200/80 min-w-0">
                  <h2
                    data-testid="student-display-name"
                    className="student-display-name text-sm sm:text-xl md:text-2xl font-bold text-slate-900 leading-snug break-words min-w-0"
                  >
                    {formattedDisplayName}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsEditingProfile(true)}
                    aria-label="Edit Student Profile"
                    title="Edit Student Profile"
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-slate-100 border border-slate-200/90 shadow-xs flex items-center justify-center text-slate-600 hover:text-primary transition-all duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* 2. Student Details - MIDDLE (Two-column grid) */}
                <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 sm:gap-x-5 sm:gap-y-3">
                  {/* Row 1: Year | Department */}
                  <div>
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      Year
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-800">
                      {academicYear}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      Department
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-800 uppercase">
                      {department}
                    </span>
                  </div>

                  {/* Row 2: Mobile No. | U.ID */}
                  <div>
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      Mobile No.
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-800">
                      {watchedValues.phone || profile?.phone || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      U.ID
                    </span>
                    <span className="text-xs sm:text-sm font-semibold font-mono text-slate-800">
                      {studentUid}
                    </span>
                  </div>

                  {/* Row 3: Room No. | B. Group */}
                  <div>
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      Room No.
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-800">
                      {roomNo}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      B. Group
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-800">
                      {watchedValues.bloodGroup || profile?.bloodGroup || "—"}
                    </span>
                  </div>

                  {/* Row 4: Register No. | D.O.B. */}
                  <div className="min-w-0">
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      Register No.
                    </span>
                    <span className="text-[11px] sm:text-xs md:text-sm font-semibold font-mono text-slate-800 tracking-tight break-all sm:whitespace-nowrap block">
                      {regNo}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                      D.O.B.
                    </span>
                    <span className="text-[11px] sm:text-xs md:text-sm font-semibold text-slate-800 break-words sm:whitespace-nowrap block">
                      {watchedValues.dob || profile?.dob || "—"}
                    </span>
                  </div>

                  {/* Row 5: Gender | Parent / Guardian Mobile Number */}
                  <div className="col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-x-2.5 gap-y-2 sm:gap-x-5 sm:gap-y-3">
                    <div className="min-w-0">
                      <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                        Gender
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-slate-800">
                        {watchedValues.gender || profile?.gender || "—"}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                        Parent / Guardian Mobile No.
                      </span>
                      <span
                        data-testid="student-guardian-phone-display"
                        className="text-xs sm:text-sm font-semibold text-slate-800 break-words"
                      >
                        {watchedValues.guardianPhone || profile?.guardianPhone || "—"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 3. Address - BOTTOM */}
                <div className="pt-2.5 sm:pt-3 border-t border-slate-200/80">
                  <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-0.5">
                    Address
                  </span>
                  <p className="text-[11px] sm:text-xs text-slate-700 leading-relaxed whitespace-pre-line break-words">
                    {watchedValues.address || profile?.address || "No address provided"}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 2. PARENT DETAILS CARD (OPTIONAL & EXPANDABLE)           */}
      {/* ========================================================= */}
      <div className="relative bg-white border border-slate-200/80 rounded-2xl sm:rounded-3xl shadow-sm overflow-hidden p-4 sm:p-6 md:p-8 space-y-3.5">
        {/* Header */}
        <div className="flex items-center justify-between pb-1 border-b border-slate-100/80 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <User className="w-4 h-4 text-primary shrink-0" />
              <h3 className="text-xs sm:text-sm font-bold text-slate-800 truncate">
                Parent Details
              </h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200 shrink-0">
              Optional
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!isEditingParent && (
              <button
                type="button"
                onClick={() => {
                  setIsParentExpanded(true);
                  setIsEditingParent(true);
                }}
                aria-label="Edit Parent Details"
                title="Edit Parent Details"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200/80 shadow-xs flex items-center justify-center text-slate-600 hover:text-primary transition-all duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsParentExpanded((prev) => !prev)}
              aria-label={isParentExpanded ? "Collapse Parent Details" : "Expand Parent Details"}
              title={isParentExpanded ? "Collapse" : "Expand"}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200/80 shadow-xs flex items-center justify-center text-slate-600 transition-all duration-150 cursor-pointer shrink-0"
            >
              {isParentExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {!isParentExpanded ? null : isEditingParent ? (
          /* Editable Form Controls for Parents */
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-4">
              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                  Father Name
                </label>
                <input
                  type="text"
                  ref={fatherNameRef}
                  {...register("fatherName")}
                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
                  placeholder="Father's full name"
                />
              </div>
              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                  Father Mobile No.
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  ref={fatherPhoneRef}
                  {...register("fatherPhone")}
                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
                  placeholder="10-digit mobile number"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-4">
              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                  Mother Name
                </label>
                <input
                  type="text"
                  ref={motherNameRef}
                  {...register("motherName")}
                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
                  placeholder="Mother's full name"
                />
              </div>
              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                  Mother Mobile No.
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  ref={motherPhoneRef}
                  {...register("motherPhone")}
                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
                  placeholder="10-digit mobile number"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="pt-2 border-t border-slate-100 flex flex-row items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCancelParentSection}
                disabled={isSavingSection === "parent"}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition active:scale-95 cursor-pointer"
              >
                Cancel
              </button>
              <Button
                type="button"
                onClick={handleSaveParentSection}
                disabled={isSavingSection === "parent"}
                loading={isSavingSection === "parent"}
                leftIcon={isSavingSection === "parent" ? undefined : Save}
                size="sm"
                className="min-w-[90px] bg-primary hover:bg-primary-hover text-white font-bold"
              >
                Save
              </Button>
            </div>
          </div>
        ) : (
          /* Static Plain Text Display */
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 pt-1">
            <div>
              <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Father Name
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-800">
                {watchedValues.fatherName || profile?.fatherName || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Father Mobile No.
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-800">
                {watchedValues.fatherPhone || profile?.fatherPhone || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Mother Name
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-800">
                {watchedValues.motherName || profile?.motherName || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Mother Mobile No.
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-800">
                {watchedValues.motherPhone || profile?.motherPhone || "—"}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* 3. GUARDIAN DETAILS CARD (SEPARATE CARD & OPTIONAL)      */}
      {/* ========================================================= */}
      <div className="relative bg-white border border-slate-200/80 rounded-2xl sm:rounded-3xl shadow-sm overflow-hidden p-4 sm:p-6 md:p-8 space-y-3.5">
        {/* Header */}
        <div className="flex items-center justify-between pb-1 border-b border-slate-100/80">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-slate-400 shrink-0" />
              <h3 className="text-xs sm:text-sm font-bold text-slate-800">
                Guardian Details (Optional)
              </h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200 shrink-0">
              Optional
            </span>
          </div>
          {!isEditingGuardian && (
            <button
              type="button"
              onClick={() => setIsEditingGuardian(true)}
              aria-label="Edit Guardian Details"
              title="Edit Guardian Details"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200/80 shadow-xs flex items-center justify-center text-slate-600 hover:text-primary transition-all duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {isEditingGuardian ? (
          /* Editable Form Controls for Guardian */
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-4">
              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                  Guardian Name
                </label>
                <input
                  type="text"
                  {...register("guardianName")}
                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
                  placeholder="Guardian name (optional)"
                />
              </div>
              <div>
                <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 mb-0.5">
                  Guardian Mobile Number
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  {...register("guardianPhone")}
                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
                  placeholder="10-digit mobile number"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="pt-2 border-t border-slate-100 flex flex-row items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCancelGuardianSection}
                disabled={isSavingSection === "guardian"}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition active:scale-95 cursor-pointer"
              >
                Cancel
              </button>
              <Button
                type="button"
                onClick={handleSaveGuardianSection}
                disabled={isSavingSection === "guardian"}
                loading={isSavingSection === "guardian"}
                leftIcon={isSavingSection === "guardian" ? undefined : Save}
                size="sm"
                className="min-w-[90px] bg-primary hover:bg-primary-hover text-white font-bold"
              >
                Save
              </Button>
            </div>
          </div>
        ) : (
          /* Static Plain Text Display */
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 pt-1">
            <div>
              <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Guardian Name
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-800">
                {watchedValues.guardianName || profile?.guardianName || "— (Optional)"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Guardian Mobile No.
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-800">
                {watchedValues.guardianPhone || profile?.guardianPhone || "— (Optional)"}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* 4. BACKGROUND PUSH NOTIFICATIONS                          */}
      {/* ========================================================= */}
      <PushNotificationCard />

      {/* ========================================================= */}
      {/* 5. ACCOUNT SESSION & SIGN OUT BUTTON                      */}
      {/* ========================================================= */}
      <div className="bg-white border border-slate-200/80 rounded-2xl sm:rounded-3xl shadow-sm p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-xs sm:text-sm font-bold text-slate-800">
            Account Session
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
            Sign out from the Student Portal on this device.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => setShowSignOutModal(true)}
          leftIcon={LogOut}
          data-testid="student-profile-signout-btn"
          className="border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 font-bold text-xs sm:text-sm shrink-0"
        >
          Sign Out
        </Button>
      </div>

      {/* ========================================================= */}
      {/* SIGN OUT CONFIRMATION MODAL                               */}
      {/* ========================================================= */}
      {showSignOutModal && (
        <Modal
          isOpen={showSignOutModal}
          onClose={() => !isSigningOut && setShowSignOutModal(false)}
          title="Confirm Sign Out"
          className="max-w-sm w-full"
        >
          <div className="space-y-4 pt-1">
            <p className="text-xs sm:text-sm text-slate-600">
              Are you sure you want to sign out of the Student Portal? You will need to sign in again to submit or view passes.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowSignOutModal(false)}
                disabled={isSigningOut}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={isSigningOut}
                onClick={handleConfirmSignOut}
                leftIcon={isSigningOut ? undefined : LogOut}
                className="bg-red-600 hover:bg-red-700 text-white font-bold"
              >
                Sign Out
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================= */}
      {/* COMPLETION BREAKDOWN MODAL                                */}
      {/* ========================================================= */}
      {showCompletionModal && (
        <Modal
          isOpen={showCompletionModal}
          onClose={() => setShowCompletionModal(false)}
          title="Profile Completion Status"
          className="max-w-md w-full"
        >
          <div className="space-y-4 pt-1 select-none">
            {/* Header progress recap */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-slate-700 flex items-center gap-1.5">
                  <CheckCircle2
                    className={`w-4 h-4 ${
                      completionStats.meets80Threshold ? "text-emerald-500" : "text-primary"
                    }`}
                  />
                  Overall Completion
                </span>
                <span className="font-mono text-sm text-primary">
                  {completionStats.percentage}% ({completionStats.filledCount} / {completionStats.totalRequired})
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    completionStats.meets80Threshold ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                  style={{ width: `${completionStats.percentage}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                {completionStats.meets80Threshold
                  ? "Your profile meets the 80%+ requirement to apply for a Gate Pass! Parent & Guardian details cards are optional."
                  : "Complete at least 80% of these 12 required fields to unlock Gate Pass applications. Parent & Guardian details cards are optional."}
              </p>
            </div>

            {/* Checklist of all 12 required fields */}
            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {completionStats.fields.map((field) => (
                <div
                  key={field.key}
                  className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 hover:bg-slate-50 transition text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {field.complete ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className={`font-semibold truncate ${field.complete ? "text-slate-800" : "text-amber-800"}`}>
                        {field.label}
                      </p>
                      <span className="text-[10px] text-slate-400 block">{field.group}</span>
                    </div>
                  </div>

                  {!field.complete && field.ref && (
                    <button
                      type="button"
                      onClick={() => handleJumpToField(field.ref)}
                      className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/10 text-amber-600 border border-amber-500/20 hover:bg-amber-500/20 transition cursor-pointer shrink-0"
                    >
                      Fill In &rarr;
                    </button>
                  )}
                  {field.complete && (
                    <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/60">
                      Done
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="pt-2 flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCompletionModal(false)}
              >
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================= */}
      {/* PHOTO CROP MODAL                                          */}
      {/* ========================================================= */}
      {showCropModal && selectedCropFile && (
        <ProfilePhotoCropModal
          isOpen={showCropModal}
          onClose={() => setShowCropModal(false)}
          file={selectedCropFile}
          onConfirm={handleConfirmCrop}
        />
      )}
    </div>
  );
}
