const FIRST_PERSON = /\b(we|i|our|my|we've|i've|we'd|i'd)\b/i;
const RESULT_VERB =
  /\b(ran|run|tracked|sent|booked|moved|hit|grew|saw|closed|generated|doubled|tripled|cut|lifted|improved|reached|got|built|scaled|tested|spent|made|saved|dropped|fell|collapsed|recovered|burned|burnt|cleared|landed|won|lost|migrated|rebuilt|capped|reduced|raised|increased|crossed|surpassed)\b/i;
const FIGURE = /[$€£]\s?\d|\d\s?%|\d[\d,.]*\s?(k|m|x|calls|emails|leads|meetings|clients|domains|inboxes|replies|days|weeks|months)\b|\b\d{2,}\b/i;

const withoutPlaceholders = (text: string): string => text.replace(/\[[^\]]*\]/g, " ");

const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

/** Sentences that present a result, figure or experience as the writer's own. Placeholders in [brackets] do not count. */
export const unsupportedClaims = (text: string): string[] =>
  sentences(withoutPlaceholders(text)).filter((s) => FIRST_PERSON.test(s) && RESULT_VERB.test(s) && FIGURE.test(s));
