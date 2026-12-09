"use client";

import { usePathname } from "next/navigation";

export default function Footer() {
  const pathname = usePathname();
  if (pathname === "/mobiles") return null;
  return (
    <footer className="footer">
      <div className="container footergrid">
        <div>
          <small>© {new Date().getFullYear()} YAGA GROUP. All rights reserved.</small>
        </div>
      </div>
    </footer>
  );
}