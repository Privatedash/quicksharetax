"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CarFront,
  MessageSquareText,
  PlusCircle,
  ShieldCheck,
  UserCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";

const NAV_ITEMS = [
  { href: "/", label: "Rides", icon: CarFront },
  { href: "/community", label: "Corridors", icon: MessageSquareText },
  { href: "/rides/new", label: "Post Ride", icon: PlusCircle },
  { href: "/profile", label: "Profile", icon: UserCircle2 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();

  return (
    <div className="min-h-dvh bg-[#eef2f2]">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#F8FAFA] shadow-xl ring-1 ring-slate-200/80">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur-md">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-[#F59E0B] shadow-xs">
              <CarFront className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                Kozhikode QuickShare
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Hub-to-Work Auto &amp; Cab Split
              </div>
            </div>
          </Link>

          <Link
            href="/profile"
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
              user
                ? "border-teal-200 bg-teal-50/70 text-[#005C55] hover:bg-teal-100/70"
                : "border-slate-200 bg-slate-50 text-[#0F766E] hover:bg-slate-100"
            )}
          >
            {user ? (
              <>
                {user.work_email_verified && (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                )}
                <span className="max-w-[96px] truncate">
                  {user.name.split(" ")[0]}
                </span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </Link>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 px-4 pb-24 pt-4">{children}</main>

        {/* Bottom Mobile Navigation Bar */}
        <nav className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-slate-200 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur-md">
          <div className="grid grid-cols-4 py-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/" ||
                    (pathname.startsWith("/rides/") && pathname !== "/rides/new")
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-semibold transition-all",
                    active
                      ? "bg-[#A8ECE4]/45 text-[#005C55]"
                      : "text-slate-500 hover:text-slate-800"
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

