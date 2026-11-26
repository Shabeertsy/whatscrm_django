import React, { useEffect } from "react";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import BottomBar from "./BottomBar";
import { useTeamStore } from "../../store/teamStore";
import { useAppSocket } from "../../hooks/useAppSocket";


interface DashboardLayoutProps {
  children: React.ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const [teamState] = useTeamStore();
  const theme = teamState.theme;

  // Keep a single authenticated WebSocket alive across all pages (Inbox + Notifications)
  useAppSocket();

  useEffect(() => {
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [theme]);

  return (
    <div className={`flex h-screen bg-[#F8F9FA] dark:bg-[#050507] text-slate-800 dark:text-slate-100 font-sans overflow-hidden w-full ${theme === "dark" ? "dark" : ""}`}>
      <div className="hidden md:block">
        <Sidebar />
      </div>
      <div className="flex-1 flex flex-col min-w-0 bg-[#F8F9FA] dark:bg-[#050507] overflow-hidden relative">
        <Topbar />
        <main className="flex-1 flex flex-col min-h-0 overflow-y-auto p-2 md:p-3 min-w-0 pb-24 md:pb-3">
          {children}
        </main>
        <BottomBar />
      </div>
    </div>
  );
}

export default DashboardLayout;
