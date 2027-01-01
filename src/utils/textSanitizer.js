const MAX_JOB_DESCRIPTION_CHARS = 5000;
const MAX_SELF_DESCRIPTION_CHARS = 2500;
const MAX_RESUME_TEXT_CHARS = 25000;
const MAX_RESUME_PAGES = 10;
const MAX_USER_ANSWER_CHARS = 2000;
const MAX_COACH_MESSAGE_CHARS = 1000;
const MAX_RESUME_REVISION_CHARS = 500;

const INVISIBLE_UNICODE_REGEX =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Normalize line endings and strip invisible/control characters from untrusted text.
 */
function sanitizeText(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .replace(INVISIBLE_UNICODE_REGEX, "")
    .replace(CONTROL_CHARS_REGEX, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Sanitize text and enforce a strict character cap.
 */
function sanitizeWithLimit(value, maxChars, fieldLabel) {
  const text = sanitizeText(value);
  if (text.length > maxChars) {
    return {
      text,
      error: `${fieldLabel} must be ${maxChars} characters or fewer (received ${text.length}).`,
    };
  }
  return { text, error: null };
}

/**
 * Strip potentially dangerous tags/handlers from AI-generated HTML before PDF rendering.
 */
function sanitizeResumeHtml(html) {
  if (typeof html !== "string") {
    return "";
  }

  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<(object|embed|base|meta)[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

module.exports = {
  MAX_JOB_DESCRIPTION_CHARS,
  MAX_SELF_DESCRIPTION_CHARS,
  MAX_RESUME_TEXT_CHARS,
  MAX_RESUME_PAGES,
  MAX_USER_ANSWER_CHARS,
  MAX_COACH_MESSAGE_CHARS,
  MAX_RESUME_REVISION_CHARS,
  sanitizeText,
  sanitizeWithLimit,
  sanitizeResumeHtml,
};
