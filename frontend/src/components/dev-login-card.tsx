"use client";

import React, { useState } from "react";
import { Chrome, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/components/auth-provider";
import type { Gender } from "@/lib/types";

const DEMO_PERSONAS = [
  {
    email: "aisha@ulcyberpark.in",
    name: "Aisha K",
    gender: "FEMALE" as Gender,
    phone_whatsapp: "+919876543210",
    work_email_verified: true,
    tag: "Female • UL CyberPark • Verified",
  },
  {
    email: "rahul@govtcyberpark.in",
    name: "Rahul Menon",
    gender: "MALE" as Gender,
    phone_whatsapp: "+919847011223",
    work_email_verified: true,
    tag: "Male • Govt. Cyberpark • Verified",
  },
  {
    email: "meera@hilite.in",
    name: "Meera Nair",
    gender: "FEMALE" as Gender,
    phone_whatsapp: "+919447556677",
    work_email_verified: false,
    tag: "Female • HiLITE City",
  },
];

export function SignInCard({ onSuccess }: { onSuccess?: () => void }) {
  const {
    loginWithGoogle,
    loginWithDev,
    devLoginEnabled,
    googleOAuthConfigured,
  } = useAuth();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender>("UNSPECIFIED");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePersona = async (persona: (typeof DEMO_PERSONAS)[number]) => {
    setSubmitting(true);
    setError(null);
    try {
      await loginWithDev(persona);
      onSuccess?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dev login failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomDev = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await loginWithDev({
        email: email.trim(),
        name: name.trim(),
        gender,
      });
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dev login failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="border-teal-200/80">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <BrandMark size={24} />
          <span>Sign in to QuickShare</span>
          <span className="rounded-full bg-[#a8ece4] px-2 py-0.5 text-[10px] font-bold text-[#00504a]">
            QST
          </span>
        </CardTitle>
        <p className="text-xs text-slate-500">
          Verified commuters keep Kozhikode pickups safe and reliable.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {googleOAuthConfigured ? (
          <Button
            type="button"
            variant="outline"
            className="w-full border-slate-300 font-semibold"
            onClick={() => loginWithGoogle()}
          >
            <Chrome className="h-4 w-4 text-teal-700" />
            Continue with Google
          </Button>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
            Google OAuth keys not configured in <code className="font-mono">.env.local</code> — use Dev Login below for local testing.
          </div>
        )}

        {devLoginEnabled && (
          <div className="space-y-3 border-t border-slate-100 pt-3">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700">
              <Sparkles className="h-3.5 w-3.5" />
              Dev Login (Local Testing)
            </div>

            <div className="grid gap-2">
              {DEMO_PERSONAS.map((p) => (
                <button
                  key={p.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => handlePersona(p)}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-left transition hover:border-teal-400 hover:bg-teal-50/40 disabled:opacity-50 cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-slate-500">{p.tag}</div>
                  </div>
                  <span className="rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white">
                    Use
                  </span>
                </button>
              ))}
            </div>

            <form onSubmit={handleCustomDev} className="space-y-2.5 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="dev-name">Name</Label>
                  <Input
                    id="dev-name"
                    placeholder="e.g. Arjun V"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="dev-gender">Gender</Label>
                  <Select
                    id="dev-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as Gender)}
                  >
                    <option value="UNSPECIFIED">Unspecified</option>
                    <option value="FEMALE">Female</option>
                    <option value="MALE">Male</option>
                    <option value="OTHER">Other</option>
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor="dev-email">Email</Label>
                <Input
                  id="dev-email"
                  type="email"
                  placeholder="commuter@kozhikode.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <Button
                type="submit"
                variant="amber"
                className="w-full"
                disabled={submitting}
              >
                {submitting ? "Signing in..." : "Dev Sign In"}
              </Button>
            </form>
          </div>
        )}

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

