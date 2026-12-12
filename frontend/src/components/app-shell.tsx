"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CarFront,
  Compass,
  MessageSquareText,
  UserCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Explore", icon: Compass },
  { href: "/community", label: "Corridors", icon: MessageSquareText },
  { href: "/my-rides", label: "My Rides", icon: CarFront },
  { href: "/profile", label: "Profile", icon: UserCircle2 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const hasFloatingDock =
    pathname === "/" ||
    pathname.startsWith("/community") ||
    (pathname.startsWith("/rides/") && pathname !== "/rides/new");

  return (
    <div className="min-h-dvh bg-[#eef2f2]">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-white shadow-xl ring-1 ring-slate-200/80">
        {/* Main Scrollable Content (each page renders its own Spatial Header + Seamless Sheet) */}
        <main
          className={cn(
            "flex-1 bg-white",
            hasFloatingDock ? "pb-36" : "pb-24"
          )}
        >
          {children}
        </main>

        {/* Bottom Mobile Navigation Bar */}
        <nav className="fixed bottom-0 left-1/2 z-50 w-full max-w-md -translate-x-1/2 border-t border-[#bdc9c6]/40 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
          <div className="grid grid-cols-4 py-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/" ||
                    (pathname.startsWith("/rides/") && pathname !== "/rides/new")
                  : item.href === "/my-rides"
                  ? pathname.startsWith("/my-rides") ||
                    pathname === "/rides/new"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "mx-auto flex flex-col items-center justify-center gap-0.5 rounded-full px-3.5 py-1 text-[11px] font-semibold transition-all active:scale-95",
                    active
                      ? "bg-[#a8ece4] text-[#266d67]"
                      : "text-[#3e4947] hover:bg-[#f2f4f4]"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-5 w-5",
                      active ? "stroke-[2.3]" : "stroke-[1.9]"
                    )}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
