import { redirect } from "next/navigation";

/** Managing tags was a page of its own until 2026-12-25; bookmarks to it still land (§6). */
const ManageTagsPage = (): never => redirect("/tags");

export default ManageTagsPage;
