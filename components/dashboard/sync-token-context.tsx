"use client";

import { createContext, useContext } from "react";

export const SyncTokenContext = createContext<string>("");

export function useSyncToken(): string {
  return useContext(SyncTokenContext);
}
