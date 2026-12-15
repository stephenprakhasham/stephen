"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

export default function ContactOTP() {
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/wholesale/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to send OTP.");
        return;
      }
      localStorage.setItem("contact_otp_phone", phone);
      localStorage.setItem("contact_otp_step", "otp");
      setStep("otp");
    } catch {
      setError("Failed to send OTP. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/wholesale/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: localStorage.getItem("contact_otp_phone"), code }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Invalid or expired OTP.");
        return;
      }
      localStorage.removeItem("contact_otp_phone");
      localStorage.removeItem("contact_otp_step");
      router.push("/contact");
    } catch {
      setError("Failed to verify OTP. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (step === "phone") {
    return (
      <main className="min-h-screen bg-gray-50">
        <div className="container mx-auto py-12 px-4 max-w-md">
          <div className="card card-auth mx-auto w-full max-w-md">
            <div className="card-header">
              <h2 className="card-title">Contact YAGA GROUP</h2>
              <p className="card-subtitle">Verify your identity to send us a message</p>
            </div>
            <div className="card-body">
              <form onSubmit={handlePhoneSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 97876 08569 or your number"
                    className="input input-bordered w-full"
                    required
                  />
                </div>
                <button
                    type="submit"
                    disabled={busy}
                    className="btn btn-primary w-full">
                    {busy ? "Sending…" : "Send OTP"}
                  </button>
                  {error && (
                    <p className="mt-2 text-sm text-red-600">{error}</p>
                  )}
              </form>
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="container mx-auto py-12 px-4 max-w-md">
        <div className="card card-auth mx-auto w-full max-w-md">
          <div className="card-header">
            <h2 className="card-title">Contact YAGA GROUP</h2>
            <p className="card-subtitle">Enter the 6-digit OTP sent to your phone</p>
          </div>
          <div className="card-body">
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <p className="text-sm mb-4">
                An OTP has been sent to <strong>{phone}</strong>. Check your messages.
              </p>
              <div>
                <label className="block text-sm font-medium mb-2">OTP Code</label>
                <input
                  type="number"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  className="input input-bordered w-full"
                  required
                />
              </div>
              {error && (
                <p className="mt-2 text-sm text-red-600">{error}</p>
              )}
              <button
                  type="submit"
                  disabled={busy}
                  className="btn btn-primary w-full">
                  {busy ? "Verifying…" : "Verify OTP"}
                </button>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}