"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Box, CloseButton, Divider, NavLink, Popover, Text, VisuallyHidden } from "@mantine/core";

import { CaretUpGlyph, HomeGlyph } from "@/components/media/Glyph";
import { useAppSections, type AppSection } from "@/components/shell/appSections";
import { useRememberPages } from "@/lib/rememberedPages";
import { MENU_POPOVER } from "@/theme";

import classes from "./AppMenu.module.scss";

/**
 * The menu (§14 "The menu"): a strip of named icons down the side of a wide screen, a bar along
 * the bottom of a phone's.
 *
 * On the strip one press goes to the section. Its pages are a list beside it, which opens when the
 * pointer rests there, or on a second press once you are in the section -- a finger has no hover,
 * and a press that went nowhere would be wasted.
 *
 * On the bar a caret means a press opens the list, always, and no caret means it goes, whatever
 * page you are on. There is a caret wherever there is more than one place to choose from.
 *
 * `prefetch={false}` on every link: the whole menu is always in the viewport, and the App
 * Router's viewport prefetch would render every page of it on the NAS before anyone pressed
 * anything (§20). Hover prefetch stays.
 */

/** Long enough that crossing the strip opens nothing. */
const OPEN_MS = 160;
/** Long enough to cross the gap to the list. */
const CLOSE_MS = 200;

/** Stopped as well as prevented: `PageTurn` has prevented it already, and goes unless it stops. */
const stay = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
};

interface Opened {
    key: string;
    /** Opened from the keyboard, so the focus goes in and comes back. */
    keyed: boolean;
}

interface SectionProps {
    section: AppSection;
    opened: Opened | null;
    onOpen: React.Dispatch<React.SetStateAction<Opened | null>>;
    place: "strip" | "bar";
}

