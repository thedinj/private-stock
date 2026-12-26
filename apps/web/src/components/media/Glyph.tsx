/**
 * The transport, drawn rather than typed.
 *
 * These were glyphs — a play triangle and two pause bars — and, for mute and fullscreen, literal
 * colour emoji. An emoji renders in the system's emoji font, at whatever weight and baseline that
 * font chooses and in its own fixed colours: in a warm dark player it is the one object on screen
 * that belongs to a different application, and it looks different on every platform. Inline SVG
 * scales, takes `currentColor` from the control around it, and renders identically everywhere.
 *
 * Here rather than inside `VideoPlayer` because the still stage needs the same three — a picture
 * in a show has a play, a pause and a full screen exactly as a film does, and two sets drifting
 * apart is how one of them ends up an emoji again. The player keeps the four only it has: replay,
 * sound, muted and capture.
 *
 * Sound and muted moved here, with close, previous, next, open and timer, when the tasting
 * (§14g) needed its own transport -- and the showcase's two private icons went with them.
 */
export interface GlyphProps {
    /** Edge length in pixels. 20 in a 36px control; 14-16 in the small action icons. */
    size?: number;
}

export const Glyph: React.FC<GlyphProps & { children: React.ReactNode }> = ({
    children,
    size = 20,
}) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        focusable="false"
    >
        {children}
    </svg>
);

/** There is a list here, and it opens upward. */
export const CaretUpGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M5 15.5l7-7 7 7" strokeWidth="3" />
    </Glyph>
);

export const PlayGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none" />
    </Glyph>
);

export const PauseGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M9.5 5v14M14.5 5v14" />
    </Glyph>
);

export const FullscreenGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5" />
    </Glyph>
);

export const SoundGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" />
        <path d="M16.2 9.2a4 4 0 0 1 0 5.6" />
        <path d="M18.8 6.8a7.6 7.6 0 0 1 0 10.4" />
    </Glyph>
);

export const MutedGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" />
        <path d="M16.5 9.8l4.5 4.4M21 9.8l-4.5 4.4" />
    </Glyph>
);

export const CloseGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M6 6l12 12M18 6L6 18" />
    </Glyph>
);

export const PreviousGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M6 5v14" />
        <path d="M18 5.2v13.6L8.5 12z" fill="currentColor" stroke="none" />
    </Glyph>
);

export const NextGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M18 5v14" />
        <path d="M6 5.2v13.6L15.5 12z" fill="currentColor" stroke="none" />
    </Glyph>
);

/**
 * Cast: a screen with the waves of a signal reaching its corner -- the mark every Cast sender
 * uses, so it is recognised without a label.
 */
export const CastGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M3 8V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
        <path d="M3 12a8 8 0 0 1 8 8" />
        <path d="M3 16a4 4 0 0 1 4 4" />
        <path d="M3 20h.01" />
    </Glyph>
);

/** Out of the show and into the item: a box with an arrow leaving it. */
export const OpenGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M13 4h7v7M20 4l-9 9" />
        <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </Glyph>
);

/** How long each thing is shown. */
export const TimerGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="13" r="7.5" />
        <path d="M12 9v4l2.5 2.5M9.5 2.5h5" />
    </Glyph>
);

/** Cutting a span out of a film: marking a clip (§14d). */
export const ScissorsGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="6" cy="7" r="2.6" />
        <circle cx="6" cy="17" r="2.6" />
        <path d="M8.2 8.4 20 17M8.2 15.6 20 7" />
    </Glyph>
);

/** Settings for how the page plays: two sliders. */
export const SlidersGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="10" cy="17" r="2" />
    </Glyph>
);

/** The showcase (§14f): a wall of pictures in rows of differing widths. */
export const ShowcaseGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3" y="4" width="8" height="7" rx="1" />
        <rect x="13" y="4" width="8" height="7" rx="1" />
        <rect x="3" y="13" width="5" height="7" rx="1" />
        <rect x="10" y="13" width="11" height="7" rx="1" />
    </Glyph>
);

/** The tasting (§14g): a glass, for a few sips of each. */
export const TastingGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M7 3h10l-.6 5.2a4.4 4.4 0 0 1-8.8 0z" />
        <path d="M12 12.6V20M8.5 20h7" />
    </Glyph>
);

