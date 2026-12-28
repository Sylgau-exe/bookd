// lib/layout.js — turns an order (profile + shoots + photos) into a list of book pages.
// The same layout feeds the PDF and the online proof, so what the performer approves is what gets printed.
import { PACKAGES, isLowRes, isTooSmall, coverOf } from './pricing.js';
import { MIN_PAGES, linenKey, foilKey } from './lulu.js';
import { templateKey, getTemplate } from './templates.js';
import { ornamentKey, ornamentColor, ORNAMENTS } from './ornaments.js';
export const KIND_LABELS = { editorial: 'Editorial shoot', campaign: 'Campaign', runway: 'Runway', lookbook: 'Lookbook', headshots: 'Headshots',
  set: 'On set', stage: 'Stage', beauty: 'Beauty', event: 'Event', selection: 'Selection', other: 'Shoot' };
// v1.50 — small titles printed inside the book, in French when order.book_lang is 'fr'. Older orders have no book_lang and stay in English.
const FR_TITLES = { 'Editorial shoot': 'Séance éditoriale', Campaign: 'Campagne', Runway: 'Défilé', Lookbook: 'Lookbook', Headshots: 'Portraits', 'On set': 'Sur le plateau',
  Stage: 'Scène', Beauty: 'Beauté', Event: 'Événement', Selection: 'Sélection', Shoot: 'Séance',
  Height: 'Taille', Languages: 'Langues', Agency: 'Agence', 'Based in': 'Ville', Contact: 'Contact', Web: 'Web',
  Photographer: 'Photographe', Makeup: 'Maquillage', Hair: 'Coiffure', Styling: 'Stylisme', Location: 'Lieu', Date: 'Date' };
