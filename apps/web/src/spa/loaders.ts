import type { LoaderFunctionArgs } from "react-router";
import { loadAdmin, loadMcp, loadHealth, loadMe, loadNiche, loadPerformance, loadPlaybook, loadToday } from "@/app/data";

export const todayLoader = ({ request }: LoaderFunctionArgs) => {
  const params = new URL(request.url).searchParams;
  return loadToday({ ...(params.get("date") ? { date: params.get("date") ?? "" } : {}), ...(params.get("platform") ? { platform: params.get("platform") ?? "" } : {}) });
};

export const nicheLoader = () => loadNiche();
export const performanceLoader = () => loadPerformance();
export const playbookLoader = () => loadPlaybook();
export const healthLoader = () => loadHealth();
/** Runs before every page. Without a session the browser goes to the sign-in page, so the page never renders. */
export const meLoader = async () => {
  const me = await loadMe();
  if (me) return me;
  window.location.assign("/login");
  return await new Promise<never>(() => undefined);
};
export const adminLoader = () => loadAdmin();
export const mcpLoader = () => loadMcp();
