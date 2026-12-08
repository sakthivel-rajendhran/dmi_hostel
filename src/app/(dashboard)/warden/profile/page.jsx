"use client";

import React, { useEffect, useState } from "react";
import { Pencil, Check, X, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { useAuth } from "@/hooks/use-auth.js";
import { Avatar } from "@/components/ui/Avatar.jsx";
import { PushNotificationCard } from "@/components/student/PushNotificationCard.jsx";

const SESSION_KEY = "dmi_auth_session_v2";
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 80;

function syncClientSessionName(nextName) {
  if (typeof window === "undefined" || !nextName) return;

  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = storage.getItem(SESSION_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed?.user && parsed.user.name !== nextName) {
        parsed.user.name = nextName;
        storage.setItem(SESSION_KEY, JSON.stringify(parsed));
      }
    } catch {
      // Ignore storage errors
    }
  }

  window.dispatchEvent(new CustomEvent("dmi_session_updated"));
}

function validateNameInput(value) {
  const clean = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!clean) return "Name cannot be empty.";
  if (clean.length < NAME_MIN_LENGTH) {
    return `Name must be at least ${NAME_MIN_LENGTH} characters long.`;
  }
  if (clean.length > NAME_MAX_LENGTH) {
    return `Name must not exceed ${NAME_MAX_LENGTH} characters.`;
  }
  if (/[\x00-\x1F\x7F]/.test(clean) || !/[a-zA-Z\p{L}]/u.test(clean)) {
    return "Please enter a valid name containing letters.";
  }
  return null;
}

export default function WardenProfilePage() {
  const { user } = useAuth();

  const [savedName, setSavedName] = useState(user?.name || "");
  const [draftName, setDraftName] = useState(user?.name || "");
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      setIsLoading(true);
      try {
        const res = await fetch("/api/warden/profile", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!active) return;

        if (!res.ok || !json.ok) {
          setFeedback({
            type: "error",
            message: json.message || "Failed to load Warden profile.",
          });
          return;
        }

        const fetchedName = json.data?.name || "";
        setSavedName(fetchedName);
        setDraftName(fetchedName);
        syncClientSessionName(fetchedName);
      } catch {
        if (!active) return;
        setFeedback({
          type: "error",
          message: "Unable to connect to server to load profile.",
        });
      } finally {
        if (active) setIsLoading(false);
      }
    }

    loadProfile();
    return () => {
      active = false;
    };
  }, []);

  const handleStartEdit = () => {
    setDraftName(savedName);
    setFieldError("");
    setFeedback(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setDraftName(savedName);
    setFieldError("");
    setIsEditing(false);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const validationError = validateNameInput(draftName);
    if (validationError) {
      setFieldError(validationError);
      return;
    }

    const cleanName = draftName.trim().replace(/\s+/g, " ");
    setIsSaving(true);
    setFieldError("");
    setFeedback(null);

    try {
      const res = await fetch("/api/warden/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: cleanName }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok || !json.ok) {
        setFeedback({
          type: "error",
          message: json.message || "Failed to update name.",
        });
        return;
      }

      const updatedName = json.data?.name || cleanName;
      setSavedName(updatedName);
      setDraftName(updatedName);
      setIsEditing(false);
      syncClientSessionName(updatedName);
      setFeedback({
        type: "success",
        message: json.message || "Profile name updated successfully.",
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while saving profile.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Warden Profile
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          View and update your Warden account display name.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "success"
              ? "flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300"
              : "flex items-center gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
          }
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm p-5 sm:p-6">
        {isLoading ? (
          <div className="flex items-center gap-3 py-6 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
            <span className="text-sm">Loading profile...</span>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3.5 min-w-0">
                <Avatar name={savedName || "Warden"} size="lg" statusDot="online" />
                <div className="min-w-0">
                  <p className="text-base font-semibold text-slate-900 dark:text-white truncate">
                    {savedName || "—"}
                  </p>
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400 mt-0.5">
                    Chief Hostel Warden
                  </p>
                </div>
              </div>

              {!isEditing && (
                <button
                  type="button"
                  onClick={handleStartEdit}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-primary text-white hover:bg-primary/90 transition shadow-sm shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}
            </div>

            {isEditing ? (
              <form onSubmit={handleSave} className="space-y-4">
                <div>
                  <label
                    htmlFor="warden-name-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2"
                  >
                    Full Name
                  </label>
                  <input
                    id="warden-name-input"
                    type="text"
                    value={draftName}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      if (fieldError) setFieldError("");
                    }}
                    maxLength={NAME_MAX_LENGTH}
                    disabled={isSaving}
                    autoFocus
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary disabled:opacity-60"
                  />
                  {fieldError ? (
                    <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                      {fieldError}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      {NAME_MIN_LENGTH}–{NAME_MAX_LENGTH} characters. Only your display name can be updated.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-primary text-white hover:bg-primary/90 transition shadow-sm disabled:opacity-60 cursor-pointer"
                  >
                    {isSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>{isSaving ? "Saving..." : "Save"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    disabled={isSaving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition disabled:opacity-60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  Full Name
                </p>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {savedName || "—"}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      <PushNotificationCard compact />
    </div>
  );
}