const SectionButton: React.FC<SectionProps> = ({ section, opened, onOpen, place }) => {
    const timer = useRef<number>(undefined);
    const pointer = useRef<string>("");
    const linkRef = useRef<HTMLAnchorElement>(null);
    // One row would only repeat the button.
    const listed = section.pages.length > 1;
    const isOpen = opened?.key === section.key;
    // Only its own list: by the time a leave's delay is up, the pointer may have opened another's.
    const close = () => onOpen((now) => (now?.key === section.key ? null : now));

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const later = (run: () => void, ms: number) => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(run, ms);
    };
    // A mouse only: a finger's press also "enters".
    const hover = {
        onPointerEnter: (event: React.PointerEvent) => {
            if (event.pointerType !== "mouse" || !listed) return;
            later(
                () => !isOpen && onOpen({ key: section.key, keyed: false }),
                opened ? 0 : OPEN_MS
            );
        },
        onPointerLeave: (event: React.PointerEvent) => {
            if (event.pointerType !== "mouse" || !listed) return;
            later(close, CLOSE_MS);
        },
    };

    const link = (
        <Link
            ref={linkRef}
            href={section.href}
            prefetch={false}
            className={classes.item}
            data-active={section.active || undefined}
            data-open={isOpen || undefined}
            aria-current={section.active ? "page" : undefined}
            {...hover}
            onPointerDown={(event) => {
                pointer.current = event.pointerType;
            }}
            onClick={(event) => {
                window.clearTimeout(timer.current);
                const pressed = pointer.current;
                pointer.current = "";

                if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
                if (!listed || (place === "strip" && !section.here)) return onOpen(null);

                stay(event);
                // The pointer has usually opened it already, and a press should not close it.
                if (pressed === "mouse") onOpen({ key: section.key, keyed: false });
                else onOpen(isOpen ? null : { key: section.key, keyed: pressed === "" });
            }}
            onKeyDown={(event) => {
                if (!listed || event.key !== (place === "strip" ? "ArrowRight" : "ArrowUp")) return;

                event.preventDefault();
                onOpen({ key: section.key, keyed: true });
            }}
        >
            <span className={classes.glyph}>
                <section.Glyph size={22} />
                {place === "bar" && listed && (
                    <span className={classes.caret}>
                        <CaretUpGlyph size={12} />
                    </span>
                )}
                {section.waiting && (
                    <span className={classes.waiting} title={section.waiting.label}>
                        {section.waiting.count > 99 ? "99+" : section.waiting.count}
                    </span>
                )}
            </span>
            <span className={classes.label}>{section.label}</span>
            {section.waiting && <VisuallyHidden>{section.waiting.label}</VisuallyHidden>}
        </Link>
    );

    if (!listed) return link;

    return (
        <Popover
            {...MENU_POPOVER}
            opened={isOpen}
            onChange={(next) => {
                if (next || !isOpen) return;
                close();
                if (opened.keyed) linkRef.current?.focus();
            }}
            position={place === "strip" ? "right-start" : "top"}
            offset={8}
            // Not the class's to say: Mantine writes the width inline.
            width="min(280px, calc(100vw - 16px))"
            trapFocus={isOpen && opened.keyed}
        >
            <Popover.Target>{link}</Popover.Target>
            <Popover.Dropdown p={0} aria-label={section.label} {...hover}>
                {/* Scrolled in here: the dropdown itself would clip its own pointer. */}
                <div className={classes.pages}>
                    {section.pages.map((page, index) => (
                        <Fragment key={page.key}>
                            {index > 0 && page.group !== section.pages[index - 1]?.group && (
                                <Divider className={classes.divider} />
                            )}
                            <Box pos="relative">
                                <NavLink
                                    component={Link}
                                    prefetch={false}
                                    href={page.href}
                                    label={page.label}
                                    description={page.detail}
                                    title={page.detail}
                                    active={page.active}
                                    color="brass"
                                    mih={44}
                                    leftSection={
                                        <Text
                                            span
                                            c={page.active ? "inherit" : "dimmed"}
                                            display="inline-flex"
                                        >
                                            <page.Glyph size={18} />
                                        </Text>
                                    }
                                    rightSection={
                                        page.note && (
                                            <Text size="xs" c="dimmed">
                                                {page.note}
                                            </Text>
                                        )
                                    }
                                    classNames={{
                                        label: classes.oneLine,
                                        description: classes.oneLine,
                                    }}
                                    pr={page.onForget ? 44 : undefined}
                                    onClick={close}
                                />
                                {/* Over the row's end rather than in it: a button inside a link is
                            invalid, and some browsers follow the link anyway. */}
                                {page.onForget && (
                                    <CloseButton
                                        className={classes.forget}
                                        size={44}
                                        iconSize={14}
                                        aria-label="Forget the last search"
                                        title="Forget the last search"
                                        onClick={page.onForget}
                                    />
                                )}
                            </Box>
                        </Fragment>
                    ))}
                </div>
            </Popover.Dropdown>
        </Popover>
    );
};

const useOpened = () => {
    const pathname = usePathname();
    const [opened, setOpened] = useState<Opened | null>(null);

    useEffect(() => setOpened(null), [pathname]);

    return [opened, setOpened] as const;
};

export const AppStrip: React.FC = () => {
    const sections = useAppSections();
    const [opened, setOpened] = useOpened();
    const pathname = usePathname();
    const atHome = pathname === "/" && !sections.some((section) => section.active);

    // Every list page the menu returns you to is recorded here, as its address changes. The
    // strip is mounted on a phone too, out of sight, so once is enough.
    useRememberPages();

    return (
        <div className={classes.strip}>
            <Link
                href="/"
                prefetch={false}
                className={classes.item}
                data-active={atHome || undefined}
                aria-current={atHome ? "page" : undefined}
            >
                <span className={classes.glyph}>
                    <HomeGlyph size={22} />
                </span>
                <span className={classes.label}>Home</span>
            </Link>
            {sections.map((section) => (
                <SectionButton
                    key={section.key}
                    section={section}
                    opened={opened}
                    onOpen={setOpened}
                    place="strip"
                />
            ))}
        </div>
    );
};

/** Home is the seal above it, and Review is behind your initial: five is what fits a thumb. */
export const AppBar: React.FC = () => {
    const sections = useAppSections().filter((section) => section.key !== "review");
    const [opened, setOpened] = useOpened();

    return (
        <div className={classes.bar}>
            {sections.map((section) => (
                <SectionButton
                    key={section.key}
                    section={section}
                    opened={opened}
                    onOpen={setOpened}
                    place="bar"
                />
            ))}
        </div>
    );
};
