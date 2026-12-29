"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Layers, Shirt, Settings, Sparkles } from "lucide-react";
import { APP_NAME } from "@/shared/config/constants";

const navItems = [
  { label: "Wardrobe", href: "/wardrobe", icon: Shirt },
  { label: "Outfits", href: "/outfits", icon: Layers },
  { label: "Plan", href: "/plan", icon: CalendarDays },
  { label: "Preview", href: "/preview", icon: Sparkles },
];

export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="flex w-full flex-wrap gap-x-1 gap-y-2 rounded-[var(--radius-card)] border border-border bg-surface/90 px-3 py-3 lg:w-60 lg:shrink-0 lg:flex-col lg:flex-nowrap lg:gap-8 lg:px-5 lg:py-6 shadow-[var(--shadow-soft)]">
      <div className="flex w-full flex-col gap-2">
        <span className="hidden text-xs font-semibold uppercase tracking-[0.22em] text-muted lg:block">
          Wardrobe Suite
        </span>
        <div className="px-2 text-lg font-semibold text-ink lg:px-0 lg:text-2xl">{APP_NAME}</div>
        <p className="hidden text-sm text-muted lg:block">
          Organize, combine, and plan what you wear.
        </p>
      </div>

      <nav className="contents lg:flex lg:flex-col lg:gap-2">
        {navItems.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-xl px-2 py-2 text-sm lg:px-3 font-medium transition ${
                isActive
                  ? "bg-accent-soft text-accent"
                  : "text-ink hover:bg-white/70"
              }`}
            >
              <Icon className="hidden lg:block" size={18} strokeWidth={1.8} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="contents lg:mt-auto lg:flex lg:flex-col lg:gap-2">
        <Link
          href="/setup"
          className={`flex items-center gap-3 rounded-xl px-2 py-2 text-sm lg:px-3 font-medium transition ${
            pathname === "/setup"
              ? "bg-accent-soft text-accent"
              : "text-muted hover:bg-white/70 hover:text-ink"
          }`}
        >
          <Settings className="hidden lg:block" size={18} strokeWidth={1.8} />
          Setup
        </Link>
        <div className="hidden rounded-xl border border-border/60 bg-white/80 p-3 text-xs text-muted lg:block">
          <div className="font-semibold text-ink">MVP Mode</div>
          <div className="mt-1">Single-user, clean, and fast.</div>
        </div>
      </div>
    </aside>
  );
}
