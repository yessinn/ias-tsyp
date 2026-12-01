// Shared domain vocabulary (one word per concept) and display helpers.
export const STATES = ["NEW", "DATE_PROPOSED", "ACCEPTED", "STOCK_REQUESTED", "PARTIAL_PICKED", "MERGED",
  "DISPATCH_APPROVED", "LOADED", "ON_SITE", "INSTALLED", "DONE", "AFTER_SALES", "ARCHIVED"] as const;
export type State = (typeof STATES)[number];

export const STATE_LABEL: Record<string, string> = {
  NEW: "New", DATE_PROPOSED: "Date proposed", ACCEPTED: "Accepted", STOCK_REQUESTED: "Stock requested",
  PARTIAL_PICKED: "Partly picked", MERGED: "Merged", DISPATCH_APPROVED: "Dispatch approved", LOADED: "Loaded",
  ON_SITE: "On site", INSTALLED: "Installed", DONE: "Done", AFTER_SALES: "After-sales", ARCHIVED: "Archived",
};

/** Board columns: stages grouped the way the manager thinks about them. */
export const BOARD = [
  { key: "intake", label: "Intake", states: ["NEW", "DATE_PROPOSED"] },
  { key: "accepted", label: "Accepted", states: ["ACCEPTED"] },
  { key: "picking", label: "Picking", states: ["STOCK_REQUESTED", "PARTIAL_PICKED"] },
  { key: "ready", label: "Ready to dispatch", states: ["MERGED"] },
  { key: "field", label: "In the field", states: ["DISPATCH_APPROVED", "LOADED", "ON_SITE"] },
  { key: "closing", label: "Closing", states: ["INSTALLED"] },
];

export const BOX_COLORS: Record<string, string> = {
  teal: "#2A9D8F", plum: "#7B3F72", olive: "#6B7A2A", ochre: "#C9A227",
  slate: "#4A5A6A", rose: "#C2577A", moss: "#3E6B48", graphite: "#3B3B3B",
};

export const ROLE_LABEL: Record<string, string> = { pm: "Project manager", wh1: "Warehouse 1", wh2: "Warehouse 2",
  purchasing: "Purchasing", commercial: "Commercial", hr: "HR", crew: "Crew", tech_eng: "Technical engineer", tech_mgr: "Technical manager", admin: "Administrator", finance: "Finance" };
