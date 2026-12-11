"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  CreditCard,
  ShieldAlert,
  Users,
  Video,
  LogOut,
  ExternalLink,
  Shield,
} from "lucide-react";
import { Brand } from "@/src/components/brand";
import { logout } from "@/app/actions/auth";

export function AdminNavbar({
  preview = false,
  pendingCount = 0,
  adminName = "Super Admin",
  adminRole = "super_admin",
}: {
  preview?: boolean;
  pendingCount?: number;
  adminName?: string;
  adminRole?: string;
}) {
  const pathname = usePathname();
  const root = preview ? "/preview/admin" : "/admin";

  const navItems = [
    {
      href: root,
      label: "Tổng quan",
      icon: LayoutDashboard,
      active: pathname === root,
    },
    {
      href: `${root}/payouts`,
      label: "Duyệt rút tiền",
      icon: CreditCard,
      badge: pendingCount > 0 ? pendingCount : undefined,
      active: pathname.startsWith(`${root}/payouts`),
    },
    {
      href: `${root}/fraud`,
      label: "Chống gian lận",
      icon: ShieldAlert,
      active: pathname.startsWith(`${root}/fraud`),
    },
    {
      href: `${root}/partners`,
      label: "Quản lý đối tác",
      icon: Users,
      active: pathname.startsWith(`${root}/partners`),
    },
    {
      href: `${root}/tiktok-test`,
      label: "Link TikTok Test",
      icon: Video,
      active: pathname.startsWith(`${root}/tiktok-test`),
    },
  ];

  return (
    <header className="bg-white/88 backdrop-blur-md border-b border-border sticky top-0 z-40 text-foreground shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-3">
          {/* Logo & Portal Badge */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 shrink-0">
              <Brand href={root} />
            </div>
            <div className="hidden 2xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold whitespace-nowrap shrink-0">
              <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>Back-Office Super Admin</span>
            </div>
            {preview && (
              <span className="text-xs px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium whitespace-nowrap shrink-0">
                Preview Mode
              </span>
            )}
          </div>

          {/* Navigation Links */}
          <nav className="hidden lg:flex items-center gap-1 min-w-0 shrink-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-xl text-xs xl:text-sm whitespace-nowrap shrink-0 transition-all border ${
                    item.active
                      ? "bg-blue-50 text-blue-700 font-semibold border-blue-200 shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-slate-100/80 border-transparent font-medium"
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${item.active ? "text-primary" : "text-muted-foreground"}`} />
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="ml-0.5 px-1.5 py-0.5 text-xs font-bold rounded-full bg-rose-500 text-white animate-pulse">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* User profile & actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden md:flex flex-col text-right font-sans min-w-0">
              <span
                className="font-sans text-xs font-semibold text-foreground leading-tight whitespace-nowrap truncate max-w-[260px]"
                title={adminName}
              >
                {adminName}
              </span>
              <span className="font-sans text-[10px] text-amber-700 font-semibold uppercase tracking-wide whitespace-nowrap">
                {adminRole}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Link
                href={preview ? "/preview/merchant" : "/merchant"}
                prefetch={false}
                target="_blank"
                className="text-xs text-muted-foreground hover:text-foreground px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors hidden xl:inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                title="Mở Merchant Portal trong tab mới"
              >
                <span>Merchant</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </Link>
              <Link
                href={preview ? "/preview/reseller" : "/reseller"}
                prefetch={false}
                target="_blank"
                className="text-xs text-muted-foreground hover:text-foreground px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors hidden xl:inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                title="Mở Reseller Portal trong tab mới"
              >
                <span>Reseller</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </Link>

              {!preview && (
                <form
                  action={async () => {
                    await logout();
                  }}
                >
                  <button
                    type="submit"
                    className="p-2 text-muted-foreground hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                    title="Đăng xuất khỏi Back-Office"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Mobile / Tablet Navigation */}
        <div className="lg:hidden flex items-center justify-between overflow-x-auto py-2.5 border-t border-border/80 gap-2 scrollbar-none">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all whitespace-nowrap border ${
                  item.active
                    ? "bg-secondary text-primary font-semibold border-primary/20 shadow-xs"
                    : "text-muted-foreground hover:text-foreground border-transparent font-medium"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${item.active ? "text-primary" : "text-muted-foreground"}`} />
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className="px-1 py-0.2 text-[10px] font-bold rounded-full bg-rose-500 text-white">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </div>
    </header>
  );
}
