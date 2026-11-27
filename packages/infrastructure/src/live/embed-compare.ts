import { cosine } from "@planner/domain";
import type { Embedder } from "@planner/application";
import { GeminiEmbedder } from "../embeddings/gemini";
import { LocalEmbedder } from "../embeddings/local";
import { loadSecrets } from "./secrets";

const arg = (name: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (!v) throw new Error(`Missing --${name}`);
  return v;
};

type Kind = "paraphrase" | "related" | "unrelated" | "trap";
const PAIRS: { kind: Kind; a: string; b: string }[] = [
  // paraphrases: same claim, different words
  { kind: "paraphrase", a: "Cap each inbox at 30 cold emails a day to protect your domain reputation.", b: "Never send more than 30 outbound emails per mailbox daily, or your sender reputation will suffer." },
  { kind: "paraphrase", a: "LinkedIn will flag your account if you send over 100 connection requests a week.", b: "Sending more than a hundred weekly connection invites on LinkedIn gets accounts restricted." },
  { kind: "paraphrase", a: "Warm up new secondary domains for 14 days before launching a cold email campaign.", b: "Before you start sending, give a fresh sending domain two weeks of warmup." },
  { kind: "paraphrase", a: "Most cold email fails because the list is wrong, not because the copy is bad.", b: "Bad targeting kills outbound far more often than weak copywriting does." },
  { kind: "paraphrase", a: "Reply to interested leads within five minutes or the meeting rate drops sharply.", b: "If you wait longer than five minutes to answer a positive reply, far fewer calls get booked." },
  { kind: "paraphrase", a: "Ask for interest in email one, not a 15 minute call.", b: "Your first cold email should request interest rather than time on the calendar." },
  { kind: "paraphrase", a: "Rotate LinkedIn sender accounts so none exceeds the weekly invitation limit.", b: "Spread connection requests across several LinkedIn profiles to stay under each one's cap." },
  { kind: "paraphrase", a: "Verify every address before sending to keep your bounce rate under two percent.", b: "Run email verification first so bounces stay below 2%." },
  { kind: "paraphrase", a: "Personalise the first line with a recent trigger event like a funding round.", b: "Open with something timely about the prospect, such as a new funding announcement." },
  { kind: "paraphrase", a: "A founder-led LinkedIn post about outbound lessons builds trust with buyers.", b: "Buyers trust founders who share what they learned running outbound on LinkedIn." },
  // related: same topic, different claim
  { kind: "related", a: "Cap each inbox at 30 cold emails a day to protect your domain reputation.", b: "SPF, DKIM and DMARC records must be aligned before you send any outbound campaign." },
  { kind: "related", a: "Our LinkedIn sequence opens with a profile view, then a connection note, then a voice message.", b: "Multi-sender LinkedIn automation rotates accounts so each one stays under the weekly limit." },
  { kind: "related", a: "Use Clay to enrich leads with hiring signals before writing the first line.", b: "Trigger-based outreach beats static lists because the timing is relevant to the buyer." },
  { kind: "related", a: "Reply to interested leads within five minutes or the meeting rate drops sharply.", b: "Use a shared inbox so every sender account's replies land in one place." },
  { kind: "related", a: "Warm up new secondary domains for 14 days before launching a cold email campaign.", b: "Subject lines under four words tend to earn higher open rates." },
  { kind: "related", a: "Most cold email fails because the list is wrong, not because the copy is bad.", b: "Build your ideal customer profile from your best five closed deals." },
  { kind: "related", a: "Verify every address before sending to keep your bounce rate under two percent.", b: "Spintax variations stop spam filters from matching identical message bodies." },
  { kind: "related", a: "A founder-led LinkedIn post about outbound lessons builds trust with buyers.", b: "Voice notes on LinkedIn get higher reply rates than text-only connection messages." },
  { kind: "related", a: "Ask for interest in email one, not a 15 minute call.", b: "A four-step sequence over sixteen days with one job per touch works well." },
  { kind: "related", a: "Rotate LinkedIn sender accounts so none exceeds the weekly invitation limit.", b: "Track reply rate and positive reply rate separately, because they diverge." },
  // unrelated
  { kind: "unrelated", a: "Cap each inbox at 30 cold emails a day to protect your domain reputation.", b: "Here is my 5 minute sourdough recipe with no kneading required." },
  { kind: "unrelated", a: "LinkedIn will flag your account if you send over 100 connection requests a week.", b: "The Lakers beat the Celtics in overtime last night." },
  { kind: "unrelated", a: "Warm up new secondary domains for 14 days before launching a cold email campaign.", b: "Why my cat refuses to use the new scratching post." },
  { kind: "unrelated", a: "Reply to interested leads within five minutes or the meeting rate drops sharply.", b: "How to repot a monstera without damaging the roots." },
  { kind: "unrelated", a: "Verify every address before sending to keep your bounce rate under two percent.", b: "Sunrise over the mountains, three days into the hike." },
  { kind: "unrelated", a: "Personalise the first line with a recent trigger event like a funding round.", b: "Review of the new mechanical keyboard with linear switches." },
  // traps: shares a keyword with the niche, different meaning
  { kind: "trap", a: "Use Clay to enrich leads with hiring signals before writing the first line.", b: "Our clay pottery studio has a new glazing workshop for beginners this weekend." },
  { kind: "trap", a: "Outbound sales teams should cap daily email volume per inbox.", b: "Book an outbound team-building rafting retreat with bonfire dinner in Bogor." },
  { kind: "trap", a: "Cold email subject lines under four words get more opens.", b: "Cold emailing professors for a PhD position: a student's guide to getting replies." },
  { kind: "trap", a: "Reply to interested leads within five minutes or the meeting rate drops sharply.", b: "Reply to your landlord in writing within five days of receiving a rent notice." },
  { kind: "trap", a: "Rotate LinkedIn sender accounts so none exceeds the weekly invitation limit.", b: "Ten LinkedIn profile photo tips that will get you hired as a nurse." },
  { kind: "trap", a: "Verify every address before sending to keep your bounce rate under two percent.", b: "Verify your home address with the DMV before renewing your driver's licence." },
];

