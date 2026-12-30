"use client";

import React from "react";

/**
 * Persistent-until-sign-out session policy:
 * Automatic client-side idle logout is disabled so users stay signed in
 * across inactivity, browser restarts, and device restarts until they
 * explicitly sign out or their server-side session is revoked.
 */
export function IdleTimeoutProvider({ children }) {
  return <>{children}</>;
}

export default IdleTimeoutProvider;
