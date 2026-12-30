import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { verifyServerSession } from "@/lib/auth/session.js";

export async function PATCH(request, context) {
  try {
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      );
    }
    const session = verification.session;
    const authUserId = String(session.studentId || session.id).trim();
    const sessionId = String(session.id).trim();
    const role = String(session.role || "").toLowerCase();

    const params = await context.params;
    const id = params?.id;
    const body = await request.json().catch(() => ({}));

    if (id === "all" || body.all) {
      const tasks = [
        query(
          "UPDATE notifications SET is_read = 1 WHERE user_id = ? OR user_id = ?",
          [authUserId, sessionId]
        ),
      ];
      if (role === "student") {
        tasks.push(
          query(
            `INSERT IGNORE INTO notification_reads (notification_id, user_id)
             SELECT id, ? FROM notifications WHERE user_id = 'all'`,
            [authUserId]
          )
        );
      }
      await Promise.all(tasks);
      return NextResponse.json({ ok: true, message: "All notifications marked as read." });
    }

    // Check whether notification is a student broadcast ('all') or owned by this account
    const result = await query(
      "UPDATE notifications SET is_read = 1 WHERE id = ? AND (user_id = ? OR user_id = ?)",
      [id, authUserId, sessionId]
    );
    if (result && result.affectedRows > 0) {
      return NextResponse.json({ ok: true, message: "Notification marked as read." });
    }

    if (role === "student") {
      const broadcastRows = await query(
        "SELECT id FROM notifications WHERE id = ? AND user_id = 'all' LIMIT 1",
        [id]
      );
      if (broadcastRows && broadcastRows.length > 0) {
        await query(
          "INSERT IGNORE INTO notification_reads (notification_id, user_id) VALUES (?, ?)",
          [id, authUserId]
        );
        return NextResponse.json({ ok: true, message: "Notification marked as read." });
      }
    }

    return NextResponse.json(
      { ok: false, message: "Notification not found or unauthorized." },
      { status: 404 }
    );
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
    const authUserId = String(session.studentId || session.id).trim();

    const params = await context.params;
    const id = params?.id;

    const result = await query(
      "DELETE FROM notifications WHERE id = ? AND (user_id = ? OR user_id = ?)",
      [id, authUserId, String(session.id).trim()]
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
