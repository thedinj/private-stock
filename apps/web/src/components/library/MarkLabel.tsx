import { HeartGlyph, type HeartMark } from "@/components/media/Glyph";

/**
 * A mark for a filter chip, with its word or alone: the drawn heart on the text's own line, so a
 * count after it stays level (§14e).
 */
export const MarkLabel: React.FC<{ mark: HeartMark; children?: React.ReactNode }> = ({
    mark,
    children,
}) => (
    <>
        <span style={{ display: "inline-block", lineHeight: 0, verticalAlign: "middle" }}>
            <HeartGlyph size={14} mark={mark} />
        </span>
        {children && <> {children}</>}
    </>
);
