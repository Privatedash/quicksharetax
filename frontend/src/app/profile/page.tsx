"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CheckCircle2, LogOut, ShieldAlert, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { Gender, Hub } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { BrandLockup } from "@/components/brand-logo";
import { SignInCard } from "@/components/dev-login-card";
import { cn, formatShortHubName, getInitials, isValidPhoneNumber } from "@/lib/utils";

export default function ProfilePage() {
  const { user, loading, refreshUser, logout } = useAuth();
  const [hubs, setHubs] = useState<Hub[]>([]);

  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender>("UNSPECIFIED");
  const [phoneWhatsapp, setPhoneWhatsapp] = useState("");
  const [workplaceHubId, setWorkplaceHubId] = useState<string>("");

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getHubs().then(setHubs).catch(() => {});
  }, []);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setGender(user.gender);
      setPhoneWhatsapp(user.phone_whatsapp || "");
      setWorkplaceHubId(
        user.workplace_hub_id ? String(user.workplace_hub_id) : ""
      );
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPhone = phoneWhatsapp.trim();
    if (trimmedPhone && !isValidPhoneNumber(trimmedPhone)) {
      setError("Enter a valid phone number (10 to 15 digits, optional leading +).");
      return;
    }
    setSaving(true);
    setSavedNotice(false);
    setError(null);
    try {
      await api.updateProfile({
        name: name.trim(),
        gender,
        phone_whatsapp: trimmedPhone,
        workplace_hub_id: workplaceHubId ? Number(workplaceHubId) : null,
      });
      await refreshUser();
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setError(null);
    try {
      await api.deleteMe();
      await logout();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete account");
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white animate-pulse" aria-busy="true">
        <div className="h-[190px] w-full bg-[#005c55]/90 px-4 pt-5">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-full bg-white/25" />
            <div className="space-y-2">
              <div className="h-5 w-32 rounded bg-white/25" />
              <div className="h-3 w-44 rounded bg-white/15" />
            </div>
          </div>
        </div>
        <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-5 space-y-4">
          <div className="mx-auto h-1 w-9 rounded-full bg-[#bdc9c6]/60" />
          <div className="h-12 rounded-xl bg-[#f2f4f4]" />
          <div className="h-12 rounded-xl bg-[#f2f4f4]" />
          <div className="h-12 rounded-xl bg-[#f2f4f4]" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="bg-white">
        <section className="relative w-full overflow-hidden bg-gradient-to-br from-[#00201d] via-[#005c55] to-[#0f766e] px-4 pt-4 pb-9 text-white">
          <BrandLockup
            tone="dark"
            size="md"
            subtitle="Kozhikode Shared Auto & Cab"
            className="mb-3"
          />
          <h1 className="font-display text-[20px] font-bold text-white">
            Sign in to QuickShare (QST)
          </h1>
          <p className="mt-0.5 text-[12px] text-[#a3faef]">
            Verify your commuter badge to post and join shared rides.
          </p>
        </section>

        <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-4">
          <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-[#bdc9c6]/60" />
          <SignInCard />
        </div>
      </div>
    );
  }

  const workplaceHubs = hubs.filter((h) => h.category === "WORKPLACE");
  const totalTracked = user.completed_rides + user.no_show_count;
  const reliabilityPct =
    totalTracked > 0
      ? Math.round((user.completed_rides / totalTracked) * 100)
      : null;

  return (
    <div className="bg-white">
      {/* 1. Spatial Commuter Identity Canvas */}
      <section className="relative w-full overflow-hidden bg-gradient-to-br from-[#00201d] via-[#005c55] to-[#0f766e] px-4 pt-3.5 pb-9 text-white">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <Link href="/" className="min-w-0">
            <BrandLockup
              tone="dark"
              size="sm"
              subtitle="Commuter Profile & Safety"
            />
          </Link>
          <button
            type="button"
            onClick={logout}
            aria-label="Sign out"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-white/20 bg-[#00201d]/60 px-3 py-1.5 text-[12px] font-semibold text-white transition-all active:scale-95"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>

        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {user.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatar_url}
                alt={user.name}
                className="h-12 w-12 shrink-0 rounded-full border border-white/30 object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#ffb95f] font-display text-[20px] font-bold text-[#2a1700]">
                {getInitials(user.name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-display truncate text-[20px] font-bold text-white">
                  {user.name}
                </h1>
                {user.work_email_verified && (
                  <BadgeCheck
                    className="h-4.5 w-4.5 shrink-0 text-[#ffb95f]"
                    aria-label="Verified workplace badge"
                  />
                )}
              </div>
              <p className="truncate text-[12px] text-[#a3faef]">
                {user.email}
              </p>
            </div>
          </div>
        </div>

        {/* Inline Reliability Metrics */}
        <div className="flex items-center justify-between border-t border-white/15 pt-3">
          <Link
            href="/my-rides?tab=past"
            className="group transition-opacity hover:opacity-90"
          >
            <span className="font-display block tabular-nums text-[18px] font-bold text-white">
              {user.completed_rides}
            </span>
            <span className="text-[12px] text-[#a3faef] underline-offset-2 group-hover:underline">
              Completed Rides →
            </span>
          </Link>
          <div className="h-7 w-px bg-white/20" />
          <div>
            <span className="font-display block tabular-nums text-[18px] font-bold text-white">
              {user.no_show_count}
            </span>
            <span className="text-[12px] text-[#a3faef]">No-Shows</span>
          </div>
          <div className="h-7 w-px bg-white/20" />
          <div>
            <span className="font-display block tabular-nums text-[18px] font-bold text-[#ffb95f]">
              {reliabilityPct !== null ? `${reliabilityPct}%` : "New"}
            </span>
            <span className="text-[12px] text-[#a3faef]">On-Time</span>
          </div>
        </div>
      </section>

      {/* 2. Borderless Preferences & Safety Sheet */}
      <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-3.5">
        <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-[#bdc9c6]/60" />

        <form onSubmit={handleSave} className="divide-y divide-[#bdc9c6]/40">
          <div className="space-y-1.5 pb-3.5">
            <label
              htmlFor="prof-name"
              className="block text-[11px] font-semibold uppercase text-[#3e4947]"
            >
              Display Name
            </label>
            <input
              id="prof-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="h-11 w-full rounded-xl border-0 bg-[#f2f4f4] px-3.5 text-[14px] text-[#191c1d] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
            />
          </div>

          <div className="space-y-1.5 py-3.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="prof-gender"
                className="text-[11px] font-semibold uppercase text-[#3e4947]"
              >
                Gender
              </label>
              <span className="text-[11px] text-[#3e4947]">
                For Women-Only Rides
              </span>
            </div>
            <select
              id="prof-gender"
              value={gender}
              onChange={(e) => setGender(e.target.value as Gender)}
              className="h-11 w-full cursor-pointer rounded-xl border-0 bg-[#f2f4f4] px-3.5 text-[14px] text-[#191c1d] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
            >
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
              <option value="OTHER">Other</option>
              <option value="UNSPECIFIED">Prefer not to say</option>
            </select>
          </div>

          <div className="space-y-1.5 py-3.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="prof-wa"
                className="text-[11px] font-semibold uppercase text-[#3e4947]"
              >
                WhatsApp Number
              </label>
              <span className="text-[11px] text-[#3e4947]">
                Private unless you click Share Number
              </span>
            </div>
            <input
              id="prof-wa"
              type="tel"
              placeholder="+91 98765 43210"
              value={phoneWhatsapp}
              onChange={(e) => setPhoneWhatsapp(e.target.value)}
              className="h-11 w-full rounded-xl border-0 bg-[#f2f4f4] px-3.5 text-[14px] tabular-nums text-[#191c1d] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
            />
          </div>

          <div className="space-y-1.5 py-3.5">
            <label
              htmlFor="prof-hub"
              className="block text-[11px] font-semibold uppercase text-[#3e4947]"
            >
              Primary Workplace Hub
            </label>
            <select
              id="prof-hub"
              value={workplaceHubId}
              onChange={(e) => setWorkplaceHubId(e.target.value)}
              className="h-11 w-full cursor-pointer rounded-xl border-0 bg-[#f2f4f4] px-3.5 text-[14px] text-[#191c1d] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
            >
              <option value="">Select workplace...</option>
              {(workplaceHubs.length > 0 ? workplaceHubs : hubs).map((h) => (
                <option key={h.id} value={h.id}>
                  {formatShortHubName(h.name)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 py-4">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-[#191c1d]">
                Workplace Verification
              </p>
              <p className="mt-0.5 text-[12px] text-[#3e4947]">
                {user.work_email_verified
                  ? "Verified workplace domain"
                  : "Only verified server-side via organization email"}
              </p>
            </div>
            <span
              className={cn(
                "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                user.work_email_verified
                  ? "bg-[#a8ece4] text-[#266d67]"
                  : "bg-[#f2f4f4] text-[#3e4947]"
              )}
            >
              {user.work_email_verified ? "Verified" : "Unverified"}
            </span>
          </div>

          {(error || savedNotice) && (
            <div className="py-3">
              {error && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {error}
                </p>
              )}
              {savedNotice && (
                <div className="flex items-center gap-1.5 rounded-xl bg-[#a8ece4]/60 px-3 py-2 text-xs font-semibold text-[#00504a]">
                  <CheckCircle2 className="h-4 w-4" />
                  Profile Saved
                </div>
              )}
            </div>
          )}

          <div className="pt-4 pb-2 space-y-3">
            <button
              type="submit"
              disabled={saving}
              className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0f766e] text-[14px] font-semibold text-white shadow-md transition-all hover:bg-[#005c55] active:scale-[0.98] disabled:opacity-60"
            >
              <span>{saving ? "Saving..." : "Save Profile"}</span>
            </button>
          </div>
        </form>

        <div className="mt-4 border-t border-[#bdc9c6]/40 py-4">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-semibold text-[#ba1a1a] hover:underline"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Account &amp; Data</span>
            </button>
          ) : (
            <div className="space-y-2 rounded-2xl bg-[#ffdad6]/60 p-3">
              <div className="flex items-center gap-1.5 text-[12px] font-bold text-[#93000a]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>Permanently delete your account, rides, and messages?</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDeleteAccount}
                  className="cursor-pointer rounded-full bg-[#ba1a1a] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                >
                  {deleting ? "Deleting..." : "Confirm Delete"}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                  className="cursor-pointer rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-[#191c1d]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
