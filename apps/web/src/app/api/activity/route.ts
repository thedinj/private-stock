import { markActive } from "@/lib/activity";
import { requireAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";

// Declared literally — Next ignores a re-export. See lib/routeConfig.ts.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

/**
 * Somebody is using the site (§7c "Out of the way while you are here").
 *
 * Sent by a visible tab that was touched in the last minute (`ActivityBeacon`), at most once a
 * minute. Signed in to say it: a stranger must not be able to hold the library's processing
 * by knocking on the door. Answers nothing, and reads nothing from the database.
 */
export async function POST(request: Request) {
    try {
        await requireAuth(request);
        markActive();

        return new Response(null, { status: 204 });
    } catch (error) {
        return toErrorResponse(error, request);
    }
}
