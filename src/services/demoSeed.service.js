const interviewReportModel = require("../models/interviewReport.model");
const { resume, jobDescription, selfDescription } = require("./temp");

const DEMO_SAMPLE_REPORT = {
  title: "Full Stack MERN Developer (Demo Sample)",
  jobDescription: jobDescription.trim(),
  resume: resume.trim(),
  selfDescription: selfDescription.trim(),
  matchScore: 82,
  isSampleSeed: true,
  scoreBreakdown: {
    skillsMatch: {
      score: 88,
      evidence:
        "Resume matches core MERN stack (JavaScript, React.js, Node.js, Express.js, MongoDB, JWT, Redis, Git); missing Docker and AWS.",
    },
    experienceMatch: {
      score: 85,
      evidence:
        "2 years as Software Developer at ABC Technologies fits the 1-3 years experience requirement.",
    },
    projectRelevance: {
      score: 80,
      evidence:
        "Built REST APIs with Express.js, responsive React apps, and MongoDB + Redis integrations in Agile teams.",
    },
    domainFit: {
      score: 76,
      evidence:
        "Strong web app foundation, though production containerization and cloud deployment experience are not evidenced.",
    },
  },
  technicalQuestions: [
    {
      question:
        "At ABC Technologies you integrated both MongoDB and Redis. How did you decide what data belongs in Redis versus MongoDB, and how do you prevent stale cache reads?",
      intention:
        "Evaluates practical architecture decisions around caching, TTLs, and cache invalidation based on your claimed experience.",
      answer:
        "Explain that MongoDB acts as the source of truth for persistent domain data while Redis handles high-read or short-lived state (sessions, rate limits, hot query responses). Discuss cache-aside reads with explicit TTLs and write-through/invalidation hooks on updates so stale data never lingers indefinitely.",
      mappedToType: "resume_claim",
      mappedReference: "ABC Technologies — MongoDB & Redis integration",
    },
    {
      question:
        "How do you design secure JWT authentication in an Express.js + React app so tokens cannot be easily stolen via XSS or abused after logout?",
      intention:
        "Tests real-world API security beyond basic token signing, aligned with the JD's JWT authentication requirement.",
      answer:
        "Store JWTs in httpOnly, Secure, SameSite cookies instead of localStorage to mitigate XSS theft, keep short expirations, verify signatures on protected routes, and maintain a Redis token blacklist (keyed with remaining TTL) to invalidate tokens immediately on logout.",
      mappedToType: "jd_requirement",
      mappedReference: "JWT authentication & REST APIs",
    },
    {
      question:
        "This role lists Docker as a plus, which isn't on your resume. How would you containerize a MERN backend + frontend for consistent local and production runs?",
      intention:
        "Probes how quickly you can bridge missing containerization fundamentals and reason about multi-service environments.",
      answer:
        "Describe writing a multi-stage Dockerfile (installing production dependencies, copying source/build artifacts), passing secrets via environment variables rather than baking .env files into images, and orchestrating Node, MongoDB, and Redis locally with Docker Compose.",
      mappedToType: "gap",
      mappedReference: "Docker containerization",
    },
    {
      question:
        "How do you optimize React rendering performance when a dashboard displays large lists or frequently updating state?",
      intention:
        "Assesses React state architecture, unnecessary re-render diagnosis, and frontend responsiveness.",
      answer:
        "Identify unnecessary parent re-renders using React DevTools Profiler, colocate state closer to leaf components, memoize expensive derived calculations or stable callbacks (useMemo/useCallback) only where measured, and debounce noisy inputs or virtualize long lists.",
      mappedToType: "jd_requirement",
      mappedReference: "React.js & responsive web development",
    },
    {
      question:
        "Explain how you structure Express.js error handling and input validation across REST endpoints so invalid payloads never crash the server.",
      intention:
        "Checks backend robustness, middleware design, and clean HTTP status conventions.",
      answer:
        "Use schema validation (e.g., Zod) at route/controller boundaries to reject malformed inputs early with 400 status codes, wrap async handlers cleanly, and route unexpected failures to a centralized Express error-handling middleware that logs internals without leaking stack traces.",
      mappedToType: "jd_requirement",
      mappedReference: "Node.js, Express.js & REST APIs",
    },
  ],
  behavioralQuestions: [
    {
      question:
        "Tell me about a time at ABC Technologies when you had to collaborate across frontend and backend tasks under an Agile sprint deadline. How did you align with your team?",
      intention:
        "Evaluates Agile collaboration, ownership, and communication around API contracts.",
      answer:
        "Use STAR: (Situation) Tight sprint delivery needing React UI + Express endpoints simultaneously. (Task) Ensure frontend wasn't blocked waiting on backend. (Action) Agreed on JSON request/response contracts upfront in standup, mocked payloads while building Express APIs, and reviewed PRs early. (Result) Delivered feature on schedule with zero integration rework.",
      mappedToType: "resume_claim",
      mappedReference: "Agile cross-functional collaboration",
    },
    {
      question:
        "Describe a challenging bug you encountered integrating MongoDB or Redis in production or staging. How did you isolate and fix it?",
      intention:
        "Looks for systematic debugging discipline and ownership under pressure.",
      answer:
        "Use STAR: Highlight reproducing the issue with logs/metrics, checking connection/TTL/query assumptions systematically rather than guessing, applying a targeted fix with regression checks, and documenting the takeaway for teammates.",
      mappedToType: "resume_claim",
      mappedReference: "Problem-solving with MongoDB & Redis",
    },
    {
      question:
        "This role values AWS and Docker experience you haven't used professionally yet. Tell me about a time you learned a new tool quickly to ship a deliverable.",
      intention:
        "Tests learning agility and whether you take structured initiative when facing skill gaps.",
      answer:
        "Use STAR: Pick a real learning curve from your 2 years or CS degree, emphasize building a small working prototype against official docs, validating edge cases, and applying it cleanly in the project.",
      mappedToType: "gap",
      mappedReference: "AWS & Docker ramp-up readiness",
    },
    {
      question:
        "How do you handle conflicting feedback during a code review when you believe your approach is cleaner?",
      intention:
        "Assesses humility, communication maturity, and team-first engineering judgment.",
      answer:
        "Use STAR: Focus on listening first to understand the reviewer's concern (readability, edge cases, performance), backing alternatives with objective trade-offs, and aligning quickly on the team's conventions.",
      mappedToType: "jd_requirement",
      mappedReference: "Git & collaborative engineering",
    },
  ],
  skillGaps: [
    {
      skill: "Docker",
      severity: "medium",
      jdQuote: "Experience with Redis, Docker, and AWS is a plus.",
      resumeEvidence:
        "Resume lists Node, Express, MongoDB, and Redis, with no containerization tools mentioned.",
      howToBridge:
        "Dockerize this MERN stack locally using a Dockerfile and docker-compose.yml so you can speak concretely from hands-on setup.",
    },
    {
      skill: "AWS Cloud Deployment",
      severity: "medium",
      jdQuote: "Experience with Redis, Docker, and AWS is a plus.",
      resumeEvidence:
        "No cloud infrastructure or AWS services (EC2, S3, IAM, CloudWatch) appear on the resume.",
      howToBridge:
        "Review core deployment patterns (EC2/ECS vs managed PaaS, S3 static/file storage, env secrets) and relate them to your existing hosting experience.",
    },
    {
      skill: "Automated Testing & CI",
      severity: "low",
      jdQuote:
        "Full Stack MERN Developer building scalable web applications.",
      resumeEvidence:
        "Resume highlights feature delivery and REST APIs without mentioning unit or integration tests.",
      howToBridge:
        "Prepare 1-2 examples of how you verify API edge cases and mention adding Supertest/Jest checks for critical auth and CRUD paths.",
    },
  ],
  preparationPlan: [
    {
      day: 1,
      focus: "MERN Core & REST API Deep Dive",
      timeBudget: "2 hours",
      deliverable: "API design & Express middleware checklist notes",
      tasks: [
        "Review Express.js middleware lifecycle, status codes, and centralized error handling.",
        "Practice explaining REST idempotency, pagination, and input validation.",
        "Write out 2 architecture talking points from your ABC Technologies API work.",
      ],
    },
    {
      day: 2,
      focus: "MongoDB & Redis Architecture",
      timeBudget: "2 hours",
      deliverable: "Caching & indexing cheat sheet",
      tasks: [
        "Review MongoDB compound indexes, aggregation basics, and schema modeling trade-offs.",
        "Document your cache-aside, TTL, and invalidation strategy for Redis.",
        "Answer Technical Q1 aloud using the My Answer practice box.",
      ],
    },
    {
      day: 3,
      focus: "React Performance & Responsive UI",
      timeBudget: "2 hours",
      deliverable: "React state & rendering optimization notes",
      tasks: [
        "Review React re-render triggers, key props, and memoization trade-offs.",
        "Practice explaining responsive CSS layouts and accessibility basics.",
        "Draft a concise answer for Technical Q4.",
      ],
    },
    {
      day: 4,
      focus: "JWT Security & Auth Flows",
      timeBudget: "1.5 hours",
      deliverable: "Auth security flow diagram (cookies + Redis blacklist)",
      tasks: [
        "Trace httpOnly cookie JWT auth vs localStorage and XSS/CSRF mitigations.",
        "Explain password hashing with bcrypt salts and token revocation on logout.",
        "Evaluate your answer to Technical Q2.",
      ],
    },
    {
      day: 5,
      focus: "Bridge Docker & AWS Gaps",
      timeBudget: "2.5 hours",
      deliverable: "Working Dockerfile + docker-compose.yml for a sample MERN app",
      tasks: [
        "Write a basic Node Dockerfile and multi-service docker-compose.yml.",
        "Review AWS fundamentals: S3 for uploads, EC2/ECS hosting, and env secrets.",
        "Practice framing your AWS/Docker learning plan cleanly for Technical Q3.",
      ],
    },
    {
      day: 6,
      focus: "Behavioral STAR Stories",
      timeBudget: "1.5 hours",
      deliverable: "4 polished STAR stories anchored to ABC Technologies",
      tasks: [
        "Write STAR drafts for Agile collaboration, debugging, and learning new tools.",
        "Use the Interview Coach drawer to tighten any story over 90 seconds.",
      ],
    },
    {
      day: 7,
      focus: "Full Timed Mock Review",
      timeBudget: "2 hours",
      deliverable: "Completed mock answers across top technical & behavioral prompts",
      tasks: [
        "Re-answer your lowest-scoring Technical and Behavioral questions without notes.",
        "Prepare 3 thoughtful questions to ask the hiring manager about team & stack.",
      ],
    },
  ],
};

const DEMO_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

async function ensureDemoSampleReport(demoUserId, demoExpiresAt = null) {
  const existing = await interviewReportModel.findOne({
    user: demoUserId,
    isSampleSeed: true,
  });

  if (existing) {
    return existing;
  }

  return interviewReportModel.create({
    ...DEMO_SAMPLE_REPORT,
    user: demoUserId,
    ...(demoExpiresAt ? { demoExpiresAt } : {}),
  });
}

module.exports = { ensureDemoSampleReport, DEMO_SESSION_TTL_MS };
