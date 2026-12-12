import { after, NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { sendPushToRoles, sendPushToUser } from "@/lib/server/webPush.js";
import { verifyServerSession } from "@/lib/auth/session.js";
import { createPerfTracker } from "@/lib/server/perfLogger.js";
import { ensureNotificationSchema } from "@/lib/server/notificationSchema.js";

async function readSession(request) {
  const verification = await verifyServerSession(request);
  return verification.ok ? verification.session : null;
}

function normalizeAudienceList(rawAudience) {
  if (!rawAudience) return ["students"];
  const items = Array.isArray(rawAudience)
    ? rawAudience
    : String(rawAudience)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

  if (items.includes("all")) {
    return ["students", "staff", "hod", "correspondent"];
  }

  const allowed = new Set(["students", "student", "staff", "hod", "correspondent"]);
  const mapped = items
    .map((item) => (item === "student" ? "students" : item))
    .filter((item) => allowed.has(item));

  return mapped.length > 0 ? [...new Set(mapped)] : ["students"];
}

export async function GET(request) {
  const perf = createPerfTracker("GET /api/notifications");
  try {
    const [session] = await perf.trackDb(() =>
      Promise.all([readSession(request), ensureNotificationSchema()])
    );
    if (!session?.id || !session?.role) {
      return perf.finish(
        NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 })
      );
    }

    const role = String(session.role).toLowerCase();
    const sessionId = String(session.id).trim();
    const authUserId = String(session.studentId || session.id).trim();

    const { searchParams } = new URL(request.url);
    const scope = String(searchParams.get("scope") || "").toLowerCase();
    const unreadOnly = searchParams.get("unreadOnly") === "true";
    const category = String(searchParams.get("category") || "").toLowerCase();
    const limitParam = Number(searchParams.get("limit") || 60);
    const pageParam = Number(searchParams.get("page") || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.isFinite(limitParam) ? limitParam : 60));
    const safeOffset = Math.max(0, (Math.max(1, Number.isFinite(pageParam) ? pageParam : 1) - 1) * safeLimit);

    let whereClauses = [];
    let params = [];

    if (scope === "announcements" && ["warden", "correspondent", "admin"].includes(role)) {
      // Announcement management history view for Warden/Correspondent
      whereClauses.push("(n.type IN ('circular', 'announcement') OR n.sender_id = ?)");
      params.push(sessionId);
    } else {
      // Recipient notification feed — strictly exclude self-published announcements
      whereClauses.push("(n.sender_id IS NULL OR n.sender_id != ?)");
      params.push(sessionId);

      if (role === "student") {
        whereClauses.push(
          "(n.user_id = ? OR (n.user_id = 'all' AND (n.target_audience IS NULL OR n.target_audience = '' OR n.target_audience = 'all' OR FIND_IN_SET('students', n.target_audience) > 0 OR FIND_IN_SET('student', n.target_audience) > 0)))"
        );
        params.push(authUserId);
      } else if (role === "warden") {
        // Warden receives personal/warden-targeted notifications only, never own/broadcast 'all' circulars
        whereClauses.push("(n.user_id = ? OR n.user_id = ?)");
        params.push(sessionId, authUserId);
      } else {
        // Staff, HOD, Correspondent receive personal notifications + announcements explicitly targeting their role
        whereClauses.push(
          "(n.user_id = ? OR n.user_id = ? OR (n.user_id = 'all' AND n.target_audience IS NOT NULL AND (n.target_audience = 'all' OR FIND_IN_SET(?, n.target_audience) > 0)))"
        );
        params.push(sessionId, authUserId, role);
      }
    }

    if (unreadOnly) {
      whereClauses.push("((n.user_id = 'all' AND nr.user_id IS NULL) OR (n.user_id != 'all' AND n.is_read = 0))");
    }

    if (category && category !== "all") {
      if (category === "announcement") {
        whereClauses.push("n.type IN ('circular', 'announcement', 'info')");
      } else if (category === "pass") {
        whereClauses.push("(n.type LIKE 'pass_%' OR n.type = 'emergency_pass' OR n.pass_id IS NOT NULL)");
      } else if (category === "complaint") {
        whereClauses.push("n.type LIKE 'complaint%'");
      } else if (category === "gate") {
        whereClauses.push("(n.type LIKE 'gate_%' OR n.type LIKE '%security%')");
      } else {
        whereClauses.push("n.type = ?");
        params.push(category);
      }
    }

    const whereSQL = whereClauses.length ? "WHERE " + whereClauses.join(" AND ") : "";
    const sql = `
      SELECT
        n.id, n.user_id, n.title, n.message, n.type, n.is_read, n.pass_id,
        n.created_at, n.sender_id, n.sender_name, n.sender_role, n.target_audience,
        nr.user_id AS read_by_user
      FROM notifications n
      LEFT JOIN notification_reads nr
        ON nr.notification_id = n.id AND nr.user_id = ?
      ${whereSQL}
      ORDER BY n.created_at DESC
      LIMIT ${safeLimit} OFFSET ${safeOffset}
    `;

    const rows = await perf.trackDb(() => query(sql, [authUserId, ...params]));

    const data = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      studentId: r.user_id,
      title: r.title,
      message: r.message,
      body: r.message,
      type: r.type || "info",
      category: r.type || "info",
      read: r.user_id === "all" ? Boolean(r.read_by_user) : Boolean(r.is_read),
      passId: r.pass_id || null,
      senderId: r.sender_id || null,
      senderName: r.sender_name || (r.type === "circular" ? "Hostel Warden" : "Hostel System"),
      senderRole: r.sender_role || null,
      targetAudience: r.target_audience || null,
      date: r.created_at,
      createdAt: r.created_at,
    }));

    return perf.finish(NextResponse.json({ ok: true, data, total: data.length }));
  } catch (err) {
    console.error("[API notifications GET] Error:", err);
    return perf.finish(
      NextResponse.json(
        { ok: false, message: err.message || "Failed to fetch notifications." },
        { status: 500 }
      )
    );
  }
}

