"use strict";

const EMAIL = /[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+/;
const CONTACT_CHARS = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
const oneLine = (value) => typeof value === "string" ? value.replace(CONTACT_CHARS, " ").trim() : "";

function phoneLine(value) {
  const phone = oneLine(value);
  if (!phone || !/^[+\d\s().-]+$/.test(phone) || phone.replace(/\D/g, "").length < 6) return null;
  const compact = phone.replace(/[\s().-]/g, "");
  const intl = compact.match(/^(?:\+|00)([1-9]\d{6,14})$/)?.[1];
  return `WhatsApp / телефон: ${phone}${intl ? ` (https://wa.me/${intl})` : ""}`;
}

function telegramContactBlock(application) {
  // If the form belongs to a guardian, never fall back to the player's number
  // or email. Legacy submissions also carry is_minor and parent_contact.
  const guardian = application.is_minor || application.source?.applicant_type === "parent_guardian";
  let lines;
  if (guardian) {
    const contact = oneLine(application.parent_contact);
    if (!contact) return "";
    const email = contact.match(EMAIL)?.[0];
    const phone = (email ? contact.replace(email, "") : contact).replace(/^[\s,;|/]+|[\s,;|/]+$/g, "");
    lines = [email ? `Email родителя/представителя: ${email}` : null,
      phoneLine(phone) || (phone ? "Уточните контакт родителя/представителя в админке." : null)];
  } else {
    const email = oneLine(application.email);
    lines = [phoneLine(application.phone), email && email.match(EMAIL)?.[0] === email ? `Email: ${email}` : null];
  }
  return lines.filter(Boolean).join("\n");
}

module.exports = { telegramContactBlock };
