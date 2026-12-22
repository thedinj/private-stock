import { Anchor, SegmentedControl, Stack, Text } from "@mantine/core";

import { fullSpeedNow, runningAnyway } from "@private-stock/core";

import {
    useProcessingPause,
    useSetProcessingPause,
    type ProcessingMode,
} from "@/lib/api/processing";

const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : "That did not work.";

const formatSince = (since: string | null): string | null => {
    if (!since) return null;

    const at = new Date(since);

    return Number.isNaN(at.getTime())
        ? null
        : at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

/** A clock time, as the browser's own clock shows it. */
const timeOfDay = (iso: string): string =>
    new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** What keeps running while paused. "Paused" that silently still runs things is worse than none. */
const STILL_RUNS =
    "The OCR test bench, tuning, anything run on a single item, and deletions keep working.";

/** Least work to most. Short labels so four fit on a phone; the note says until when. */
const MODES: { value: ProcessingMode; label: string }[] = [
    { value: "paused", label: "Paused" },
    { value: "normal", label: "Normal" },
    { value: "runAnyway", label: "Run" },
    { value: "fullSpeed", label: "Full speed" },
];

/**
 * How background processing behaves (§7c), in the Processing page's header: one control with
 * four positions.
 *
 * - **Paused** -- the kill switch (§7c "Pausing"). Everything automatic stops at once.
 * - **Normal** -- background work stands aside while anyone is using the site and drains once
 *   they have gone, within the quiet hours.
 * - **Run for an hour** -- background work goes on although somebody is here, for an hour, and
 *   then the control is Normal again by itself (§7c "Run while I'm here"). Quiet hours still
 *   apply, so in the daytime that is the light work and the models wait for the night.
 * - **Full speed** -- the same hour with quiet hours lifted too (§7c "Full speed"): faces,
 *   embeddings and the full CPU budget, now. Normal again by itself when the hour ends.
 *
 * Two pieces from one pair of hooks, because the plate places them apart: the control among its
 * actions, the sentence under its rule. Normal says nothing; it is the state that needs no note.
 */
export const useProcessingPauseControl = (): { button: React.ReactNode; note: React.ReactNode } => {
    const pause = useProcessingPause();
    const setPause = useSetProcessingPause();
    const paused = pause.data?.paused ?? false;
    const since = formatSince(pause.data?.since ?? null);
    const runUntil = pause.data?.runAnywayUntil ?? null;
    const now = Date.now();
    const running = !paused && runningAnyway(runUntil, now);
    const racing = running && fullSpeedNow(runUntil, pause.data?.fullSpeed ?? false, now);
    const mode: ProcessingMode = paused
        ? "paused"
        : racing
          ? "fullSpeed"
          : running
            ? "runAnyway"
            : "normal";

    const button = (
        <SegmentedControl
            aria-label="Background processing"
            data={MODES}
            value={mode}
            color={mode === "paused" ? "oxblood" : "brass"}
            disabled={pause.isPending || setPause.isPending}
            onChange={(value) => setPause.mutate(value as ProcessingMode)}
        />
    );

    const note =
        mode !== "normal" || setPause.isError ? (
            <Stack gap={4}>
                {mode === "paused" && (
                    <Text size="sm">
                        Paused{since ? ` since ${since}` : ""}. Running jobs went back in the queue,
                        and it carries on where it stopped when you resume. {STILL_RUNS}
                    </Text>
                )}
                {mode === "runAnyway" && runUntil && (
                    <Text size="sm">
                        Background work runs while you&apos;re here until {timeOfDay(runUntil)},
                        then waits for everyone to leave again. Quiet hours still apply, so the
                        heaviest work keeps to its window.{" "}
                        <Anchor
                            component="button"
                            size="sm"
                            disabled={setPause.isPending}
                            onClick={() => setPause.mutate("runAnyway")}
                        >
                            An hour from now
                        </Anchor>
                    </Text>
                )}
                {mode === "fullSpeed" && runUntil && (
                    <Text size="sm">
                        Everything runs at full speed until {timeOfDay(runUntil)}, quiet hours
                        included: faces, embeddings and every core but the one the site needs. Pages
                        will be slower while it does. Then it goes back to Normal.{" "}
                        <Anchor
                            component="button"
                            size="sm"
                            disabled={setPause.isPending}
                            onClick={() => setPause.mutate("fullSpeed")}
                        >
                            An hour from now
                        </Anchor>
                    </Text>
                )}
                {setPause.isError && (
                    <Text size="sm" c="oxblood.4">
                        {errorText(setPause.error)}
                    </Text>
                )}
            </Stack>
        ) : null;

    return { button, note };
};
