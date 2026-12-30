"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { passService } from "@/lib/services/passService.js";
import { PASS_STATUSES } from "@/config/status.js";

/**
 * Direct API Hook for listing outpass applications (Hostel / Warden / Admin)
 * Authoritative: Fetches directly from MySQL-backed /api/outpass/list with zero client-side caching.
 */
export function usePasses(filters = {}) {
  const [data, setData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [error, setError] = useState(null);

  const filtersRef = useRef(filters);
  const inFlightRef = useRef(false);
  const lastFocusRefetchRef = useRef(0);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  const refetch = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await passService.listPasses(filtersRef.current);
      if (res.ok) {
        setData(res.data || []);
        setIsError(false);
        setError(null);
      } else {
        setIsError(true);
        setError(new Error(res.message || "Failed to load passes from MySQL database."));
      }
    } catch (err) {
      setIsError(true);
      setError(err);
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const initTimer = setTimeout(() => {
      if (isMounted) {
        setIsLoading(true);
        refetch();
      }
    }, 0);

    const handleFocus = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        const now = Date.now();
        if (now - lastFocusRefetchRef.current < 1500) return;
        lastFocusRefetchRef.current = now;
        refetch();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
      document.addEventListener("visibilitychange", handleFocus);
    }

    const interval = setInterval(() => {
      if (isMounted && (typeof document === "undefined" || document.visibilityState === "visible")) {
        refetch();
      }
    }, 30000);

    return () => {
      isMounted = false;
      clearTimeout(initTimer);
      clearInterval(interval);
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
        document.removeEventListener("visibilitychange", handleFocus);
      }
    };
  }, [refetch]);

  return { data, isLoading, isError, error, refetch };
}

/**
 * Direct API Hook for single outpass details
 */
export function usePass(passId) {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(Boolean(passId));
  const [isError, setIsError] = useState(false);
  const [error, setError] = useState(null);
  const inFlightRef = useRef(false);
  const lastFocusRefetchRef = useRef(0);

  const refetch = useCallback(async () => {
    if (!passId) {
      setData(null);
      setIsLoading(false);
      return;
    }
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await passService.getPassById(passId);
      if (res.ok) {
        setData(res.data || null);
        setIsError(false);
        setError(null);
      } else {
        setIsError(true);
        setError(new Error(res.message || "Failed to retrieve pass."));
      }
    } catch (err) {
      setIsError(true);
      setError(err);
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  }, [passId]);

  useEffect(() => {
    let isMounted = true;
    const initTimer = setTimeout(() => {
      if (isMounted) {
        setIsLoading(Boolean(passId));
        refetch();
      }
    }, 0);

    const handleFocus = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        const now = Date.now();
        if (now - lastFocusRefetchRef.current < 1500) return;
        lastFocusRefetchRef.current = now;
        refetch();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
      document.addEventListener("visibilitychange", handleFocus);
    }

    const interval = setInterval(() => {
      if (isMounted && (typeof document === "undefined" || document.visibilityState === "visible")) {
        refetch();
      }
    }, 30000);

    return () => {
      isMounted = false;
      clearTimeout(initTimer);
      clearInterval(interval);
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
        document.removeEventListener("visibilitychange", handleFocus);
      }
    };
  }, [refetch, passId]);

  return { data, isLoading, isError, error, refetch };
}

export const usePassDetails = usePass;

const studentPassStore = new Map(); // studentId -> { data: [], updatedAt: number }
const studentInFlight = new Map(); // studentId -> Promise
const studentSubscribers = new Map(); // studentId -> Set<fn>

if (typeof window !== "undefined") {
  window.addEventListener("dmi_session_updated", (e) => {
    if (e?.detail?.loggedOut || e?.detail?.user) {
      studentPassStore.clear();
      studentInFlight.clear();
    }
  });
}

function notifyStudentSubscribers(studentId, nextData) {
  const subs = studentSubscribers.get(studentId);
  if (!subs) return;
  for (const cb of subs) {
    try {
      cb(nextData);
    } catch {}
  }
}

