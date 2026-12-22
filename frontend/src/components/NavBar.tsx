"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Routines", icon: "🐰", matches: ["/", "/morning", "/evening"] },
  { href: "/achievements", label: "Achievements", icon: "🏅", matches: ["/achievements"] },
  { href: "/metrics", label: "Metrics", icon: "📊", matches: ["/metrics"] },
  { href: "/weekly", label: "Weekly", icon: "📅", matches: ["/weekly"] },
  { href: "/tasks", label: "Settings", icon: "⚙️", matches: ["/tasks"] },
];

/** Primary app navigation; labels collapse to icons below the sm breakpoint but stay as accessible names. */
export function NavBar() {
  const pathname = usePathname();

  return (
    <nav aria-label="Main">
      <ul className="flex flex-wrap justify-center gap-1.5">
        {LINKS.map((link) => {
          const isCurrent = link.matches.includes(pathname);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={isCurrent ? "page" : undefined}
                title={link.label}
                className={`flex items-center gap-1.5 min-h-11 rounded-xl px-3 py-2 text-sm font-semibold border shadow-sm transition-colors ${
                  isCurrent
                    ? "bg-orange-500 text-white border-orange-500"
                    : "bg-white text-gray-600 border-orange-100 hover:border-orange-300 hover:text-orange-600"
                }`}
              >
                <span aria-hidden="true">{link.icon}</span>
                <span className="sr-only sm:not-sr-only">{link.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
