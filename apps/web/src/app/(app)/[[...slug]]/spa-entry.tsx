"use client";

import dynamic from "next/dynamic";
import { ShellSkeleton } from "@/spa/shell";

/** The signed-in app is a client-side React Router app. It never renders on the server. */
const SpaApp = dynamic(() => import("@/spa/app"), { ssr: false, loading: () => <ShellSkeleton /> });

export default function SpaEntry() {
  return <SpaApp />;
}
