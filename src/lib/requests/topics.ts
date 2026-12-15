/** Ticket topics in the courier app and the Abiye Business app (the database checks the same lists). */
export const COURIER_TOPICS = ["earnings", "delivery", "bank", "app", "account", "other"] as const;
export const SHOP_TOPICS = ["order", "product", "earnings", "bank", "team", "app", "account", "other"] as const;

export const TOPIC_LABEL: Record<string, string> = {
  order: "An order", product: "Products", earnings: "Earnings & payments", bank: "Bank account", team: "Team / agents",
  delivery: "A delivery", app: "App problem", account: "My account", other: "Something else",
  payment: "Payment", printing: "Printing", wallet: "Balance",
};

export const TICKET_STATUS: Record<string, { label: string; variant: "secondary" | "success" | "destructive" | "accent" | "warning" | "info" }> = {
  open: { label: "Waiting for Abiye", variant: "secondary" },
  in_progress: { label: "Abiye is working on it", variant: "info" },
  waiting_customer: { label: "Abiye answered — your turn", variant: "warning" },
  resolved: { label: "Resolved", variant: "success" },
  closed: { label: "Closed", variant: "accent" },
};

export const REQUEST_LABEL: Record<string, string> = {
  bank_change: "Bank account change", new_agent: "New shop agent", product_access: "Product rights for an agent",
};
export const REQUEST_STATUS: Record<string, { label: string; variant: "secondary" | "success" | "destructive" }> = {
  pending: { label: "Waiting for approval", variant: "secondary" },
  approved: { label: "Approved", variant: "success" },
  rejected: { label: "Not approved", variant: "destructive" },
};
