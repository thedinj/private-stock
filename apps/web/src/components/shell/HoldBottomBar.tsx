"use client";

import { useHoldBottomBar } from "@/lib/bottomBar";

/** Inside a bar that stands at the foot of the screen: a phone's menu gives way to it (§14). */
export const HoldBottomBar: React.FC = () => {
    useHoldBottomBar();

    return null;
};