/** The grid layout: small tiles, many to a row. */
export const GridGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3.5" y="3.5" width="4.5" height="4.5" rx="0.8" />
        <rect x="9.75" y="3.5" width="4.5" height="4.5" rx="0.8" />
        <rect x="16" y="3.5" width="4.5" height="4.5" rx="0.8" />
        <rect x="3.5" y="9.75" width="4.5" height="4.5" rx="0.8" />
        <rect x="9.75" y="9.75" width="4.5" height="4.5" rx="0.8" />
        <rect x="16" y="9.75" width="4.5" height="4.5" rx="0.8" />
        <rect x="3.5" y="16" width="4.5" height="4.5" rx="0.8" />
        <rect x="9.75" y="16" width="4.5" height="4.5" rx="0.8" />
        <rect x="16" y="16" width="4.5" height="4.5" rx="0.8" />
    </Glyph>
);

/**
 * The gallery layout, called Previews: Grid's own nine tiles with a play mark in the middle one.
 *
 * Gallery tiles are Grid's size, so a drawing of bigger pictures (which this was) said the one
 * thing that is no longer true; what differs is that the previews play. The eight tiles are in
 * order round the edge, in a `data-turns` group, so a caller can light them in turn on hover
 * (`LayoutSwitch`) -- still, it is the same picture.
 */
export const GalleryGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <g data-turns="">
            <rect x="3.5" y="3.5" width="4.5" height="4.5" rx="0.8" />
            <rect x="9.75" y="3.5" width="4.5" height="4.5" rx="0.8" />
            <rect x="16" y="3.5" width="4.5" height="4.5" rx="0.8" />
            <rect x="16" y="9.75" width="4.5" height="4.5" rx="0.8" />
            <rect x="16" y="16" width="4.5" height="4.5" rx="0.8" />
            <rect x="9.75" y="16" width="4.5" height="4.5" rx="0.8" />
            <rect x="3.5" y="16" width="4.5" height="4.5" rx="0.8" />
            <rect x="3.5" y="9.75" width="4.5" height="4.5" rx="0.8" />
        </g>
        <path d="M10.3 9.4v5.2l4.4-2.6z" fill="currentColor" stroke="none" />
    </Glyph>
);

/**
 * The contact sheet: four frames in a square -- every frame of the film at once. The viewer's
 * button for it and the library tile's (§14b "A tile's contact sheet").
 */
export const ContactSheetGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3.5" y="5" width="7.5" height="6" rx="1" />
        <rect x="13" y="5" width="7.5" height="6" rx="1" />
        <rect x="3.5" y="13" width="7.5" height="6" rx="1" />
        <rect x="13" y="13" width="7.5" height="6" rx="1" />
    </Glyph>
);

/** Tile size: a small tile and a large one, corner to corner. */
export const TileSizeGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3" y="13" width="7" height="7" rx="1" />
        <rect x="12" y="3" width="9" height="9" rx="1.2" />
    </Glyph>
);

/** Even: tiles all one shape. */
export const EvenGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3" y="5" width="8" height="5.5" rx="1" />
        <rect x="13" y="5" width="8" height="5.5" rx="1" />
        <rect x="3" y="13.5" width="8" height="5.5" rx="1" />
        <rect x="13" y="13.5" width="8" height="5.5" rx="1" />
    </Glyph>
);

/** Double-width: an upright tile beside a wide one, then the other way about. */
export const DoubleWidthGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3" y="4" width="5.5" height="7" rx="1" />
        <rect x="10.5" y="4" width="10.5" height="7" rx="1" />
        <rect x="3" y="13" width="10.5" height="7" rx="1" />
        <rect x="15.5" y="13" width="5.5" height="7" rx="1" />
    </Glyph>
);

/** Wall: pictures of every shape, edge to edge. */
export const WallGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3" y="4" width="18" height="16" rx="1" />
        <path d="M3 13h18M9 4v9M14 13v7" />
    </Glyph>
);

/** More actions, behind a menu: three dots, drawn rather than typed. */
/** Play it again: the transport once a reel or a clip has ended. */
export const ReplayGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path
            d="M12 5V2L8 6l4 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7Z"
            fill="currentColor"
            stroke="none"
        />
    </Glyph>
);

export const MoreGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </Glyph>
);

export const ArrowUpGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M12 19V5M6 11l6-6 6 6" />
    </Glyph>
);

