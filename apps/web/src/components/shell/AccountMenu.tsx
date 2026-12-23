"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ActionIcon, Indicator, Menu, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";

import {
    InfoGlyph,
    KeyGlyph,
    PerformerGlyph,
    ReviewGlyph,
    SignOutGlyph,
    WrenchGlyph,
    type GlyphProps,
} from "@/components/media/Glyph";
import { AboutModal } from "@/components/shell/AboutModal";
import { UPKEEP_PAGES } from "@/components/shell/appSections";
import { useScreenLock } from "@/components/shell/ScreenLock";
import { roomRuns } from "@/lib/activeDomain";
import { useAuth } from "@/lib/api/AuthProvider";
import { useProcessingPause } from "@/lib/api/processing";
import { useSamePersonWaiting } from "@/lib/api/samePerson";
import { useRememberedSectionHref } from "@/lib/rememberedPages";

import classes from "./AccountMenu.module.scss";

/**
 * Behind your initial, at the header's end (§14 "The menu"): the upkeep, then your account.
 *
 * The dot is for one thing, processing left paused: nothing new is being made and nothing else
 * on the page says so. What waits in Review is nearly always something, and a dot that is always
 * lit is not read.
 */
export const AccountMenu: React.FC<{
    /** Whether Review is here: a phone's bar has no room for it. */
    withReview: boolean;
}> = ({ withReview }) => {
    const { user, signOut, hasScope } = useAuth();
    const { lockable, lockNow } = useScreenLock();
    const [aboutOpened, about] = useDisclosure();
    const pathname = usePathname();
    const reviewHref = useRememberedSectionHref("review");
    const isAdmin = hasScope("admin");
    const { data: pause } = useProcessingPause(isAdmin);
    const { data: samePerson } = useSamePersonWaiting(isAdmin && withReview && roomRuns("faces"));
    const paused = pause?.paused ?? false;
    const name = user?.displayName ?? "Account";

    const go = (
        label: string,
        href: string,
        Glyph: React.FC<GlyphProps>,
        note?: React.ReactNode
    ) => (
        <Menu.Item
            key={href}
            component={Link}
            href={href}
            prefetch={false}
            mih={44}
            data-here={pathname.startsWith(href.split("?")[0] ?? href) || undefined}
            leftSection={<Glyph size={18} />}
            rightSection={note}
        >
            {label}
        </Menu.Item>
    );

    return (
        <>
            <Menu position="bottom-end" width={250}>
                <Menu.Target>
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={44}
                        aria-label={paused ? `${name}: processing is paused` : name}
                    >
                        <Indicator disabled={!paused} color="oxblood" size={9} offset={3}>
                            <span className={classes.initial} aria-hidden>
                                {Array.from(name.trim())[0]?.toUpperCase()}
                            </span>
                        </Indicator>
                    </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                    {isAdmin && <Menu.Label>Upkeep</Menu.Label>}
                    {isAdmin &&
                        withReview &&
                        go(
                            "Review",
                            reviewHref,
                            ReviewGlyph,
                            samePerson?.waiting ? (
                                <Text size="xs" c="brass.4">
                                    {samePerson.waiting} same?
                                </Text>
                            ) : null
                        )}
                    {isAdmin &&
                        UPKEEP_PAGES.map(({ label, href, Glyph }) =>
                            go(
                                label,
                                href,
                                Glyph,
                                paused && href === "/admin/processing" ? (
                                    <Text size="xs" c="oxblood.4">
                                        paused
                                    </Text>
                                ) : null
                            )
                        )}
                    {go("Utilities", "/utilities", WrenchGlyph)}
                    <Menu.Divider />
                    {/* Which account this is: the initial alone does not say. */}
                    <Menu.Label>
                        <Text size="sm" c="var(--mantine-color-text)" truncate>
                            {name}
                        </Text>
                        <Text size="xs" truncate>
                            {user?.email}
                        </Text>
                    </Menu.Label>
                    {go("Account settings", "/account", PerformerGlyph)}
                    <Menu.Item leftSection={<InfoGlyph size={18} />} onClick={about.open} mih={44}>
                        About
                    </Menu.Item>
                    {/* Only in the cellar, for an account with a PIN (§12c). */}
                    {lockable && (
                        <Menu.Item leftSection={<KeyGlyph size={18} />} onClick={lockNow} mih={44}>
                            Lock now
                        </Menu.Item>
                    )}
                    <Menu.Item
                        leftSection={<SignOutGlyph size={18} />}
                        onClick={() => void signOut()}
                        mih={44}
                    >
                        Sign out
                    </Menu.Item>
                </Menu.Dropdown>
            </Menu>
            <AboutModal opened={aboutOpened} onClose={about.close} />
        </>
    );
};
