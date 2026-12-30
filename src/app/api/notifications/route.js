import { after, NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { sendPushToAllStudents, sendPushToUser } from "@/lib/server/webPush.js";
import { verifyServerSession } from "@/lib/auth/session.js";
import { createPerfTracker } from "@/lib/server/perfLogger.js";

async function readSession(request) {
  const verification = await verifyServerSession(request);
  return verification.ok ? verification.session : null;
}

export async function GET(request) {
  const perf = createPerfTracker("GET /api/notifications");
  try {
    const session = await perf.trackDb(() => readSession(request));
    if (!session?.id || !session?.role) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const role = String(session.role).toLowerCase();
    const sessionId = String(session.id).trim();
    const authUserId = String(session.studentId || session.id).trim();
    const { searchParams } = new URL(request.url);
    const unreadOnly = searchParams.get("unreadOnly") === "true";
    const category = searchParams.get("category") || "";
    const scope = String(searchParams.get("scope") || "").toLowerCase();

    const whereClauses = [];
    const params = [];

    // Strict account-level isolation: never trust client-supplied userId/studentId
    if (role === "student") {
      if (authUserId === sessionId) {
        whereClauses.push("(n.user_id = ? OR n.user_id = 'all')");
        params.push(authUserId);
      } else {
        whereClauses.push("(n.user_id = ? OR n.user_id = ? OR n.user_id = 'all')");
        params.push(authUserId, sessionId);
      }
    } else if (scope === "announcements" && ["warden", "correspondent", "admin"].includes(role)) {
      whereClauses.push("(n.type IN ('circular', 'announcement') AND (n.user_id = ? OR n.user_id = ? OR n.user_id = 'all'))");
      params.push(authUserId, sessionId);
    } else {
      // Warden (Boys vs Girls), Staff, HOD, Correspondent strictly see only their own account notifications
      whereClauses.push("(n.user_id = ? OR n.user_id = ?)");
      params.push(authUserId, sessionId);
    }

    if (unreadOnly) {
      whereClauses.push("((n.is_read = 0 AND n.user_id != 'all') OR (n.user_id = 'all' AND nr.notification_id IS NULL))");
    }

    if (category && category !== "all") {
      whereClauses.push("n.type = ?");
      params.push(category);
    }

    const whereSQL = whereClauses.length ? "WHERE " + whereClauses.join(" AND ") : "";
    const sql = `
      SELECT n.id, n.user_id, n.title, n.message, n.type,
             CASE
               WHEN n.user_id = 'all' THEN (nr.notification_id IS NOT NULL)
               ELSE (n.is_read = 1 OR nr.notification_id IS NOT NULL)
             END AS is_read,
             n.pass_id, n.created_at
      FROM notifications n
      LEFT JOIN notification_reads nr
        ON nr.notification_id = n.id AND nr.user_id = ?
      ${whereSQL}
      ORDER BY n.created_at DESC
      LIMIT 100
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
      read: Boolean(r.is_read),
      passId: r.pass_id || null,
      date: r.created_at,
      createdAt: r.created_at,
    }));

    return perf.finish(NextResponse.json({ ok: true, data, total: data.length }));
  } catch (err) {
    console.error("[API notifications GET] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to fetch notifications." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const session = await readSession(request);
    if (!session?.id || !session?.role) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }
    const role = String(session.role).toLowerCase();
    if (!["warden", "staff", "hod", "correspondent", "admin"].includes(role)) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Insufficient permissions to create notifications." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const id = body.id || `NOTIF-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const userId = body.userId || body.studentId || "all";
    const title = body.title || "Notification";
    const message = body.message || body.body || "";
    const type = body.type || body.category || "info";
    const passId = body.passId || null;

    await query(
      `INSERT INTO notifications (id, user_id, title, message, type, is_read, pass_id, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, NOW())`,
      [id, userId, title, message, type, passId]
    );

    if (userId === "all") {
      after(async () => {
        await sendPushToAllStudents({
          title,
          body: message,
          type,
          passId,
          url: "/student/notifications",
        }).catch(() => {});
      });
    } else {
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

    return NextResponse.json({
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
        createdAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error("[API notifications POST] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to create notification." },
      { status: 500 }
    );
  }
}
