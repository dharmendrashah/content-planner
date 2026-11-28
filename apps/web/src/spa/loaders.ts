import type { LoaderFunctionArgs } from "react-router";
import { loadHealth, loadNiche, loadPerformance, loadPlaybook, loadToday } from "@/app/data";

export const todayLoader = ({ request }: LoaderFunctionArgs) => {
  const params = new URL(request.url).searchParams;
  return loadToday({ ...(params.get("date") ? { date: params.get("date") ?? "" } : {}), ...(params.get("platform") ? { platform: params.get("platform") ?? "" } : {}) });
};

export const nicheLoader = () => loadNiche();
export const performanceLoader = () => loadPerformance();
export const playbookLoader = () => loadPlaybook();
export const healthLoader = () => loadHealth();
