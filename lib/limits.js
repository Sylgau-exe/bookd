// lib/limits.js — v1.42: how much text the forms accept. These are generous ceilings, not the real limit:
// the real limit is the printed page. The PDF builder (lib/pdf.js fitText) prints long text smaller so it fills
// its page without passing the margins, and the proof says so when it had to shrink or cut anything.
export const TEXT_LIMITS = { story: 3000, bio: 3500, title: 120 };
