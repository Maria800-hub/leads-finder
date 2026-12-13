'use strict';
/** Writes the outreach email: English always, plus the lead's own language when it differs. */
const llm = require('./llm');

function template(profile, lead, category) {
  const hello = `Hello ${lead.company_name || 'team'},`;
  const intro = lead.description_en ? `I came across ${lead.company_name} (${lead.description_en.replace(/\.$/, '')}).` : `I came across ${lead.company_name}.`;
  return {
    subject_en: `${profile.offer || category} for ${lead.company_name}`.slice(0, 120),
    body_en: `${hello}\n\n${intro}\n\nI am ${profile.sender_name || 'a supplier'} from ${profile.business_name}. We supply ${profile.offer || category}.\n\nWould you like a price list and samples?\n\nBest regards,\n${profile.sender_name || profile.business_name}`,
    subject_local: null, body_local: null, local_language: null
  };
}

async function generateDraft({ profile, lead, category }) {
  const local = lead.local_language && lead.local_language !== 'en' ? lead.local_language : null;
  if (!llm.isConfigured()) return template(profile, lead, category);
  try {
    const out = await llm.generateJson(
      `Write a short first outreach email.\n\nSender: ${profile.sender_name || profile.business_name} from ${profile.business_name}\nWe supply: ${profile.offer}\n` +
      `Recipient company: ${lead.company_name} in ${lead.country_name}\nWhat they do: ${lead.description_en || 'unknown'}\nWhy they fit: ${lead.score_reason || 'unknown'}\n\n` +
      'Rules: 4 to 6 short lines. Start with one specific, true line based on what the company does. Offer one thing and ask one simple question. ' +
      'No links, no attachments, no invented facts or numbers, no exaggeration. Honest subject under 60 characters. Sign with the sender name. Do not add an unsubscribe line (added automatically).\n' +
      `Return JSON: {"subject_en": "...", "body_en": "..."${local ? `, "subject_local": "same email in language code ${local}", "body_local": "same email in language code ${local}"` : ''}}.`,
      { system: 'You write honest, concise B2B outreach emails. Answer with JSON only.', temperature: 0.5 }
    );
    if (!out.subject_en || !out.body_en) throw new Error('empty draft');
    return {
      subject_en: String(out.subject_en).slice(0, 140), body_en: String(out.body_en),
      subject_local: local && out.subject_local ? String(out.subject_local).slice(0, 160) : null,
      body_local: local && out.body_local ? String(out.body_local) : null,
      local_language: local && out.body_local ? local : null
    };
  } catch (_) {
    return template(profile, lead, category);
  }
}

module.exports = { generateDraft, template };
