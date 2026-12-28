// lib/customer-mail.js — v1.49: every email a customer receives, in the language of the order (French, otherwise English).
// The language is set at checkout and follows the FR / EN choice made on the customer page (action "lang").
export const isFr = (o) => /^fr/i.test(o?.lang || '');
const hi = (o) => `${isFr(o) ? 'Bonjour' : 'Hello'} ${o.customer_name || ''},`;
// why: '' (link sent by us), 'deposit' (order just paid) or 'othercover' (more copies in the other cover)
const INTRO = {
  fr: { '': 'Merci d’avoir choisi BOOKD!', deposit: 'Merci, votre dépôt est reçu et votre livre est réservé!', othercover: 'Merci pour votre nouvelle commande! Votre livre est dans l’autre couverture : nous vous envoyons bientôt une épreuve de la nouvelle couverture à approuver.' },
  en: { '': 'Thank you for choosing BOOKD!', deposit: 'Thank you, your deposit is received and your book is reserved!', othercover: "Thank you for your new order! Your book is in the other cover, so we will send you a proof to approve first." },
};
export function portalMail(o, url, why = '') {
  if (isFr(o)) return { subject: `Votre livre BOOKD : déposez vos photos (${o.ref})`,
    text: `${hi(o)}\n\n${INTRO.fr[why] || INTRO.fr['']} Utilisez ce lien privé pour ajouter vos informations, vos séances et vos photos :\n\n${url}\n\nVous pouvez y revenir quand vous voulez. Quand tout y est, appuyez sur « Envoyer en mise en page ».\n\nBOOKD` };
  return { subject: `Your BOOKD book — upload your photos (${o.ref})`,
    text: `${hi(o)}\n\n${INTRO.en[why] || INTRO.en['']} Use this private link to add your details, your shoots and your photos:\n\n${url}\n\nYou can come back to it any time. When everything is in, press "Send for layout".\n\nBOOKD` };
}
export function proofMail(o, p, url, note) {
  if (isFr(o)) return { subject: `Votre épreuve BOOKD est prête (${o.ref}, version ${p.version})`,
    text: note ? `${note}\n\n———\n\nVotre épreuve (version ${p.version}, ${p.page_count} pages) est ici. Feuilletez-la, laissez un commentaire sur n’importe quelle page, puis appuyez sur « Approuver pour l’impression » ou « Demander des changements » :\n\n${url}\n\nRien n’est imprimé avant votre approbation.\n\nBOOKD`
      : `${hi(o)}\n\nL’épreuve de votre livre est prête à approuver (version ${p.version}, ${p.page_count} pages).\n\nOuvrez-la ici, feuilletez-la, laissez un commentaire sur n’importe quelle page, puis appuyez sur « Approuver pour l’impression » ou « Demander des changements » :\n\n${url}\n\nRien n’est imprimé avant votre approbation.\n\nBOOKD` };
  return { subject: `Your BOOKD proof is ready (${o.ref}, version ${p.version})`,
    text: note ? `${note}\n\n———\n\nYour proof (version ${p.version}, ${p.page_count} pages) is here. Flip through it, leave a comment on any page, then press APPROVE or "Ask for changes":\n\n${url}\n\nNothing is printed until you approve.\n\nBOOKD`
      : `${hi(o)}\n\nYour book proof is ready to approve (version ${p.version}, ${p.page_count} pages).\n\nOpen it here, flip through it, leave a comment on any page, then press APPROVE or "Ask for changes":\n\n${url}\n\nNothing is printed until you approve.\n\nBOOKD` };
}
export function balanceMail(o, due, url) {
  if (isFr(o)) return { subject: `Votre livre BOOKD est approuvé : solde à payer (${o.ref})`,
    text: `${hi(o)}\n\nMerci d’avoir approuvé votre épreuve! Votre livre part à l’impression dès que le solde est payé : ${due.toFixed(2).replace('.', ',')} $ US (livre + livraison − ce que vous avez déjà payé).\n\nPayez-le en toute sécurité ici :\n${url}\n\nBOOKD` };
  return { subject: `Your BOOKD book is approved — balance to pay (${o.ref})`,
    text: `${hi(o)}\n\nThank you for approving your proof! Your book goes to print as soon as the balance is paid: $${due.toFixed(2)} USD (book + shipping − what you already paid).\n\nPay it securely here:\n${url}\n\nBOOKD` };
}