export const bookTitle = (t, fr) => (fr && FR_TITLES[t]) || t;
// v1.34 — is there room for a small photo between the credits and the story? An estimate of the printed page
// (text area 684 pt high): the PDF builder then fits the photo to the exact space.
function creditRoom(c) {
  const titleLines = Math.max(1, Math.ceil(String(c.title || '').length * 13 / 504));
  const head = c.afterOpener ? 10 : 72 + 34 + 30 + titleLines * 30 + 14; // v1.43 — no number or title on a credit page that follows a title page
  const creditsH = c.credits.reduce((h, x) => h + Math.max(1, Math.ceil(String(x.value).length * 5.6 / 394)) * 14 + 6, 0);
  const top = head + creditsH + (c.creditImage ? 80 : 0);
  const story = c.story ? Math.ceil(String(c.story).length / 86) * 18 + 76 : 10;
  return 684 - top - story >= 170; // at least about 2.4 inches of height for the photo
}
export function buildLayout(order, shoots, photos) {
  const pf = order.profile || {}, fr = order.book_lang === 'fr', T = (t) => bookTitle(t, fr);
  const kept = photos.filter(p => p.keep !== false);
  const byShoot = (sid) => kept.filter(p => p.shoot_id === sid).sort((a, b) => a.position - b.position || a.id - b.id);
  const coverPhoto = kept.find(p => p.role === 'cover') || kept[0] || null;
  const name = (pf.name || order.customer_name || '').trim();
  const pages = [];
  const style = ['full', 'mix', 'gallery'].includes(order.photo_style) ? order.photo_style : 'full';
  // v1.35 — a small portrait under the biography: the photo chosen with "Bio", otherwise the first photo of a
  // Headshots shoot, otherwise the first photo of a Beauty shoot. It also stays at its place in its shoot.
  const shootKind = Object.fromEntries(shoots.map(s => [s.id, s.kind]));
  const inOrder = [...kept].sort((a, b) => (shoots.findIndex(s => s.id === a.shoot_id) - shoots.findIndex(s => s.id === b.shoot_id)) || a.position - b.position || a.id - b.id);
  const bioPhoto = kept.find(p => p.bio_pic) || inOrder.find(p => shootKind[p.shoot_id] === 'headshots' && p !== coverPhoto) || inOrder.find(p => shootKind[p.shoot_id] === 'beauty' && p !== coverPhoto) || null;
  pages.push({ type: 'bio', name, role: pf.role || '', bio: pf.bio || '', photo: bioPhoto ? { photoId: bioPhoto.id, url: bioPhoto.url, w: bioPhoto.width, h: bioPhoto.height } : null,
    facts: [[T('Height'), pf.height], [T('Languages'), pf.languages], [T('Agency'), pf.agency], [T('Based in'), pf.city]].filter(f => f[1]) });
  // v1.34 — a credit page always sits on a LEFT page, facing the first photo of its shoot on the right.
  // The book opens on a right page, so that holds when every shoot takes an even number of pages:
  // 1 credit page + an ODD number of photo pages. A shoot with an even number of photo pages gets one photo
  // placed small on its credit page (under the credits). If the credit page has no room for it, the shoot keeps
  // all its photo pages and the NEXT shoot starts with a title page on the right.
  const item = (p) => ({ photoId: p.id, url: p.url, w: p.width, h: p.height, lowRes: isLowRes(p.width, p.height), tooSmall: isTooSmall(p.width, p.height) });
  // photo pages of one shoot. 'full' = every photo full page; 'gallery' = every photo framed with a white margin;
  // 'mix' = like the demo book: full page, then a page of two photos, full page, framed, and so on
  const paginate = (ph, sid) => {
    const out = []; const single = (p, mode) => out.push({ type: 'photo', mode, ...item(p), shootId: sid });
    if (style !== 'mix') ph.forEach(p => single(p, style === 'gallery' ? 'framed' : 'full'));
    else {
      const rhythm = ['full', 'duo', 'full', 'framed']; let i = 0, k = 0;
      while (i < ph.length) {
        const mode = i === 0 ? 'full' : rhythm.at(k++ % rhythm.length);
        if (mode === 'duo' && i + 1 < ph.length) {
          const a = item(ph.at(i)), b = item(ph.at(i + 1));
          out.push({ type: 'photo', mode: 'duo', items: [a, b], url: a.url, photoId: a.photoId, lowRes: a.lowRes || b.lowRes, tooSmall: a.tooSmall || b.tooSmall, shootId: sid });
          i += 2;
        } else { single(ph.at(i), mode === 'duo' ? 'framed' : mode); i++; }
      }
    }
    return out;
  };
  // v1.44 — "Shoot title: on its own page": every shoot opens with a title page (number, kind, title), then a page with the
  // credits and the story, then its photos. The credits always follow their own title, so they need no fixed side and no
  // photo is placed small.
  const split = !!order.title_split;
  let n = 0, openerNext = false, insets = 0, openers = 0;
  for (const s of [...shoots].sort((a, b) => a.position - b.position || a.id - b.id)) {
    const ph = byShoot(s.id).filter(p => p.role !== 'cover' || byShoot(s.id).length === 1);
    if (!ph.length) continue;
    n++;
    const credit = { type: 'credit', num: n, kind: T(KIND_LABELS[s.kind] || 'Shoot'), title: s.title || '', credits: (s.credits || []).filter(c => c && c.label && c.value).map(c => fr ? { ...c, label: T(String(c.label).trim()) } : c), story: s.story || '', shootId: s.id,
      creditImage: s.credit_image ? { url: s.credit_image, kind: s.credit_image_kind === 'logo' ? 'logo' : 'portrait' } : null };
    if (openerNext || split) { pages.push({ type: 'opener', num: n, kind: credit.kind, title: credit.title, shootId: s.id }); openers++; openerNext = false;
      credit.afterOpener = true; } // v1.43 — the title page already carries the number and the title: the credit page does not repeat them
    let photoPages = paginate(ph, s.id);
    if (!split && photoPages.length % 2 === 0) {
      // which photo goes small: one that is too small to print full page if there is one (it looks sharp at this size), otherwise the last
      const pick = ph.length > 1 && creditRoom(credit) ? ([...ph].reverse().find(p => isTooSmall(p.width, p.height)) || [...ph].reverse().find(p => isLowRes(p.width, p.height)) || ph.at(-1)) : null;
      const rest = pick ? paginate(ph.filter(p => p !== pick), s.id) : null;
      if (rest && rest.length % 2 === 1) { credit.inset = item(pick); photoPages = rest; insets++; }
      else openerNext = true;
    }
    pages.push(credit, ...photoPages);
  }
  pages.push({ type: 'closing', name, contact: pf.contact || '', website: pf.website || '' });
  const pkg = PACKAGES[order.package] || PACKAGES.signature;
  const binding = coverOf(order); // v1.26: the customer's cover choice, not the package
  // Lulu needs an even page count and a minimum per binding (softcover 32, hardcover 24): pad with blank pages before the closing page
  const minPages = MIN_PAGES[binding] || 24;
  while (pages.length % 2 || pages.length < minPages) pages.splice(pages.length - 1, 0, { type: 'blank' });
  const warnings = [];
  // v1.36 — dust jacket edition (hardcover only): what goes on the flaps
  let jacket = null;
  if (order.jacket && binding === 'hard') {
    const bioTxt = String(pf.bio || '').replace(/\s*\n+\s*/g, ' ').trim();
    let intro = String(order.jacket_intro || '').trim() || bioTxt; // v1.45: the front-flap text can be written for the jacket
    if (!order.jacket_intro && intro.length > 820) { const cut = intro.slice(0, 820), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? ')); intro = end > 200 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…'; }
    const spineText = `${name}`.replace(/[^\x20-\x7E\u00C0-\u017F]/g, '').replace(/_/g, ' ').trim().slice(0, 42);
    jacket = { linen: linenKey(order.jacket_linen), foil: foilKey(order.jacket_foil), spineText, intro,
      portrait: (bioPhoto || coverPhoto) ? { url: (bioPhoto || coverPhoto).url } : null,
      facts: [[T('Agency'), pf.agency], [T('Based in'), pf.city], [T('Contact'), pf.contact], [T('Web'), pf.website]].filter(f => f[1]),
      sponsor: (order.sponsor_name || order.sponsor_logo) ? { name: String(order.sponsor_name || '').trim(), note: String(order.sponsor_note || '').trim(), logo: order.sponsor_logo || null,
        text: String(order.sponsor_text || '').trim(), contact: String(order.sponsor_contact || '').trim() } : null,
      // v1.45 — sponsor edition: performer (logo + text) on the front flap, sponsor on the back flap and the back cover
      style: order.jacket_style === 'sponsor' ? 'sponsor' : 'standard', lang: /^fr/i.test(order.lang || '') ? 'fr' : 'en', performerLogo: order.performer_logo || null, role: pf.role || '', web: pf.website || '' };
    if (jacket.style === 'sponsor' && !jacket.sponsor) warnings.push('Sponsor edition jacket: add the sponsor name or logo.');
  } else if (order.jacket) warnings.push('Dust jacket edition needs a HARDCOVER: change the cover to hardcover, or switch the dust jacket off.');
  // v1.29: the page count naturally grows with the number of shoots (one credit page each) — only the photo count is a limit
  const photoCount = kept.length;
  if (photoCount > pkg.maxPhotos) warnings.push(`${photoCount} photos; the ${pkg.label} package includes up to ${pkg.maxPhotos}. Remove photos or upgrade the package.`);
  else if (pages.length > pkg.pages) warnings.push(`For information: ${pages.length} pages (${pages.filter(p => p.type === 'credit').length} credit pages + bio and closing). Everything is printed; Lulu charges about $0.23 USD per extra page.`);
  if (split) warnings.push(`For information: every shoot opens with a title page of its own, followed by its credits and story (${openers} title pages).`);
  else if (insets || openers) warnings.push(`For information: credit pages are always on the left. ${insets ? `${insets} shoot(s) with an even number of photos have one photo placed small on their credit page` : ''}${insets && openers ? '; ' : ''}${openers ? `${openers} shoot(s) start with a title page (no room for a small photo on the previous credit page)` : ''}. Reorder a shoot's photos to choose which one goes small (the last one by default).`);
  const lowCount = pages.filter(p => p.lowRes).length;
  const smallCount = pages.filter(p => p.tooSmall).length;
  if (smallCount) warnings.push(`${smallCount} photo(s) under 800 px will print blurry: ask the customer for the original file.`);
  const blanks = pages.filter(p => p.type === 'blank').length;
  if (blanks > 1) warnings.push(`${blanks} blank pages added to reach ${pages.length} pages (Lulu ${binding === 'hard' ? 'hardcover' : 'softcover'} minimum ${minPages}). Add photos to fill them.`);
  if (!coverPhoto) warnings.push('No photos yet: the cover needs at least one photo.');
  return { bookLang: fr ? 'fr' : 'en', cover: coverPhoto ? { url: coverPhoto.url, photoId: coverPhoto.id, name, role: pf.role || '', plain: !!order.cover_plain } : null, back: { contact: pf.contact || '', website: pf.website || '' },
    binding, jacket, photoStyle: style, template: templateKey(order.template), theme: getTemplate(order.template), ornament: { key: ornamentKey(order.ornament), color: ornamentColor(order.ornament_color) }, orn: ORNAMENTS[ornamentKey(order.ornament)].shapes, pages, warnings, pageCount: pages.length };
}
