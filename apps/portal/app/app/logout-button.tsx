"use client";

import { signOut } from "next-auth/react";

export default function LogoutButton({ returnTo = "/login", label = "Log Out" }: { returnTo?: string; label?: string }) {
  return (
    <button
      type="button"
      className="btn secondary btn-logout"
      onClick={() => {
        void signOut({ callbackUrl: returnTo });
      }}
    >
      {label}
    </button>
  );
}