export function upsertStudentPassInStore(studentId, passRecord) {
  if (!studentId || !passRecord?.id) return;
  const key = String(studentId);
  const existing = studentPassStore.get(key)?.data || [];
  const filtered = existing.filter((p) => p.id !== passRecord.id);
  const nextData = [passRecord, ...filtered];
  studentPassStore.set(key, { data: nextData, updatedAt: Date.now() });
  notifyStudentSubscribers(key, nextData);
}

async function fetchStudentPassesShared(studentId, filters = {}) {
  const key = String(studentId);
  if (studentInFlight.has(key)) {
    return studentInFlight.get(key);
  }
  const reqPromise = (async () => {
    const res = await passService.listPasses({ studentId: key, ...filters });
    if (res.ok) {
      const nextData = res.data || [];
      studentPassStore.set(key, { data: nextData, updatedAt: Date.now() });
      notifyStudentSubscribers(key, nextData);
    }
    return res;
  })().finally(() => {
    studentInFlight.delete(key);
  });
  studentInFlight.set(key, reqPromise);
  return reqPromise;
}

/**
 * Direct API Hook for Student outpass list
 * Authoritative: Deduplicates concurrent requests and shares student-scoped state across pages.
 */
export function useStudentPasses(studentId, filters = {}) {
  const key = studentId ? String(studentId) : "";
  const [data, setData] = useState(() => (key && studentPassStore.get(key)?.data) || []);
  const [isLoading, setIsLoading] = useState(() => Boolean(key) && !studentPassStore.has(key));
  const [isError, setIsError] = useState(false);
  const [error, setError] = useState(null);

  const filtersRef = useRef(filters);
  const lastFocusRefetchRef = useRef(0);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  const refetch = useCallback(async () => {
    if (!key) {
      setData([]);
      setIsLoading(false);
      return;
    }
    try {
      const res = await fetchStudentPassesShared(key, filtersRef.current);
      if (res.ok) {
        setData(res.data || []);
        setIsError(false);
        setError(null);
      } else {
        setIsError(true);
        setError(new Error(res.message || "Failed to load student passes from MySQL."));
      }
    } catch (err) {
      setIsError(true);
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [key]);

  useEffect(() => {
    if (!key) return;
    let isMounted = true;
    const onStoreUpdate = (nextData) => {
      if (isMounted) {
        setData(nextData);
        setIsLoading(false);
      }
    };
    if (!studentSubscribers.has(key)) studentSubscribers.set(key, new Set());
    studentSubscribers.get(key).add(onStoreUpdate);

    const cached = studentPassStore.get(key);
    const isFresh = cached && Date.now() - cached.updatedAt < 4000;
    const initTimer = setTimeout(() => {
      if (!isMounted) return;
      if (cached) {
        setData(cached.data);
        setIsLoading(false);
      } else {
        setIsLoading(true);
      }
      if (!isFresh) refetch();
    }, 0);

    const handleFocus = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        const now = Date.now();
        if (now - lastFocusRefetchRef.current < 2000) return;
        lastFocusRefetchRef.current = now;
        refetch();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
      document.addEventListener("visibilitychange", handleFocus);
    }

    const interval = setInterval(() => {
      if (isMounted && (typeof document === "undefined" || document.visibilityState === "visible")) {
        refetch();
      }
    }, 30000);

    return () => {
      isMounted = false;
      clearTimeout(initTimer);
      clearInterval(interval);
      studentSubscribers.get(key)?.delete(onStoreUpdate);
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
        document.removeEventListener("visibilitychange", handleFocus);
      }
    };
  }, [refetch, key]);

  return { data, isLoading, isError, error, refetch };
}

export const useMyPasses = useStudentPasses;

/**
 * Direct API Hook to retrieve active pass for a student (shares request & store with useStudentPasses)
 */
