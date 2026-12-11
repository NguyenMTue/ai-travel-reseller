"use client";

import { useActionState } from "react";
import { LoaderCircle, LogOut } from "lucide-react";

import { logout } from "@/app/actions/auth";

export function AdminSignoutButton({
  variant = "navbar",
  label = "Đăng xuất",
}: {
  variant?: "navbar" | "full";
  label?: string;
}) {
  const [state, submit, pending] = useActionState(logout, undefined);

  const buttonClass =
    variant === "full"
      ? "w-full inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[40px] rounded-lg border border-rose-200 bg-rose-50/80 text-sm font-semibold text-rose-700 hover:bg-rose-100 hover:text-rose-800 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
      : "inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-rose-200 bg-rose-50/80 text-xs sm:text-sm font-semibold text-rose-700 hover:bg-rose-100 hover:text-rose-800 hover:border-rose-300 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-wait";

  return (
    <form action={submit} className={variant === "full" ? "w-full" : "shrink-0"}>
      <button
        type="submit"
        disabled={pending}
        aria-label={label}
        title="Đăng xuất khỏi Back-Office"
        className={buttonClass}
      >
        {pending ? (
          <LoaderCircle className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span>{pending ? "Đang đăng xuất…" : label}</span>
      </button>
      {state?.error && (
        <p role="alert" className="mt-1.5 text-xs text-rose-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
