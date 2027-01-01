function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeLatex(value) {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([&%$#_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
}

function normalizeHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function stripProtocol(url) {
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");
}

function buildContactItems(header = {}) {
  const items = [];
  if (header.phone?.trim()) {
    items.push({
      type: "text",
      label: header.phone.trim(),
    });
  }
  if (header.email?.trim()) {
    const email = header.email.trim();
    items.push({
      type: "email",
      label: email,
      href: `mailto:${email}`,
    });
  }
  for (const key of ["linkedin", "github", "portfolio"]) {
    const href = normalizeHttpUrl(header[key]);
    if (href) {
      items.push({
        type: "link",
        label: stripProtocol(href),
        href,
      });
    }
  }
  return items;
}

/**
 * Populate Jake's Resume LaTeX template strictly from validated candidate data,
 * omitting any section or field not provided in the candidate's profile.
 */
function buildJakeLatexCode(data = {}) {
  const header = data.header || {};
  const fullName = header.fullName?.trim() || "Candidate Resume";
  const contacts = buildContactItems(header);

  const contactLatex = contacts
    .map((item) => {
      if (item.type === "text") {
        return escapeLatex(item.label);
      }
      return `\\href{${escapeLatex(item.href)}}{\\underline{${escapeLatex(item.label)}}}`;
    })
    .join(" $|$ \n    ");

  const sections = [];

  if (data.summary?.trim()) {
    sections.push(`%-----------SUMMARY-----------
\\section{Summary}
  \\begin{itemize}[leftmargin=0.15in, label={}]
    \\small{\\item{${escapeLatex(data.summary)}}}
  \\end{itemize}`);
  }

  const education = (data.education || []).filter(
    (edu) => edu.institution?.trim() || edu.degree?.trim(),
  );
  if (education.length > 0) {
    const eduItems = education
      .map(
        (edu) => `    \\resumeSubheading
      {${escapeLatex(edu.institution || "")}}{${escapeLatex(edu.location || "")}}
      {${escapeLatex(edu.degree || "")}}{${escapeLatex(edu.dates || "")}}`,
      )
      .join("\n");

    sections.push(`%-----------EDUCATION-----------
\\section{Education}
  \\resumeSubHeadingListStart
${eduItems}
  \\resumeSubHeadingListEnd`);
  }

  const experience = (data.experience || []).filter(
    (exp) => exp.title?.trim() || exp.company?.trim(),
  );
  if (experience.length > 0) {
    const expItems = experience
      .map((exp) => {
        const bullets = (exp.bullets || [])
          .filter((b) => b?.trim())
          .map((b) => `        \\resumeItem{${escapeLatex(b)}}`)
          .join("\n");

        const bulletBlock = bullets
          ? `\n      \\resumeItemListStart\n${bullets}\n      \\resumeItemListEnd`
          : "";

        return `    \\resumeSubheading
      {${escapeLatex(exp.title || "")}}{${escapeLatex(exp.dates || "")}}
      {${escapeLatex(exp.company || "")}}{${escapeLatex(exp.location || "")}}${bulletBlock}`;
      })
      .join("\n\n");

    sections.push(`%-----------EXPERIENCE-----------
\\section{Experience}
  \\resumeSubHeadingListStart
${expItems}
  \\resumeSubHeadingListEnd`);
  }

  const projects = (data.projects || []).filter((proj) => proj.name?.trim());
  if (projects.length > 0) {
    const projectItems = projects
      .map((proj) => {
        const headingLeft = proj.techStack?.trim()
          ? `\\textbf{${escapeLatex(proj.name)}} $|$ \\emph{${escapeLatex(proj.techStack)}}`
          : `\\textbf{${escapeLatex(proj.name)}}`;
        const bullets = (proj.bullets || [])
          .filter((b) => b?.trim())
          .map((b) => `          \\resumeItem{${escapeLatex(b)}}`)
          .join("\n");

        const bulletBlock = bullets
          ? `\n        \\resumeItemListStart\n${bullets}\n        \\resumeItemListEnd`
          : "";

        return `      \\resumeProjectHeading
          {${headingLeft}}{${escapeLatex(proj.dates || "")}}${bulletBlock}`;
      })
      .join("\n");

    sections.push(`%-----------PROJECTS-----------
\\section{Projects}
    \\resumeSubHeadingListStart
${projectItems}
    \\resumeSubHeadingListEnd`);
  }

  const skillGroups = (data.skillGroups || []).filter(
    (grp) => grp.category?.trim() && Array.isArray(grp.skills) && grp.skills.length > 0,
  );
  if (skillGroups.length > 0) {
    const skillLines = skillGroups
      .map(
        (grp) =>
          `     \\textbf{${escapeLatex(grp.category)}}{: ${grp.skills.map((s) => escapeLatex(s)).join(", ")}}`,
      )
      .join(" \\\\\n");

    sections.push(`%-----------TECHNICAL SKILLS-----------
\\section{Technical Skills}
 \\begin{itemize}[leftmargin=0.15in, label={}]
    \\small{\\item{
${skillLines}
    }}
 \\end{itemize}`);
  }

  const certifications = (data.certifications || []).filter((c) => c?.trim());
  if (certifications.length > 0) {
    const certItems = certifications
      .map((c) => `      \\resumeItem{${escapeLatex(c)}}`)
      .join("\n");
    sections.push(`%-----------CERTIFICATIONS-----------
\\section{Certifications}
    \\resumeItemListStart
${certItems}
    \\resumeItemListEnd`);
  }

  return `%-------------------------
% Resume in LaTeX (Jake's Resume Layout)
%------------------------

\\documentclass[letterpaper,11pt]{article}

\\usepackage{latexsym}
\\usepackage[empty]{fullpage}
\\usepackage{titlesec}
\\usepackage{marvosym}
\\usepackage[usenames,dvipsnames]{color}
\\usepackage{verbatim}
\\usepackage{enumitem}
\\usepackage[hidelinks]{hyperref}
\\usepackage{fancyhdr}
\\usepackage[english]{babel}
\\usepackage{tabularx}
\\input{glyphtounicode}

\\pagestyle{fancy}
\\fancyhf{}
\\fancyfoot{}
\\renewcommand{\\headrulewidth}{0pt}
\\renewcommand{\\footrulewidth}{0pt}

\\addtolength{\\oddsidemargin}{-0.5in}
\\addtolength{\\evensidemargin}{-0.5in}
\\addtolength{\\textwidth}{1in}
\\addtolength{\\topmargin}{-.5in}
\\addtolength{\\textheight}{1.0in}

\\urlstyle{same}

\\raggedbottom
\\raggedright
\\setlength{\\tabcolsep}{0in}

\\titleformat{\\section}{
  \\vspace{-4pt}\\scshape\\raggedright\\large
}{}{0em}{}[\\color{black}\\titlerule \\vspace{-5pt}]

\\pdfgentounicode=1

\\newcommand{\\resumeItem}[1]{
  \\item\\small{
    {#1 \\vspace{-2pt}}
  }
}

\\newcommand{\\resumeSubheading}[4]{
  \\vspace{-2pt}\\item
    \\begin{tabular*}{0.97\\textwidth}[t]{l@{\\extracolsep{\\fill}}r}
      \\textbf{#1} & #2 \\\\
      \\textit{\\small#3} & \\textit{\\small #4} \\\\
    \\end{tabular*}\\vspace{-7pt}
}

\\newcommand{\\resumeProjectHeading}[2]{
    \\item
    \\begin{tabular*}{0.97\\textwidth}{l@{\\extracolsep{\\fill}}r}
      \\small#1 & #2 \\\\
    \\end{tabular*}\\vspace{-7pt}
}

\\newcommand{\\resumeSubHeadingListStart}{\\begin{itemize}[leftmargin=0.15in, label={}]}
\\newcommand{\\resumeSubHeadingListEnd}{\\end{itemize}}
\\newcommand{\\resumeItemListStart}{\\begin{itemize}}
\\newcommand{\\resumeItemListEnd}{\\end{itemize}\\vspace{-5pt}}

\\begin{document}

\\begin{center}
    \\textbf{\\Huge \\scshape ${escapeLatex(fullName)}} \\\\ \\vspace{1pt}
${contactLatex ? `    \\small ${contactLatex}` : ""}
\\end{center}

${sections.join("\n\n")}

\\end{document}
`;
}

/**
 * Render a deterministic, ATS-friendly HTML/CSS replica of Jake's Resume
 * for Puppeteer PDF conversion and visual consistency.
 */
function buildJakeResumeHtml(data = {}) {
  const header = data.header || {};
  const fullName = header.fullName?.trim() || "Candidate Resume";
  const contacts = buildContactItems(header);

  const contactHtml = contacts
    .map((item) => {
      if (item.type === "text") {
        return `<span>${escapeHtml(item.label)}</span>`;
      }
      return `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`;
    })
    .join(`<span class="sep"> | </span>`);

  const summaryHtml = data.summary?.trim()
    ? `<section class="section">
        <h2>Summary</h2>
        <p class="summary-text">${escapeHtml(data.summary)}</p>
      </section>`
    : "";

  const education = (data.education || []).filter(
    (edu) => edu.institution?.trim() || edu.degree?.trim(),
  );
  const educationHtml =
    education.length > 0
      ? `<section class="section">
          <h2>Education</h2>
          ${education
            .map(
              (edu) => `<div class="entry">
                <div class="row row-primary">
                  <span class="bold">${escapeHtml(edu.institution || "")}</span>
                  <span>${escapeHtml(edu.location || "")}</span>
                </div>
                <div class="row row-secondary">
                  <span class="italic">${escapeHtml(edu.degree || "")}</span>
                  <span class="italic">${escapeHtml(edu.dates || "")}</span>
                </div>
              </div>`,
            )
            .join("")}
        </section>`
      : "";

  const experience = (data.experience || []).filter(
    (exp) => exp.title?.trim() || exp.company?.trim(),
  );
  const experienceHtml =
    experience.length > 0
      ? `<section class="section">
          <h2>Experience</h2>
          ${experience
            .map((exp) => {
              const bullets = (exp.bullets || []).filter((b) => b?.trim());
              return `<div class="entry">
                <div class="row row-primary">
                  <span class="bold">${escapeHtml(exp.title || "")}</span>
                  <span>${escapeHtml(exp.dates || "")}</span>
                </div>
                <div class="row row-secondary">
                  <span class="italic">${escapeHtml(exp.company || "")}</span>
                  <span class="italic">${escapeHtml(exp.location || "")}</span>
                </div>
                ${
                  bullets.length > 0
                    ? `<ul class="bullets">${bullets
                        .map((b) => `<li>${escapeHtml(b)}</li>`)
                        .join("")}</ul>`
                    : ""
                }
              </div>`;
            })
            .join("")}
        </section>`
      : "";

  const projects = (data.projects || []).filter((proj) => proj.name?.trim());
  const projectsHtml =
    projects.length > 0
      ? `<section class="section">
          <h2>Projects</h2>
          ${projects
            .map((proj) => {
              const bullets = (proj.bullets || []).filter((b) => b?.trim());
              return `<div class="entry">
                <div class="row row-project">
                  <span><strong class="bold">${escapeHtml(proj.name)}</strong>${
                    proj.techStack?.trim()
                      ? ` <span class="sep">|</span> <span class="italic">${escapeHtml(proj.techStack)}</span>`
                      : ""
                  }</span>
                  <span>${escapeHtml(proj.dates || "")}</span>
                </div>
                ${
                  bullets.length > 0
                    ? `<ul class="bullets">${bullets
                        .map((b) => `<li>${escapeHtml(b)}</li>`)
                        .join("")}</ul>`
                    : ""
                }
              </div>`;
            })
            .join("")}
        </section>`
      : "";

  const skillGroups = (data.skillGroups || []).filter(
    (grp) => grp.category?.trim() && Array.isArray(grp.skills) && grp.skills.length > 0,
  );
  const skillsHtml =
    skillGroups.length > 0
      ? `<section class="section">
          <h2>Technical Skills</h2>
          <div class="skills-block">
            ${skillGroups
              .map(
                (grp) =>
                  `<div><strong class="bold">${escapeHtml(grp.category)}:</strong> ${escapeHtml(grp.skills.join(", "))}</div>`,
              )
              .join("")}
          </div>
        </section>`
      : "";

  const certifications = (data.certifications || []).filter((c) => c?.trim());
  const certsHtml =
    certifications.length > 0
      ? `<section class="section">
          <h2>Certifications</h2>
          <ul class="bullets">
            ${certifications.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
          </ul>
        </section>`
      : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      color: #000000;
      background: #ffffff;
      font-family: "Times New Roman", Georgia, serif;
      font-size: 10.5pt;
      line-height: 1.28;
    }
    .header {
      text-align: center;
      margin-bottom: 8pt;
    }
    .header h1 {
      margin: 0 0 3pt;
      font-size: 21pt;
      font-weight: 700;
      font-variant: small-caps;
      letter-spacing: 0.4pt;
    }
    .contacts {
      font-size: 9.5pt;
    }
    .contacts a {
      color: #000000;
      text-decoration: underline;
    }
    .sep {
      margin: 0 2pt;
    }
    .section {
      margin-top: 7pt;
    }
    .section h2 {
      margin: 0 0 4pt;
      padding-bottom: 1.5pt;
      border-bottom: 0.8pt solid #000000;
      font-size: 11.5pt;
      font-weight: 600;
      font-variant: small-caps;
      letter-spacing: 0.4pt;
    }
    .entry {
      margin-left: 8pt;
      margin-bottom: 5pt;
      page-break-inside: avoid;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12pt;
    }
    .row-primary {
      font-size: 10.5pt;
    }
    .row-secondary {
      font-size: 9.5pt;
    }
    .row-project {
      font-size: 9.8pt;
    }
    .bold {
      font-weight: 700;
    }
    .italic {
      font-style: italic;
    }
    .bullets {
      margin: 2pt 0 2pt 16pt;
      padding: 0;
    }
    .bullets li {
      font-size: 9.5pt;
      margin-bottom: 1.5pt;
      line-height: 1.26;
    }
    .summary-text,
    .skills-block {
      margin: 2pt 0 0 8pt;
      font-size: 9.5pt;
      line-height: 1.32;
    }
  </style>
</head>
<body>
  <header class="header">
    <h1>${escapeHtml(fullName)}</h1>
    ${contactHtml ? `<div class="contacts">${contactHtml}</div>` : ""}
  </header>
  ${summaryHtml}
  ${educationHtml}
  ${experienceHtml}
  ${projectsHtml}
  ${skillsHtml}
  ${certsHtml}
</body>
</html>`;
}

module.exports = {
  escapeLatex,
  buildJakeLatexCode,
  buildJakeResumeHtml,
};
