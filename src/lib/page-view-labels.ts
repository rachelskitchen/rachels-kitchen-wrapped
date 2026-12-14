import type { PageViewOpenType, PageViewOutcome, PageViewSource } from "./stats";

export const OUTCOME_LABELS: Record<PageViewOutcome, string> = {
  wrapped: "Wrapped",
  sunset_only: "Sunset-only",
  lapsed: "Win-back",
  not_found: "Not found",
  no_items: "No items recorded",
};

// For the section headings above the aggregate counts - "Page views: 290 total".
export const SOURCE_LABELS: Record<PageViewSource, string> = {
  member_offer: "Page views",
  collage_image: "Email Image",
};

// For a single row of transactional logging - the recent-opens table and the
// CSV export - where each row is one event, not a count.
export const SOURCE_ROW_LABELS: Record<PageViewSource, string> = {
  member_offer: "Page view",
  collage_image: "Email Image",
};

// "Email link"/"App link" distinguish how a Page view was opened - but an
// Email Image row isn't an open at all, it's Como generating the image
// (gated to real campaign sends, see shouldLogCollageView), so calling it
// an "Email link" open reads wrong; every row under that source already
// comes in under paramName "member" in practice, so this is an Email Open
// unconditionally.
export function openTypeLabel(source: PageViewSource, openType: PageViewOpenType): string {
  return source === "collage_image" ? "Email Open" : openType;
}
