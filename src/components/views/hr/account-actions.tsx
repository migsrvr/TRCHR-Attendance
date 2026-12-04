"use client";

import type { UserStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { StatusMark } from "@/components/ui/status-mark";
import { createHttpAccountsApi, createMockAccountsApi } from "@/lib/accounts/api";

/** Same rule as the server: case and extra spaces don't matter. */
const sameName = (typed: string, name: string) =>
  typed.trim().replace(/\s+/g, " ").toLowerCase() === name.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Account status with Sign out all devices and Disable / Enable (confirmed in a
 * dialog), and Delete intern (confirmed by typing the intern's name).
 */
export function AccountActions({
  internId,
  name,
  status: initialStatus,
  lastSignInLabel,
  mock,
}: {
  internId: string;
  name: string;
  status: UserStatus;
  lastSignInLabel?: string;
  mock: boolean;
}) {
  const [api] = useState(() => (mock ? createMockAccountsApi() : createHttpAccountsApi()));
  const [status, setStatus] = useState(initialStatus);
  const router = useRouter();
  const [busy, setBusy] = useState<"signout" | "toggle" | "link" | "delete" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [typedName, setTypedName] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const deleteRef = useRef<HTMLDialogElement>(null);
  const disabled = status === "DISABLED";

  async function signOut() {
    if (busy) return;
    setBusy("signout");
    const result = await api.signOutEverywhere(internId);
    setBusy(null);
    setMessage(
      result.ok
        ? { tone: "ok", text: "Signed out everywhere. They'll need their password to scan again." }
        : { tone: "error", text: result.message },
    );
  }

  async function sendLink() {
    if (busy) return;
    setBusy("link");
    const result = await api.resendSetupLink(internId);
    setBusy(null);
    setMessage(
      result.ok
        ? { tone: "ok", text: "Link emailed. It works once and expires in 3 days." }
        : { tone: "error", text: result.message },
    );
  }

  async function toggle() {
    if (busy) return;
    setBusy("toggle");
    const result = await api.setDisabled(internId, !disabled);
    setBusy(null);
    confirmRef.current?.close();
    if (result.ok) {
      setStatus(result.value.status);
      const done = {
        DISABLED: "Account disabled.",
        ACTIVE: "Account turned back on.",
        PENDING: "Account turned back on. They still need a setup link to choose a password.",
      };
      setMessage({ tone: "ok", text: done[result.value.status as keyof typeof done] });
    } else {
      setMessage({ tone: "error", text: result.message });
    }
  }

  async function remove() {
    if (busy || !sameName(typedName, name)) return;
    setBusy("delete");
    setDeleteError(null);
    const result = await api.deleteIntern(internId, typedName);
    if (result.ok) {
      router.replace("/hr/interns?notice=deleted");
      router.refresh();
      return;
    }
    setBusy(null);
    setDeleteError(result.message);
  }

  function closeDelete() {
    deleteRef.current?.close();
    setTypedName("");
    setDeleteError(null);
  }

  return (
    <div className="border-t border-hairline px-5 py-4">
      <p className="text-xs font-semibold leading-4 text-muted-foreground">Account</p>
      <p className="mt-1.5 flex flex-wrap items-center gap-1">
        <StatusMark kind={{ type: "account", value: status }} audience="hr" />
        {lastSignInLabel && !disabled ? (
          <span className="text-xs text-muted-foreground">· last sign-in {lastSignInLabel}</span>
        ) : null}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={signOut} disabled={disabled} aria-busy={busy === "signout"}>
          {busy === "signout" ? "Signing out…" : "Sign out all devices"}
        </Button>
        {disabled ? null : (
          <Button variant="outline" size="sm" onClick={sendLink} aria-busy={busy === "link"}>
            {busy === "link" ? "Sending…" : status === "PENDING" ? "Resend setup link" : "Send password reset link"}
          </Button>
        )}
        {disabled ? (
          <Button variant="outline" size="sm" onClick={toggle} aria-busy={busy === "toggle"}>
            {busy === "toggle" ? "Turning on…" : "Enable account"}
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => confirmRef.current?.showModal()}
            className="border-secondary text-secondary hover:bg-attn-bg"
          >
            Disable account
          </Button>
        )}
      </div>
      {message ? (
        <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "mt-2 text-xs text-attn" : "mt-2 text-xs text-settled"}>
          {message.text}
        </p>
      ) : null}
      <p className="mt-2 text-xs leading-[18px] text-muted-foreground">
        Disabling stops scanning. Attendance and review history are kept.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => deleteRef.current?.showModal()}
          className="border-secondary text-secondary hover:bg-attn-bg"
        >
          Delete intern
        </Button>
        <span className="text-xs leading-[18px] text-muted-foreground">Removes the account and all their records.</span>
      </div>

      <dialog
        ref={deleteRef}
        aria-labelledby="delete-title"
        onClose={() => {
          setTypedName("");
          setDeleteError(null);
        }}
        className="w-[calc(100%-32px)] max-w-[440px] rounded-card border border-border bg-card p-6 text-foreground shadow-[0_12px_32px_rgb(var(--foreground)/0.18)] backdrop:bg-foreground/40"
      >
        <h2 id="delete-title" className="font-heading text-lg font-bold uppercase leading-6 tracking-[0.01em]">
          Delete {name}?
        </h2>
        <p className="mt-2 text-sm leading-[21px] text-muted-foreground">
          This removes their account, scans, selfies and corrections. Their hours leave all DTR reports. This can&apos;t be
          undone. To keep their records, disable the account instead.
        </p>
        <label htmlFor="delete-confirm-name" className="mt-4 block text-[13px] font-semibold leading-[18px]">
          Type <span className="font-bold">{name}</span> to confirm
        </label>
        <input
          id="delete-confirm-name"
          value={typedName}
          onChange={(event) => setTypedName(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={deleteError ? true : undefined}
          aria-describedby={deleteError ? "delete-error" : undefined}
          className="phone-field mt-1.5 h-9 w-full rounded-btn border border-border bg-card px-3 text-foreground aria-[invalid=true]:border-attn"
        />
        {deleteError ? (
          <p id="delete-error" role="alert" className="mt-2 text-xs text-attn">
            {deleteError}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={closeDelete}>
            Cancel
          </Button>
          <Button
            variant="secondary"
            onClick={remove}
            disabled={!sameName(typedName, name) || busy === "delete"}
            aria-busy={busy === "delete"}
          >
            {busy === "delete" ? "Deleting…" : "Delete intern"}
          </Button>
        </div>
      </dialog>

      <dialog
        ref={confirmRef}
        aria-labelledby="disable-title"
        className="w-[calc(100%-32px)] max-w-[440px] rounded-card border border-border bg-card p-6 text-foreground shadow-[0_12px_32px_rgb(var(--foreground)/0.18)] backdrop:bg-foreground/40"
      >
        <h2 id="disable-title" className="font-heading text-lg font-bold uppercase leading-6 tracking-[0.01em]">
          Disable {name}&apos;s account?
        </h2>
        <p className="mt-2 text-sm leading-[21px] text-muted-foreground">
          They&apos;ll be signed out and can&apos;t scan until you turn the account back on. Their attendance, corrections
          and DTR stay as they are.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => confirmRef.current?.close()}>
            Cancel
          </Button>
          <Button variant="secondary" onClick={toggle} aria-busy={busy === "toggle"}>
            {busy === "toggle" ? "Disabling…" : "Disable account"}
          </Button>
        </div>
      </dialog>
    </div>
  );
}
