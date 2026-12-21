"use client";
import { createContext, useContext } from "react";

export type AppSoundUrls = { online: string | null; offline: string | null; newOrder: string | null };
const Ctx = createContext<AppSoundUrls>({ online: null, offline: null, newOrder: null });

/** The admin's sound files (Admin → App sounds) for this app; null = built-in sound. */
export function AppSoundsProvider({ urls, children }: { urls: AppSoundUrls; children: React.ReactNode }) {
  return <Ctx.Provider value={urls}>{children}</Ctx.Provider>;
}
export const useAppSounds = () => useContext(Ctx);
