import type { PageViewOutcome, PageViewSource } from "./stats";

export const OUTCOME_LABELS: Record<PageViewOutcome, string> = {
  wrapped: "Wrapped",
  sunset_only: "Sunset-only",
  lapsed: "Win-back",
  not_found: "Not found",
  no_items: "No items recorded",
};

export const SOURCE_LABELS: Record<PageViewSource, string> = {
  member_offer: "Page views",
  collage_image: "Email Image",
};
