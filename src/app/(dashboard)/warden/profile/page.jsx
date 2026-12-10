"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoadingScreen } from "@/components/ui/LoadingScreen.jsx";

/**
 * Legacy /warden/profile route safely redirects to /warden/settings
 * where Warden profile management now lives.
 */
export default function WardenProfileRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/warden/settings");
  }, [router]);

  return <LoadingScreen message="Redirecting to Warden Settings..." />;
}
