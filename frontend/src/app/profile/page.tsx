"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Gender, Hub } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { SignInCard } from "@/components/dev-login-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { cn, getInitials } from "@/lib/utils";

export default function ProfilePage() {
  const { user, loading, refreshUser, logout } = useAuth();
  const [hubs, setHubs] = useState<Hub[]>([]);

  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender>("UNSPECIFIED");
  const [phoneWhatsapp, setPhoneWhatsapp] = useState("");
  const [workplaceHubId, setWorkplaceHubId] = useState<string>("");
  const [workEmailVerified, setWorkEmailVerified] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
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
      setWorkEmailVerified(user.work_email_verified);
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    setError(null);
    try {
      await api.updateProfile({
        name: name.trim(),
        gender,
        phone_whatsapp: phoneWhatsapp.trim(),
        workplace_hub_id: workplaceHubId ? Number(workplaceHubId) : null,
        work_email_verified: workEmailVerified,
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

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true">
        <div className="h-36 rounded-2xl border border-slate-200 bg-white" />
        <div className="h-72 rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-4">
        <div className="px-1">
          <h1 className="font-display text-xl font-extrabold text-slate-900">
            Commuter Profile
          </h1>
          <p className="text-xs text-slate-500">
            Sign in with Google or Dev Login to join and post rides.
          </p>
        </div>
        <SignInCard />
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
    <div className="space-y-4">
      {/* Identity & Reliability Card */}
      <Card className="border-teal-200/80">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {user.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.avatar_url}
                  alt={user.name}
                  className="h-12 w-12 shrink-0 rounded-full object-cover border border-slate-200"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#0F766E] font-display text-base font-extrabold text-white">
                  {getInitials(user.name)}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-display text-base font-extrabold text-slate-900">
                  <span className="truncate">{user.name}</span>
                  {user.work_email_verified && (
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
                  )}
                </div>
                <div className="truncate text-xs text-slate-500">
                  {user.email}
                </div>
                {reliabilityPct !== null && (
                  <div className="mt-1">
                    <Badge variant={reliabilityPct >= 90 ? "emerald" : "amber"}>
                      {reliabilityPct}% Reliable Commuter
                    </Badge>
                  </div>
                )}
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={logout}
              className="shrink-0 text-rose-700 hover:bg-rose-50"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="rounded-xl border border-emerald-200/80 bg-[#A8ECE4]/35 p-3">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#005C55]">
                <UserCheck className="h-3.5 w-3.5" />
                Completed Rides
              </div>
              <div className="mt-0.5 font-display tabular-nums text-2xl font-black text-[#005C55]">
                {user.completed_rides}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-[#F6F8F8] p-3">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                No-Shows
              </div>
              <div className="mt-0.5 font-display tabular-nums text-2xl font-black text-slate-900">
                {user.no_show_count}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit Preferences */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm text-[#005C55]">
            <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
            Commuter Preferences &amp; Safety
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="space-y-1">
              <Label htmlFor="prof-name">Display Name</Label>
              <Input
                id="prof-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="prof-gender">Gender</Label>
              <Select
                id="prof-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as Gender)}
              >
                <option value="UNSPECIFIED">Prefer not to say</option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </Select>
              <p className="text-[11px] text-slate-500 pl-1">
                Required to join or host Women-Only rides.
              </p>
            </div>

            <div className="space-y-1">
              <Label htmlFor="prof-wa">WhatsApp Number</Label>
              <Input
                id="prof-wa"
                type="tel"
                placeholder="+919876543210"
                value={phoneWhatsapp}
                onChange={(e) => setPhoneWhatsapp(e.target.value)}
              />
              <p className="text-[11px] text-slate-500 pl-1">
                Hidden until your ride seat request is approved.
              </p>
            </div>

            <div className="space-y-1">
              <Label htmlFor="prof-hub">Primary Workplace Hub</Label>
              <Select
                id="prof-hub"
                value={workplaceHubId}
                onChange={(e) => setWorkplaceHubId(e.target.value)}
              >
                <option value="">Select workplace...</option>
                {(workplaceHubs.length > 0 ? workplaceHubs : hubs).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-[#F6F8F8] px-3.5 py-3">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Verified Workplace Commuter Badge
                </div>
                <div className="text-[11px] text-slate-500">
                  Indicates Cyberpark / HiLITE office email verified
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={workEmailVerified}
                aria-label="Verified Workplace Commuter Badge"
                onClick={() => setWorkEmailVerified((v) => !v)}
                className={cn(
                  "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                  workEmailVerified ? "bg-[#0F766E]" : "bg-slate-300"
                )}
              >
                <span
                  className={cn(
                    "inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform",
                    workEmailVerified ? "translate-x-6" : "translate-x-1"
                  )}
                />
              </button>
            </div>

            {error && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {error}
              </p>
            )}

            {savedNotice && (
              <div className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                Profile saved!
              </div>
            )}

            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? "Saving..." : "Save Profile"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="flex justify-center">
        <Badge variant="slate">Kozhikode QuickShare MVP</Badge>
      </div>
    </div>
  );
}

