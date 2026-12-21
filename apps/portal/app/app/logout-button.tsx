"use client";

import { signOut } from "next-auth/react";

export default function LogoutButton({ returnTo = "/login", label = "Log Out" }: { returnTo?: string; label?: string }) {
  return (
    <button
      type="button"
      className="btn-logout"
      onClick={() => {
        void signOut({ callbackUrl: returnTo });
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m5-13 5 5-5 5m5-5H9" />
      </svg>
      {label}
    </button>
  );
}
