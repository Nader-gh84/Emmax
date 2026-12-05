export const EMA_TURN_INTENTS = [
  "add_items",
  "update_item",
  "remove_item",
  "question",
  "done",
  "affirm",
  "deny",
  "unclear",
] as const;

export type EmaTurnIntent = (typeof EMA_TURN_INTENTS)[number];

export type EmaMaterialSnapshot = {
  id: string;
  name: string;
  brand: string;
  qty: number;
  unit: string;
};

export type EmaAddItem = {
  name: string;
  brand: string;
  qty: number;
  unit: string;
};

export type EmaUpdateFields = {
  qty?: number;
  unit?: string;
  brand?: string;
  name?: string;
};

export type EmaTurnArgs = {
  items?: EmaAddItem[];
  itemId?: string;
  fields?: EmaUpdateFields;
  reason?: string;
};

export type EmaTurnRequest = {
  transcript: string;
  materials: EmaMaterialSnapshot[];
  step: "materials_review";
  lastEmaLines: string[];
};

export type EmaTurnResponse = {
  intent: EmaTurnIntent;
  args: EmaTurnArgs;
  answer: string;
};