export async function POST(request) {
  const perf = createPerfTracker("POST /api/notifications");
  try {
    const [session] = await perf.trackDb(() =>
      Promise.all([readSession(request), ensureNotificationSchema()])
    );
    if (!session?.id || !session?.role) {
      return perf.finish(
        NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 })
      );
    }
    const role = String(session.role).toLowerCase();
    if (!["warden", "staff", "hod", "correspondent", "admin"].includes(role)) {
      return perf.finish(
        NextResponse.json(
          { ok: false, message: "Forbidden: Insufficient permissions to create notifications." },
          { status: 403 }
        )
      );
    }

    const body = await request.json();
    const id = body.id || `NOTIF-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const userId = body.userId || body.studentId || "all";
    const title = String(body.title || "Notification").trim().slice(0, 250);
    const message = String(body.message || body.body || "").trim();
    const type = String(body.type || body.category || "info").trim().slice(0, 48);
    const passId = body.passId || null;

    const senderId = String(session.id).trim();
    const senderName = String(session.name || session.role || "Hostel Administration").trim().slice(0, 120);
    const audienceList = userId === "all" ? normalizeAudienceList(body.audience || body.targetAudience) : null;
    const targetAudience = audienceList ? audienceList.join(",") : null;

    await perf.trackDb(() =>
      query(
        `INSERT INTO notifications (id, user_id, title, message, type, is_read, pass_id, sender_id, sender_name, sender_role, target_audience, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, NOW())`,
        [id, userId, title, message, type, passId, senderId, senderName, role, targetAudience]
      )
    );

    if (userId === "all") {
      const pushRoles = audienceList.map((a) => (a === "students" ? "student" : a));
      after(async () => {
        await sendPushToRoles(
          pushRoles,
          {
            title,
            body: message,
            type,
            passId,
            url: pushRoles.length === 1 && pushRoles[0] === "student" ? "/student/notifications" : "/",
          },
          senderId
        ).catch(() => {});
      });
    } else if (String(userId).trim() !== senderId) {
      after(async () => {
        await sendPushToUser(userId, {
          title,
          body: message,
          type,
          passId,
          url: passId ? `/student/passes/${passId}` : "/",
        }).catch(() => {});
      });
    }

    return perf.finish(
      NextResponse.json({
        ok: true,
        data: {
          id,
          userId,
          studentId: userId,
          title,
          message,
          type,
          read: false,
          passId,
          senderId,
          senderName,
          senderRole: role,
          targetAudience,
          createdAt: new Date().toISOString(),
        },
      })
    );
  } catch (err) {
    console.error("[API notifications POST] Error:", err);
    return perf.finish(
      NextResponse.json(
        { ok: false, message: err.message || "Failed to create notification." },
        { status: 500 }
      )
    );
  }
}
