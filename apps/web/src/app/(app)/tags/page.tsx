import { redirect } from "next/navigation";

/**
 * The Tags section has no page of its own (§6 "Tags").
 *
 * Its entries are the facets and the management table, and a landing page listing four links
 * that are already in the sidebar would be a page that exists to be clicked past. The management
 * table, as the menu's Tags goes to, because it is the one with every kind on it.
 */
const TagsPage = (): never => redirect("/tags/manage");

export default TagsPage;
