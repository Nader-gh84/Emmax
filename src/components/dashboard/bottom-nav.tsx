"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { dashboardNavItems } from "@/components/dashboard/nav-items";
import { UnreadCountBadge } from "@/components/dashboard/unread-count-badge";
import { useWaitingQuoteCount } from "@/hooks/use-waiting-quote-count";

export function DashboardBottomNav() {
  const pathname = usePathname();
  const waitingQuoteCount = useWaitingQuoteCount();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-white/10 bg-navy/95 backdrop-blur-md lg:hidden">
      <div className="flex items-stretch justify-around px-1 pb-[env(safe-area-inset-bottom)]">
        {dashboardNavItems.map((item) => {
          const isCreateQuote =
            item.href === "/dashboard/projects" &&
            (pathname.startsWith("/dashboard/projects") ||
              pathname.startsWith("/dashboard/voice-quote-builder"));
          const isActive =
            item.href === "/dashboard/projects"
              ? isCreateQuote
              : pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(item.href));
          const Icon = item.icon;
          const showQuotesBadge =
            item.href === "/dashboard/quotes" && waitingQuoteCount > 0;

          if (item.highlight) {
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent shadow-lg shadow-accent/30">
                  <Icon className="h-5 w-5 text-white" />
                </span>
                <span className="text-[10px] font-semibold text-accent">
                  {item.shortLabel}
                </span>
              </Link>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 ${
                isActive ? "text-white" : "text-slate-500"
              }`}
            >
              <span className="relative">
                <Icon className="h-5 w-5 shrink-0" />
                {showQuotesBadge ? (
                  <span className="absolute -right-2.5 -top-1.5">
                    <UnreadCountBadge count={waitingQuoteCount} />
                  </span>
                ) : null}
              </span>
              <span className="text-[10px] font-medium">{item.shortLabel}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
