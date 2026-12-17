"use client";

import { Box, Center, Loader, Stack, Text, Title } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";

import { POUR_MORNING_HOUR, type PourResponse, type PourStop } from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { PagePlate } from "@/components/shell/PagePlate";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { useNearViewport } from "@/lib/useNearViewport";

import {
    DeletePour,
    PourBody,
    PourButton,
    pollWhilePouring,
    pouredTime,
    usePourAnother,
} from "./PourCard";

/** The day an evening began on, in the browser's clock: a pour at 01:00 belongs to the night before. */
const eveningOf = (at: Date): Date => {
    const day = new Date(at.getTime() - POUR_MORNING_HOUR * 3_600_000);

    return new Date(day.getFullYear(), day.getMonth(), day.getDate());
};

/** "Tonight", "Last night", "Thursday 10 December". */
const eveningLabel = (stop: PourStop): string => {
    if (stop.tonight) return "Tonight";

    const evening = eveningOf(new Date(stop.pouredAt));
    const today = eveningOf(new Date());
    const daysAgo = Math.round((today.getTime() - evening.getTime()) / 86_400_000);

    return daysAgo === 1
        ? "Last night"
        : evening.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
};

/** The kept pours, in runs by the evening they were poured, newest first. */
const byEvening = (pours: PourStop[]): { label: string; stops: PourStop[] }[] => {
    const evenings: { label: string; stops: PourStop[] }[] = [];

    for (const stop of pours) {
        const label = eveningLabel(stop);
        const last = evenings[evenings.length - 1];

        if (last?.label === label) {
            last.stops.push(stop);
        } else {
            evenings.push({ label, stops: [stop] });
        }
    }

    return evenings;
};

/**
 * One kept pour, read once it comes within a screen of the viewport: thirty cards of thirty
 * tiles is too much to ask for before anybody scrolls. This evening's latest is already in hand.
 */
const KeptPour: React.FC<{ stop: PourStop; room: PourResponse }> = ({ stop, room }) => {
    const { ref, near } = useNearViewport<HTMLDivElement>();
    const inHand = room.pour?.id === stop.id ? room.pour : null;
    const { data, isError, error, refetch } = useQuery({
        queryKey: queryKeys.pour.of(stop.id),
        queryFn: () => api<PourResponse>(`/api/pour?id=${stop.id}`),
        enabled: near && inHand === null,
        staleTime: 60_000,
    });
    const pour = inHand ?? data?.pour ?? null;

    return (
        <div ref={ref}>
            {pour ? (
                <PourBody
                    pour={pour}
                    eyebrow={pouredTime(pour.pouredAt)}
                    heading="h3"
                    actions={<DeletePour id={pour.id} />}
                />
            ) : isError ? (
                <LoadFailed error={error} what="this pour" onRetry={() => void refetch()} />
            ) : (
                // Holds about a card's height, so the cards below do not all count as near at once.
                <Center h={320}>{near && <Loader color="brass" />}</Center>
            )}
        </div>
    );
};

/**
 * Every pour kept in this room (§14j), newest first, in runs by evening. The room shows only this
 * evening's latest; this is where the earlier ones are, and where another can be poured beside
 * them. At most `POUR_KEEP`, so the list is never paged.
 */
export const PoursPage: React.FC = () => {
    const pouring = usePourAnother();
    const {
        data: room,
        isLoading,
        isError,
        error,
        refetch,
    } = useQuery({
        queryKey: queryKeys.pour.of(null),
        queryFn: () => api<PourResponse>("/api/pour"),
        staleTime: 60_000,
        refetchInterval: pollWhilePouring,
    });

    return (
        <Stack gap="xl">
            <PagePlate
                eyebrow="This room"
                title="Pours"
                actions={
                    <PourButton
                        pouring={pouring}
                        first={!room?.pours.some((pour) => pour.tonight)}
                        dealing={room?.pouring ?? false}
                    />
                }
                back={{ href: "/", label: "Home", phoneOnly: true }}
            />
            {pouring.isError && (
                <Text size="sm" c="red" role="alert">
                    {pouring.error.message}
                </Text>
            )}

            {isLoading ? (
                <Center h={320}>
                    <Loader color="brass" />
                </Center>
            ) : isError || !room ? (
                <LoadFailed error={error} what="the pours" onRetry={() => void refetch()} />
            ) : room.pours.length === 0 ? (
                <Text c="dimmed">
                    Nothing poured yet. A pour is an evening&rsquo;s worth of videos, each section a
                    different way into the library.
                </Text>
            ) : (
                byEvening(room.pours).map((evening) => (
                    <Box key={evening.label} component="section">
                        <Title order={2} mb="md">
                            {evening.label}
                        </Title>
                        <Stack gap="xl">
                            {evening.stops.map((stop) => (
                                <KeptPour key={stop.id} stop={stop} room={room} />
                            ))}
                        </Stack>
                    </Box>
                ))
            )}
        </Stack>
    );
};
