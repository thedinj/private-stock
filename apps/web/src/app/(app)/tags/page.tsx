import { redirect } from "next/navigation";

/**
 * The Tags section has no page of its own (§6 "Tags"): a landing page of three links already in
 * the menu would exist to be clicked past. The menu goes to whichever was used last.
 */
const TagsPage = (): never => redirect("/tags/performers");

export default TagsPage;
