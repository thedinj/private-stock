"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, Group } from "@mantine/core";

import { roomRuns } from "@/lib/activeDomain";
import { useRememberedHref } from "@/lib/rememberedPages";

/**
 * The review queues, one row above whichever is open (§12c).
 *
 * Seven queues behind one sidebar entry: each is a list of decisions, and none of them is visited
 * every day. **No counts beside them** (§20 "Counts nobody acts on"): the
 * duplicates' and OCR's were grouped counts on every Review page and after every decision, for
 * numbers each queue states on its own page anyway.
 */
const QueueLink: React.FC<{ path: string; label: string }> = ({ path, label }) => {
    const pathname = usePathname();
    const href = useRememberedHref(path);
    const active = pathname === path;

    return (
        <Button
            component={Link}
            prefetch={false}
            href={href}
            size="compact-sm"
            variant={active ? "light" : "subtle"}
            color={active ? "brass" : "gray"}
            aria-current={active ? "page" : undefined}
        >
            {label}
        </Button>
    );
};

export const ReviewQueues: React.FC = () => (
    <Group gap={4} wrap="wrap" component="nav" aria-label="Review queues">
        <QueueLink path="/review/duplicates" label="Duplicates" />
        {/* Every room has names in its files; faces only where its stages fill the queue (§21). */}
        <QueueLink path="/review/names" label="Names" />
        {roomRuns("faces") && <QueueLink path="/review/faces" label="Faces" />}
        {/* Found from faces, so only where faces are read (§5f "One person, two tags"). */}
        {roomRuns("faces") && <QueueLink path="/review/same-person" label="Same person?" />}
        {/* Your verdicts, sent to the bin a pile at a time (§10j). */}
        <QueueLink path="/review/clearing-out" label="Clearing out" />
        <QueueLink path="/review/unreadable" label="Unreadable" />
        <QueueLink path="/review/trash" label="Trash" />
    </Group>
);
