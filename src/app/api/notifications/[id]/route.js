import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { verifyServerSession } from "@/lib/auth/session.js";
import { ensureNotificationSchema } from "@/lib/server/notificationSchema.js";

export async function PATCH(request, context) {
  try {
    const [verification] = await Promise.all([
      verifyServerSession(request),
      ensureNotificationSchema(),
    ]);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      );
    }
    const session = verification.session;
    const sessionId = String(session.id).trim();
    const authUserId = String(session.studentId || session.id).trim();
    const role = String(session.role || "").toLowerCase();

    const params = await context.params;
    const id = params?.id;
    const body = await request.json().catch(() => ({}));

    if (id === "all" || body.all) {
      await query(
        "UPDATE notifications SET is_read = 1 WHERE (user_id = ? OR user_id = ?) AND is_read = 0",
        [authUserId, sessionId]
      );

      // Record per-user read state for broadcast ('all') announcements visible to this user
      if (role !== "warden") {
        const audienceCond =
          role === "student"
            ? "(target_audience IS NULL OR target_audience = '' OR target_audience = 'all' OR FIND_IN_SET('students', target_audience) > 0 OR FIND_IN_SET('student', target_audience) > 0)"
            : "(target_audience IS NOT NULL AND (target_audience = 'all' OR FIND_IN_SET(?, target_audience) > 0))";
        const audParams = role === "student" ? [authUserId, sessionId] : [authUserId, sessionId, role];
        await query(
          `INSERT IGNORE INTO notification_reads (notification_id, user_id)
           SELECT id, ?
           FROM notifications
           WHERE user_id = 'all' AND (sender_id IS NULL OR sender_id != ?) AND ${audienceCond}`,
          audParams
        );
      }

      return NextResponse.json({ ok: true, message: "All notifications marked as read." });
    }

    // Check if target is a broadcast ('all') notification or personal notification
    const rows = await query(
      "SELECT id, user_id, sender_id FROM notifications WHERE id = ? LIMIT 1",
      [id]
    );
    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { ok: false, message: "Notification not found." },
        { status: 404 }
      );
    }

    const notif = rows[0];
    if (notif.user_id === "all") {
      if (notif.sender_id && String(notif.sender_id) === sessionId) {
        return NextResponse.json(
          { ok: false, message: "Cannot mark own broadcast as recipient notification." },
          { status: 403 }
        );
      }
      await query(
        "INSERT IGNORE INTO notification_reads (notification_id, user_id) VALUES (?, ?)",
        [id, authUserId]
      );
      return NextResponse.json({ ok: true, message: "Notification marked as read." });
    }

    const result = await query(
      "UPDATE notifications SET is_read = 1 WHERE id = ? AND (user_id = ? OR user_id = ?)",
      [id, authUserId, sessionId]
    );
    if (!result || result.affectedRows === 0) {
      return NextResponse.json(
        { ok: false, message: "Notification not found or unauthorized." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, message: "Notification marked as read." });
  } catch (err) {
    console.error("[API notifications PATCH] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to update notification." },
      { status: 500 }
    );
  }
}

export async function DELETE(request, context) {
  try {
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      );
    }
    const session = verification.session;
    const sessionId = String(session.id).trim();
    const authUserId = String(session.studentId || session.id).trim();

    const params = await context.params;
    const id = params?.id;

    const result = await query(
      "DELETE FROM notifications WHERE id = ? AND (user_id = ? OR user_id = ?)",
      [id, authUserId, sessionId]
    );
    if (!result || result.affectedRows === 0) {
      return NextResponse.json(
        { ok: false, message: "Notification not found or unauthorized." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, message: "Notification deleted." });
  } catch (err) {
    console.error("[API notifications DELETE] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to delete notification." },
      { status: 500 }
    );
  }
}
