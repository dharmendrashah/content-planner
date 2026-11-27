export interface SlopFinding {
  readonly rule: string;
  readonly match: string;
}

const RULES: readonly { rule: string; pattern: RegExp }[] = [
  { rule: "em dash", pattern: /\u2014/g },
  { rule: "throat-clearing opener", pattern: /\b(here'?s the thing|here'?s what|the truth is|let me be clear|it turns out|let that sink in)\b/gi },
  { rule: "binary contrast", pattern: /\b(?:it'?s|this is|that'?s|they'?re) not (?:just )?[^.!?\n]{1,60}[,.;]?\s*(?:it'?s|but|it is)\b/gi },
  { rule: "negation then reveal", pattern: /\bnot because [^.!?\n]{1,80}[.,]\s*because\b/gi },
  { rule: "corporate filler", pattern: /\b(game[- ]?changer|unlock(?:ing)? the power|leverage|seamless(?:ly)?|elevate your|delve|in today'?s (?:fast-paced )?(?:world|landscape)|take it to the next level|supercharge)\b/gi },
  { rule: "announced framework", pattern: /\bhere(?:'s| is| are) (?:a|the|my|our|one|two|three|four|five|\d+)\b[^.\n:]{0,40}\b(?:framework|playbook|checklist|steps?|process|system|breakdown|list)\b/gi },
  { rule: "emphasis crutch", pattern: /\b(full stop|period\.|make no mistake)\b/gi },
  { rule: "engagement bait", pattern: /\b(?:comment ["'“]?[a-z]+["'”]? (?:below|and i(?:'ll| will| can)|to get|for (?:the|my|a))|like and share|tag a friend|drop a [a-z]+ below|(?:dm me|i(?:'ll| will) dm you))\b/gi },
];

export const slopFindings = (text: string): SlopFinding[] => {
  const found: SlopFinding[] = [];
  for (const { rule, pattern } of RULES) {
    for (const match of text.matchAll(pattern)) found.push({ rule, match: match[0].trim() });
  }
  return found;
};
