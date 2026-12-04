import { AppShell } from "@/components/home/app-shell";
import { DailyHome } from "@/components/daily/daily-home";

export const metadata = { title: "28-day build · GoodBuild" };

/** The 28-day build (D196, D197). */
export default function DailyPage() {
  return (
    <AppShell active="daily" width="max-w-[1100px]">
      <DailyHome />
    </AppShell>
  );
}
