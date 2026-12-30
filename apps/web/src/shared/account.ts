import { invoke, isTauri } from "@tauri-apps/api/core";

interface Account {
  id: string;
  email: string;
  used_bytes: number;
  limit_bytes: number;
  verification: { status: "none" | "pending" | "verified" | "expired" | "rejected" | "revoked" };
}

export type AccountState = Account | "loading" | "signedOut" | "unavailable";

export async function loadAccount(signal?: AbortSignal): Promise<Account | "signedOut" | "unavailable"> {
  if (isTauri()) return await invoke<Account | null>("load_account") ?? "signedOut";
  const response = await fetch("/v1/me", { signal });
  if (response.status === 401) return "signedOut";
  if (!response.ok) return "unavailable";
  return await response.json() as Account;
}
