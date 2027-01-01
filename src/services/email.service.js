function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildOtpEmailHtml({ username, otp }) {
  const safeUsername = escapeHtml(username);
  return `
    <div style="font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0d1117; color: #e6edf3; border-radius: 12px; border: 1px solid #2a3348;">
      <h2 style="margin: 0 0 12px; color: #ffffff;">Verify your email address</h2>
      <p style="margin: 0 0 16px; color: #9da7b3; line-height: 1.5;">
        Hi ${safeUsername}, enter the 6-digit verification code below to finish creating your Interview Master account:
      </p>
      <div style="margin: 20px 0; padding: 16px; text-align: center; background: #161b22; border: 1px solid #2a3348; border-radius: 8px; font-size: 28px; font-weight: 700; letter-spacing: 8px; color: #ff2d78;">
        ${otp}
      </div>
      <p style="margin: 0; font-size: 13px; color: #7d8590; line-height: 1.5;">
        This code expires in 10 minutes. If you did not request this signup, you can safely ignore this email.
      </p>
    </div>
  `.trim();
}

async function sendViaBrevo({ to, subject, html, text }) {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  const fromName = process.env.EMAIL_FROM_NAME?.trim() || "Interview Master";

  if (!fromEmail) {
    throw new Error("EMAIL_FROM environment variable is not configured.");
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender: { name: fromName, email: fromEmail },
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Brevo API error (${response.status}): ${details}`);
  }
}

async function sendViaResend({ to, subject, html, text }) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  const fromName = process.env.EMAIL_FROM_NAME?.trim() || "Interview Master";

  if (!fromEmail) {
    throw new Error("EMAIL_FROM environment variable is not configured.");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${fromName} <${fromEmail}>`,
      to: [to],
      subject,
      html,
      text,
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Resend API error (${response.status}): ${details}`);
  }
}

/**
 * Send a 6-digit registration OTP email using Brevo or Resend HTTPS APIs.
 */
async function sendRegistrationOtpEmail({ to, username, otp }) {
  const subject = `${otp} is your Interview Master verification code`;
  const html = buildOtpEmailHtml({ username, otp });
  const text = `Hi ${username}, your Interview Master verification code is ${otp}. It expires in 10 minutes.`;

  if (process.env.BREVO_API_KEY?.trim()) {
    await sendViaBrevo({ to, subject, html, text });
    return;
  }

  if (process.env.RESEND_API_KEY?.trim()) {
    await sendViaResend({ to, subject, html, text });
    return;
  }

  const isProd =
    process.env.NODE_ENV === "production" || process.env.RENDER === "true";
  if (!isProd) {
    console.log(`[DEV EMAIL OTP] To: ${to} | Username: ${username} | OTP: ${otp}`);
    return;
  }

  throw new Error(
    "Email service is not configured (set BREVO_API_KEY or RESEND_API_KEY and EMAIL_FROM).",
  );
}

module.exports = { sendRegistrationOtpEmail };