export const ArrowDownGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M12 5v14M6 13l6 6 6-6" />
    </Glyph>
);

export const CheckGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Glyph>
);

/** Add to a set: the export cart's toggle before the reel is in it. */
export const PlusGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M12 5v14M5 12h14" />
    </Glyph>
);

/** More about this: a lowercase i in a ring, for a setting's explanation kept behind a hover. */
export const InfoGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 11v5.5" />
        <circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none" />
    </Glyph>
);

export const CopyGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="1.5" />
        <path d="M15.5 8.5V5.5A1.5 1.5 0 0 0 14 4H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3" />
    </Glyph>
);

/** A saved view: a question asked of the library -- a funnel. */
export const ViewGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" />
    </Glyph>
);

/** "More like this" (§5e): a frame, and another behind it that resembles it. */
export const LookAlikeGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3.5" y="8" width="12" height="9.5" rx="1.5" />
        <path d="M8.5 5h10.5A1.5 1.5 0 0 1 20.5 6.5v8.5" />
        <path d="M6.5 15l2.8-3 2.2 2.2 1.5-1.4 2.5 2.2" />
    </Glyph>
);

/** "Closest frame" (§5e): a frame, and a leap to the one most like it. */
export const ClosestFrameGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3" y="11" width="9" height="7.5" rx="1.5" />
        <rect x="14.5" y="5.5" width="6.5" height="5.5" rx="1.2" />
        <path d="M6.5 8.5c1.5-3 4.5-4.5 7-3.8" />
        <path d="M11.8 3.6l1.9 1.1-1.1 1.9" />
    </Glyph>
);

/** The neighbourhood (§5e): a frame in the middle, and others in a ring around it. */
export const NeighbourhoodGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="9" y="9.5" width="6" height="5" rx="1" />
        <circle cx="12" cy="12" r="8.5" strokeDasharray="2.2 2.6" />
        <circle cx="12" cy="3.5" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="19.4" cy="16.2" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="4.6" cy="16.2" r="1.3" fill="currentColor" stroke="none" />
    </Glyph>
);

/** A playlist: a list of chosen things. */
export const ListGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M9 7h11M9 12h11M9 17h11" />
        <circle cx="4.8" cy="7" r="1" fill="currentColor" stroke="none" />
        <circle cx="4.8" cy="12" r="1" fill="currentColor" stroke="none" />
        <circle cx="4.8" cy="17" r="1" fill="currentColor" stroke="none" />
    </Glyph>
);

/** Moving an item to the trash: a bin with its lid. */
export const TrashGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2h9.2L17.5 7M10.3 10.5v5.5M13.7 10.5v5.5" />
    </Glyph>
);

export const PencilGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4.5 19.5l1-4L15.8 5.2a2 2 0 0 1 2.9 0l.1.1a2 2 0 0 1 0 2.9L8.5 18.5z" />
        <path d="M13.8 7.2l3 3" />
    </Glyph>
);

/** Another moment of the same film (§14g "Judging while tasting"): a roll of the die. */
export const DieGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <g fill="currentColor" stroke="none">
            <circle cx="8.4" cy="8.4" r="1.5" />
            <circle cx="15.6" cy="8.4" r="1.5" />
            <circle cx="12" cy="12" r="1.5" />
            <circle cx="8.4" cy="15.6" r="1.5" />
            <circle cx="15.6" cy="15.6" r="1.5" />
        </g>
    </Glyph>
);

export const UndoGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M9 7L4.5 11.5 9 16" />
        <path d="M4.5 11.5H15a4.5 4.5 0 0 1 0 9h-2" />
    </Glyph>
);

/**
 * Nobody (§14e): a face drawn only in dashes, for the performer facet's None chip.
 *
 * This was 🫥, the dotted-line face, which is exactly the idea -- but the emoji font decides how
 * it looks, and Windows fills it peach, so the outline that carried the meaning was gone.
 */
export const NobodyGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="12" r="8.5" strokeDasharray="2.6 2.4" />
        <circle cx="9.2" cy="10.2" r="1" fill="currentColor" stroke="none" />
        <circle cx="14.8" cy="10.2" r="1" fill="currentColor" stroke="none" />
        <path d="M9.5 15h5" />
    </Glyph>
);

/**
 * Somebody: the same face drawn whole, for the None chip's third state -- "has some performer".
 * Its own picture rather than nobody struck through, which read as a double negative.
 */