export function useMyActivePass(studentId) {
  const { data: passes, isLoading, isError, error, refetch } = useStudentPasses(studentId, { pageSize: 50 });

  const activePass = (() => {
    if (!passes || passes.length === 0) return null;
    const sorted = [...passes].sort((a, b) => {
      const tA = new Date(a.appliedAt || a.departureTime || a.fromTime || 0).getTime();
      const tB = new Date(b.appliedAt || b.departureTime || b.fromTime || 0).getTime();
      return (isNaN(tB) ? 0 : tB) - (isNaN(tA) ? 0 : tA);
    });

    const priorityOrder = [
      PASS_STATUSES.OVERDUE,
      PASS_STATUSES.OUT,
      PASS_STATUSES.GATE_PASS_ISSUED,
      PASS_STATUSES.APPROVED,
    ];

    for (const status of priorityOrder) {
      const match = sorted.find(
        (p) => (p.status || "").toLowerCase() === status.toLowerCase()
      );
      if (match) return match;
    }
    return null;
  })();

  return { data: activePass, isLoading, isError, error, refetch };
}

/**
 * Check pass eligibility before submitting
 */
export function usePassEligibility({ studentId, type, from, to } = {}) {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(Boolean(studentId && from && to));

  const check = useCallback(async () => {
    if (!studentId || !from || !to) return;
    setIsLoading(true);
    try {
      const res = await passService.checkEligibility({ studentId, type, from, to });
      if (res.ok) {
        setData(res.data);
      }
    } catch (e) {
      console.warn("Eligibility check error:", e);
    } finally {
      setIsLoading(false);
    }
  }, [studentId, type, from, to]);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      check();
    }, 0);
    return () => clearTimeout(initTimer);
  }, [check]);

  return { data, isLoading, refetch: check };
}

/**
 * Direct aggregate pass stats
 */
export function usePassStats() {
  const [data, setData] = useState({
    total: 0,
    pending: 0,
    recommended: 0,
    approved: 0,
    gatePassIssued: 0,
    currentlyOut: 0,
    overdue: 0,
    returned: 0,
  });
  const [isLoading, setIsLoading] = useState(true);

  const refetch = useCallback(async () => {
    try {
      const res = await passService.getPassStats();
      if (res.ok) {
        setData(res.data);
      }
    } catch (e) {
      console.warn("Stats error:", e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const initTimer = setTimeout(() => {
      if (isMounted) refetch();
    }, 0);
    const interval = setInterval(() => {
      if (isMounted) refetch();
    }, 15000);
    return () => {
      isMounted = false;
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [refetch]);

  return { data, isLoading, refetch };
}

/**
 * Direct async operation hooks (replacing useMutation)
 */
export function useApplyPass() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async (data) => {
    setIsPending(true);
    try {
      const res = await passService.applyPass(data);
      if (res?.ok && res?.data) {
        const stuKey = String(res.data.studentId || res.data.student_id || data?.studentId || "");
        if (stuKey) {
          upsertStudentPassInStore(stuKey, res.data);
          void fetchStudentPassesShared(stuKey);
        }
      }
      return res;
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}

export function useApprovePass() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async ({ passId, actorName, note }) => {
    setIsPending(true);
    try {
      return await passService.approvePass(passId, actorName, note);
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}

export function useRejectPass() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async ({ passId, actorName, reason }) => {
    setIsPending(true);
    try {
      return await passService.rejectPass(passId, actorName, reason);
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}

export function useRecommendPass() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async ({ passId, actorName, note }) => {
    setIsPending(true);
    try {
      return await passService.recommendPass(passId, actorName, note);
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}

export function useIssueGatePass() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async (passId) => {
    setIsPending(true);
    try {
      return await passService.issueGatePass(passId);
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}

export function useCancelPass() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async ({ passId, reason }) => {
    setIsPending(true);
    try {
      return await passService.cancelPass(passId, reason);
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}

export function useDeletePass() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async (passId) => {
    setIsPending(true);
    try {
      return await passService.deletePass(passId);
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}

export function useAdvancePassStatus() {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(async ({ passId, targetStatus }) => {
    setIsPending(true);
    try {
      return await passService.advancePassStatus(passId, targetStatus);
    } finally {
      setIsPending(false);
    }
  }, []);
  return { mutateAsync, isPending };
}
