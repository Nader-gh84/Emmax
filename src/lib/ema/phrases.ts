export type PhraseSituation =
  | "ack_added"
  | "ack_updated"
  | "ack_removed"
  | "nudge"
  | "ask_move_on"
  | "clarify_generic"
  | "error_generic"
  | "review_open";

const PHRASES: Record<PhraseSituation, string[]> = {
  ack_added: [
    "Done.",
    "Got it.",
    "Added.",
    "Noted.",
    "On the list.",
    "That's in.",
    "Okay, added.",
    "All set.",
  ],
  ack_updated: [
    "Updated to {qty}.",
    "Got it — {qty}.",
    "Changed.",
    "Okay, {qty}.",
    "Updated.",
    "That's {qty} now.",
    "Noted — {qty}.",
    "Done, {qty}.",
  ],
  ack_removed: [
    "Removed the {name}.",
    "It's off the list.",
    "Gone.",
    "Okay, removed.",
    "Took {name} off.",
    "Removed.",
    "That's out.",
    "Noted — {name} is gone.",
  ],
  nudge: [
    "Still there? Anything to change?",
    "Want to tweak anything?",
    "Need a change, or are we good?",
    "I'm here if you want to adjust the list.",
    "Anything else on materials?",
    "Say a change, or we can move on.",
    "Need me to fix a quantity?",
    "Want to add or drop anything?",
  ],
  ask_move_on: [
    "{n} items, ready. Move on to supplier pricing?",
    "That's {n} items. Want me to go to supplier pricing?",
    "List looks ready — {n} items. Pricing next?",
    "{n} items on the list. Shall we do supplier pricing?",
    "Okay, {n} items. Head to supplier pricing?",
    "Ready with {n} items. Go to pricing?",
    "{n} items, all set. Pricing now?",
    "That's the list — {n} items. Continue to supplier pricing?",
  ],
  clarify_generic: [
    "Which item did you mean?",
    "Can you say which one?",
    "I heard two that could match — which item?",
    "Not sure which line. Name it for me?",
    "Which material should I change?",
    "Say the item name again?",
    "I need a bit more — which one?",
    "Which line on the list?",
  ],
  error_generic: [
    "I missed that. Tap to talk when you're ready.",
    "Something glitched. Tap to talk and we'll pick up.",
    "Didn't catch that. Use Tap to talk.",
    "Give that another go with Tap to talk.",
    "I lost the mic. Tap to talk when you're ready.",
    "Hang on — tap to talk and say it again.",
    "Couldn't hear that. Tap to talk.",
    "Let's try again — tap to talk.",
  ],
  review_open: [
    "That's {n} items. Anything to change?",
    "That's {n} items. Say if something's off.",
    "I've got {n} items. Want to tweak one?",
    "That's {n} on the list. Corrections?",
    "{n} items extracted. Need a change?",
    "That's {n} items. Add, drop, or we're good?",
    "List is {n} items. Tell me if I missed one.",
    "That's {n} items. I'm listening.",
  ],
};

const recentTemplates: Record<PhraseSituation, string[]> = {
  ack_added: [],
  ack_updated: [],
  ack_removed: [],
  nudge: [],
  ask_move_on: [],
  clarify_generic: [],
  error_generic: [],
  review_open: [],
};

function fillTemplate(
  template: string,
  vars?: Record<string, string | number>
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key];
    return value == null ? match : String(value);
  });
}

function randomItem<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

export function pickPhrase(
  situation: PhraseSituation,
  vars?: Record<string, string | number>
): string {
  const pool = PHRASES[situation];
  const used = recentTemplates[situation];
  const candidates = pool.filter((phrase) => !used.includes(phrase));
  const source = candidates.length > 0 ? candidates : pool;
  const chosen = randomItem(source);
  recentTemplates[situation] = [...used, chosen].slice(-2);
  return fillTemplate(chosen, vars);
}

export function resetPhraseHistory(): void {
  (Object.keys(recentTemplates) as PhraseSituation[]).forEach((key) => {
    recentTemplates[key] = [];
  });
}