export const SomebodyGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="9.2" cy="10.2" r="1" fill="currentColor" stroke="none" />
        <circle cx="14.8" cy="10.2" r="1" fill="currentColor" stroke="none" />
        <path d="M9.3 14.4a3.6 3.6 0 0 0 5.4 0" />
    </Glyph>
);

/** The library itself, searched by its text: a magnifier, the plain search every box has. */
export const SearchGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="10.5" cy="10.5" r="6.2" />
        <path d="M15.2 15.2 20 20" />
    </Glyph>
);

/** Out on the web, rather than in the library. */
export const GlobeGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="12" r="8.2" />
        <path d="M3.8 12h16.4M12 3.8c4.6 4.8 4.6 11.6 0 16.4M12 3.8c-4.6 4.8-4.6 11.6 0 16.4" />
    </Glyph>
);

/** A performer: head and shoulders. */
export const PerformerGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="8.5" r="3.8" />
        <path d="M4.5 20.2a7.5 7.5 0 0 1 15 0" />
    </Glyph>
);

/** A source -- the studio or series a film came from: a clapperboard. */
export const SourceGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3.5" y="10" width="17" height="10" rx="1.2" />
        <path d="M3.5 10V6.2A1.2 1.2 0 0 1 4.7 5h14.6a1.2 1.2 0 0 1 1.2 1.2V10" />
        <path d="M8.6 5 6.1 10M13.6 5l-2.5 5M18.6 5l-2.5 5" />
    </Glyph>
);

/** A keyword: a luggage tag with its eyelet. */
export const KeywordGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M3.5 12V4.8a1.3 1.3 0 0 1 1.3-1.3H12l8.3 8.3a1.3 1.3 0 0 1 0 1.8l-7.2 7.2a1.3 1.3 0 0 1-1.8 0z" />
        <circle cx="8.2" cy="8.2" r="1.4" />
    </Glyph>
);

/** Private screening (§14h): a film projector, two reels on the body and the beam ahead. */
export const ProjectorGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="6.5" cy="6.8" r="2.8" />
        <circle cx="13" cy="6.8" r="2.8" />
        <rect x="3" y="11" width="13" height="8" rx="1.2" />
        <path d="M16 13.6 21 11.6v6.8l-5-2" />
    </Glyph>
);

/** Locking the cellar (§12c): an old door key, bow to the left and the bit hanging off the end. */
export const KeyGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="7" cy="12" r="3.6" />
        <path d="M10.6 12H21M17 12v3.4M20 12v2.4" />
    </Glyph>
);

/** The menu's icons (§14 "The menu"), always with their names beneath. Home: the front door. */
export const HomeGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4 11.2 12 4l8 7.2V19a1.2 1.2 0 0 1-1.2 1.2H5.2A1.2 1.2 0 0 1 4 19z" />
        <path d="M9.8 20v-5.6h4.4V20" />
    </Glyph>
);

/** The library: a rack of frames. */
export const LibraryGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3.5" y="5" width="7.5" height="6" rx="1" />
        <rect x="13" y="5" width="7.5" height="6" rx="1" />
        <rect x="3.5" y="13.5" width="7.5" height="6" rx="1" />
        <rect x="13" y="13.5" width="7.5" height="6" rx="1" />
    </Glyph>
);

/** Review: a list with its first line decided. */
export const ReviewGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M3.8 7l1.8 1.8L9 5.2M13 7h7.2M13 12.5h7.2M13 18h7.2M4.5 12.5h4M4.5 18h4" />
    </Glyph>
);

/** Insights: three bars. */
export const InsightsGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M5.5 19.5v-7M12 19.5v-15M18.5 19.5V9" />
    </Glyph>
);

/** The last search: a clock run backwards. */
export const ClockGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.6M4 4.4v4.2h4.2M12 7.8V12l3 2" />
    </Glyph>
);

/** One library: a folder on the disk. */
export const FolderGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M3.5 6.2V18a1.2 1.2 0 0 0 1.2 1.2h14.6a1.2 1.2 0 0 0 1.2-1.2V9a1.2 1.2 0 0 0-1.2-1.2H12L9.8 5H4.7a1.2 1.2 0 0 0-1.2 1.2z" />
    </Glyph>
);

