"use client";

import React from "react";
import { WheelTimePicker } from "@/components/ui/WheelTimePicker.jsx";

/**
 * Controlled 12-hour time selector backed by the mobile-style WheelTimePicker.
 * Stores and emits standard 24-hour "HH:mm" values so existing schemas, drafts,
 * and backend APIs stay unchanged.
 */
export function TimeInput12h(props) {
  return <WheelTimePicker {...props} />;
}

export default TimeInput12h;
