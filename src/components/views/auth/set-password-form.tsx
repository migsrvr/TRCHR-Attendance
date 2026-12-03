"use client";

import { Check, Clock } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { PasswordField } from "@/components/ui/password-field";
import { createHttpAuthApi, createMockAuthApi } from "@/lib/auth/client-api";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { formatShortDate } from "@/lib/ui/format";
import { checkPassword, MIN_PASSWORD_LENGTH } from "@/lib/ui/password";
import type { SetupLinkVM } from "@/lib/ui/view-models";
import { cn } from "@/lib/utils";

function ExpiredLink() {
  return (
    <div className="flex flex-col gap-4 px-6 pb-safe-or-4 pt-6">
      <section className="flex flex-col items-start gap-4 rounded-card border border-border bg-card p-6 shadow-card">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Clock aria-hidden="true" className="size-[22px]" />
        </span>
        <div>
          <h1 className="font-heading text-2xl font-bold uppercase leading-[30px] tracking-[0.01em]">This link has expired</h1>
          <p className="mt-2 text-sm leading-[21px] text-muted-foreground">
            Password links from HR work once and only for a few days. Ask HR to send you a new one.
          </p>
        </div>
      </section>
      <ButtonLink href="/sign-in" size="lg" variant="outline" className="w-full font-medium">
        Go to sign in
      </ButtonLink>
    </div>
  );
}

export function SetPasswordForm({ link, token, mock }: { link: SetupLinkVM | null; token: string; mock: boolean }) {
  const [api] = useState(() => (mock ? createMockAuthApi() : createHttpAuthApi()));
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set by a blocked submit; the message then follows the live checklist.
  const [rulesShown, setRulesShown] = useState(false);
  const [expired, setExpired] = useState(link === null);
  const [agreed, setAgreed] = useState(false);

  if (expired || !link) return <ExpiredLink />;

  const isIntern = link.role === "INTERN";
  // HR sent this to an account that already has a password.
  const isReset = link.purpose === "reset";
  const check = checkPassword({ password, repeat, email: link.email });
  const rules = [
    { key: "minLength", label: `At least ${MIN_PASSWORD_LENGTH} characters`, met: check.minLength },
    { key: "notEmail", label: "Not your email address", met: check.notEmail },
    { key: "matches", label: "Both passwords match", met: check.matches },
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    if (!check.allMet) {
      setRulesShown(true);
      setError(null);
      const firstUnmet = check.minLength && check.notTooLong && check.notEmail ? "setpw-repeat" : "setpw-password";
      document.getElementById(firstUnmet)?.focus();
      return;
    }
    if (isIntern && !agreed) {
      setError("Tick the box to confirm you've read how your data is handled.");
      document.getElementById("setpw-privacy")?.focus();
      return;
    }
    setError(null);
    setSending(true);
    const result = await api.setPassword({
      token,
      newPassword: password,
      ...(isIntern ? { privacyNoticeVersion: PRIVACY_NOTICE_VERSION } : {}),
    });
    if (result.ok) {
      // The server says where to go: on, or to sign in if it could not sign the person in.
      window.location.assign(result.redirectTo);
      return;
    }
    setSending(false);
    if (result.reason === "expired") setExpired(true);
    else if (result.reason === "weak") setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    else if (result.reason === "privacy") setError("The privacy notice changed. Reload this page, then try again.");
    else if (result.reason === "rate-limited") setError("Too many tries. Wait a minute, then try again.");
    else if (result.reason === "server")
      setError("Something went wrong on our side. Try again in a moment. If it keeps happening, tell HR.");
    else setError("Couldn't save. Check your connection and try again.");
  }

  const message =
    rulesShown && !check.allMet
      ? check.notTooLong
        ? "Meet all three rules first."
        : "That password is too long. Use 128 characters or fewer."
      : error;

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4 px-6 pb-safe-or-4 pt-6">
      <div>
        <h1 className="font-heading text-[26px] font-bold uppercase leading-8 tracking-[0.01em]">
          {isReset ? "Choose a new password" : `Welcome, ${link.firstName}`}
        </h1>
        <p className="mt-1 text-sm leading-[21px] text-muted-foreground">
          {isReset
            ? `Hi ${link.firstName}. HR sent you a link to reset your password. Once you save, your old password stops working.`
            : isIntern && link.department && link.startDateIso
              ? `HR set up your internship: ${link.department}, starting ${formatShortDate(link.startDateIso)}. Choose a password to finish your account.`
              : "Your HR account is ready. Choose a password to finish setting it up."}
        </p>
      </div>

      {message ? (
        <p id="setpw-error" role="alert" className="rounded-btn bg-attn-bg px-3.5 py-2.5 text-[13px] font-medium leading-[19px] text-attn">
          {message}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="setpw-email" className="text-[13px] font-semibold leading-[18px]">
          Email
        </label>
        {/* Read-only, but present so password managers save the right username. */}
        <input
          id="setpw-email"
          type="email"
          value={link.email}
          readOnly
          autoComplete="username"
          className="phone-field h-12 w-full rounded-btn border border-border bg-muted px-3.5 text-muted-foreground"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="setpw-password" className="text-[13px] font-semibold leading-[18px]">
          New password
        </label>
        <PasswordField
          id="setpw-password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          invalid={rulesShown && !(check.minLength && check.notTooLong && check.notEmail)}
          describedBy="setpw-rules"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="setpw-repeat" className="text-[13px] font-semibold leading-[18px]">
          Type it again
        </label>
        <PasswordField
          id="setpw-repeat"
          value={repeat}
          onChange={setRepeat}
          autoComplete="new-password"
          invalid={rulesShown && !check.matches}
          describedBy="setpw-rules"
        />
      </div>

      <ul id="setpw-rules" className="flex flex-col gap-1.5 text-[13px] leading-[18px]">
        {rules.map((rule) => (
          <li key={rule.key} data-rule={rule.key} className={cn("flex items-center gap-2", !rule.met && "text-muted-foreground")}>
            {rule.met ? (
              <span className="flex size-4 items-center justify-center rounded-full bg-settled text-white">
                <Check aria-hidden="true" className="size-2.5" strokeWidth={3.5} />
              </span>
            ) : (
              <span aria-hidden="true" className="size-4 rounded-full border-[1.5px] border-inactive" />
            )}
            {rule.label}
            <span className="sr-only">{rule.met ? "(done)" : "(not yet)"}</span>
          </li>
        ))}
      </ul>

      {isIntern ? (
        <label className="flex items-start gap-2.5 text-[13px] leading-[19px]">
          <input
            id="setpw-privacy"
            type="checkbox"
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
            className="mt-0.5 size-4 shrink-0"
          />
          <span>
            I&apos;ve read{" "}
            <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-primary underline">
              how my data is handled
            </a>
            , including the selfie and location saved with each scan.
          </span>
        </label>
      ) : null}

      {isIntern ? (
        <p className="text-xs leading-[18px] text-muted-foreground">
          Next, you&apos;ll allow the camera and location so you can scan at the office. It takes about a minute.
        </p>
      ) : null}

      <Button type="submit" size="lg" className="w-full" aria-busy={sending}>
        {sending ? "Saving…" : isReset ? "Save new password" : isIntern ? "Save and continue" : "Save password and sign in"}
      </Button>

      <p className="text-xs leading-[18px] text-muted-foreground">This link works once and expires {link.expiresLabel}.</p>
    </form>
  );
}
