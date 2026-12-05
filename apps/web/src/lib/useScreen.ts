"use client";

import { useSyncExternalStore } from "react";

import { currentScreen, subscribeScreen, type ScreenFit } from "./screenFit";

/**
 * The screen as last settled, re-rendering when a turn settles (§14h). Apart from `screenFit`
 * because that is imported by `libraryQuery`, which server routes import too.
 */
export const useScreen = (): ScreenFit =>
    useSyncExternalStore(subscribeScreen, currentScreen, () => "landscape");