/** A still: one picture. */
export const StillGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="3.5" y="5" width="17" height="14" rx="1.2" />
        <circle cx="8.6" cy="9.8" r="1.5" />
        <path d="M4 17l5-4 3.4 2.6L16 12l4.4 4" />
    </Glyph>
);

/** A clip: a stretch of film between its two ends. */
export const ClipGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M8 4H4v16h4M16 4h4v16h-4M10 9v6l5-3z" />
    </Glyph>
);

/** A reel of film. */
export const ReelGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="7.8" r="1.6" />
        <circle cx="8.2" cy="14" r="1.6" />
        <circle cx="15.8" cy="14" r="1.6" />
    </Glyph>
);

/** Processing: the machinery. */
export const GearGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1.6" />
        <path d="M12 3.5V7M12 17v3.5M3.5 12H7M17 12h3.5M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />
    </Glyph>
);

/** The household, or everyone in it. */
export const PeopleGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <circle cx="9" cy="8.5" r="3.3" />
        <path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0M15.5 5.5a3.3 3.3 0 0 1 0 6M17.5 14.2a6.2 6.2 0 0 1 3.7 5.3" />
    </Glyph>
);

/** Utilities. */
export const WrenchGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M14.5 6.5a4 4 0 0 1 5-2.5L17 6.5l.5 2.5 2.5-.5A4 4 0 0 1 14.5 12L7 19.5 4.5 17 12 9.5a4 4 0 0 1 2.5-3z" />
    </Glyph>
);

/** Private, or shut: a padlock. Locking the cellar is `KeyGlyph`. */
export const LockGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <rect x="5" y="11" width="14" height="9" rx="1.2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Glyph>
);

/** Out through the door. */
export const SignOutGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />
    </Glyph>
);

/** Pinned to the menu. */
export const PinGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M9 4h6l-1 6 3 3.5H7L10 10zM12 13.5V20" />
    </Glyph>
);

/** Two into one. */
export const MergeGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M5 5c0 5 7 4 7 9.5V20M19 5c0 5-7 4-7 9.5M8.8 16.8 12 20l3.2-3.2" />
    </Glyph>
);

/** Two trading places. */
export const SwapGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M8 20V4M4.5 7.5 8 4l3.5 3.5M16 4v16M12.5 16.5 16 20l3.5-3.5" />
    </Glyph>
);

/** Out to another program: a tray with an arrow leaving it. */
export const ExportGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M12 14.5V4M8 8l4-4 4 4M4.5 14v5h15v-5" />
    </Glyph>
);

/** A different order each time. */
export const ShuffleGlyph: React.FC<GlyphProps> = ({ size }) => (
    <Glyph size={size}>
        <path d="M3.5 7H7c4 0 6 10 10 10h3.5M3.5 17H7c1.5 0 2.7-1.4 3.8-3.2M13.3 10.2C14.4 8.4 15.5 7 17 7h3.5M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5" />
    </Glyph>
);

const HEART =
    "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z";

/** What a heart says: nothing yet, a favorite, or honors above it (§6 "Honors"). */
export type HeartMark = "none" | "favorite" | "honored";

/**
 * The heart, everywhere one is drawn: an outline, filled for a favorite, crowned for honors.
 *
 * Drawn for the reason above the transport: the ♥ character is each font's own shape, and no font
 * has the crowned one, so a list of both would have been two different hearts. The heart takes
 * `currentColor`; the crown is gold in every room (`honorGold`), and all of it stays inside the
 * box, since chips and badges clip.
 */
export const HeartGlyph: React.FC<GlyphProps & { mark?: HeartMark }> = ({
    size = 20,
    mark = "favorite",
}) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
        {mark === "none" ? (
            <path
                d={HEART}
                transform="translate(1.2 1.2) scale(0.9)"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
            />
        ) : mark === "favorite" ? (
            <path d={HEART} fill="currentColor" />
        ) : (
            <g transform="translate(0.6 2.2) scale(0.95)">
                <path d={HEART} transform="translate(2.4 5.3) scale(0.8)" fill="currentColor" />
                <path
                    d="M6 6 4.6-.4 8.9 2.4 12-1.8l3.1 4.2 4.3-2.8L18 6z"
                    fill="var(--ps-honor-gold)"
                    stroke="var(--ps-honor-gold)"
                    strokeWidth="0.8"
                    strokeLinejoin="round"
                />
            </g>
        )}
    </svg>
);