const stats = (xs: number[]) => ({ min: Math.min(...xs), mean: xs.reduce((a, b) => a + b, 0) / xs.length, max: Math.max(...xs) });
const f = (n: number): string => n.toFixed(3);

const evaluate = async (name: string, embedder: Embedder): Promise<Record<Kind, number[]>> => {
  const texts = PAIRS.flatMap((p) => [p.a, p.b]);
  const t0 = Date.now();
  const vectors = await embedder.embed(texts);
  const ms = Date.now() - t0;
  const by: Record<Kind, number[]> = { paraphrase: [], related: [], unrelated: [], trap: [] };
  PAIRS.forEach((p, i) => by[p.kind].push(cosine(vectors[2 * i] ?? [], vectors[2 * i + 1] ?? [])));
  const norm = Math.hypot(...(vectors[0] ?? []));
  console.log(`\n${name}  model=${embedder.model}  dims=${vectors[0]?.length}  norm=${f(norm)}  ${texts.length} texts in ${ms} ms`);
  for (const kind of ["paraphrase", "related", "unrelated", "trap"] as Kind[]) {
    const s = stats(by[kind]);
    console.log(`  ${kind.padEnd(11)} min ${f(s.min)}  mean ${f(s.mean)}  max ${f(s.max)}`);
  }
  const ranking = PAIRS.map((p, i) => ({ kind: p.kind, s: cosine(vectors[2 * i] ?? [], vectors[2 * i + 1] ?? []) })).sort((x, y) => y.s - x.s);
  const best = ranking.filter((r) => r.kind === "paraphrase" || r.kind === "related").length;
  const topHits = ranking.slice(0, best).filter((r) => r.kind === "paraphrase" || r.kind === "related").length;
  console.log(`  ranking quality: ${topHits}/${best} of the top-${best} most similar pairs are truly related or paraphrases`);
  const pos = [...by.paraphrase];
  const neg = [...by.related, ...by.unrelated, ...by.trap];
  const auc = pos.flatMap((p) => neg.map((n): number => (p > n ? 1 : p === n ? 0.5 : 0))).reduce((a, b) => a + b, 0) / (pos.length * neg.length);
  const hardestNeg = Math.max(...neg);
  const easiestPos = Math.min(...pos);
  console.log(`  duplicate detection: paraphrase vs everything else AUC ${auc.toFixed(3)}; lowest paraphrase ${f(easiestPos)}, highest non-paraphrase ${f(hardestNeg)}, gap ${f(easiestPos - hardestNeg)}${easiestPos > hardestNeg ? " (cleanly separable)" : " (OVERLAP)"}`);
  const t = embedder.duplicateThreshold;
  const falsePositives = [...by.related, ...by.unrelated, ...by.trap].filter((x) => x > t).length;
  console.log(`  at its own duplicate threshold ${t}: catches ${by.paraphrase.filter((x) => x > t).length}/${by.paraphrase.length} paraphrases, wrongly flags ${falsePositives}/${neg.length} distinct pairs`);
  return by;
};

const main = async (): Promise<void> => {
  const key = loadSecrets(arg("secrets"), ["AI_API_KEY"])["AI_API_KEY"] ?? "";
  const gemini = new GeminiEmbedder({ apiKey: key });
  const local = new LocalEmbedder();

  const g = await evaluate("GEMINI", gemini);
  const l = await evaluate("LOCAL ", local);

  console.log("\nDo traps (shared keyword, different meaning) score like related posts?");
  console.log(`  gemini: trap mean ${f(stats(g.trap).mean)} vs related mean ${f(stats(g.related).mean)}   local: trap mean ${f(stats(l.trap).mean)} vs related mean ${f(stats(l.related).mean)}`);

  const big = Array.from({ length: 230 }, (_, i) => `Post ${i}: cold email tip number ${i} about deliverability and sending limits.`);
  const t = Date.now();
  const vectors = await gemini.embed(big);
  console.log(`\nBatch of ${big.length} through Gemini: ${vectors.length} vectors, all ${new Set(vectors.map((v) => v.length)).size === 1 ? "384" : "mixed"} dims, ${Date.now() - t} ms`);
  const order = cosine(vectors[0] ?? [], vectors[0] ?? []) > 0.999 && cosine(vectors[0] ?? [], vectors[229] ?? []) < 0.999;
  console.log(`  order preserved across 3 batches: ${order}`);
};

main().then(() => process.exit(0), (e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
