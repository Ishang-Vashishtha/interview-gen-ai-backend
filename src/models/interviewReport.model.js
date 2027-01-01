const mongoose = require("mongoose");

const answerEvaluationSchema = new mongoose.Schema(
  {
    score: {
      type: Number,
      min: 1,
      max: 10,
    },
    strengths: [
      {
        type: String,
      },
    ],
    missingPoints: [
      {
        type: String,
      },
    ],
    evaluatedAt: {
      type: Date,
    },
  },
  { _id: false },
);

const questionSchema = new mongoose.Schema(
  {
    question: {
      type: String,
      required: [true, "Question is required"],
    },
    intention: {
      type: String,
      required: [true, "Intention is required"],
    },
    answer: {
      type: String,
      required: [true, "Answer is required"],
    },
    originalAnswer: {
      type: String,
    },
    userAnswer: {
      type: String,
    },
    evaluation: answerEvaluationSchema,
    mappedToType: {
      type: String,
      enum: ["gap", "resume_claim", "jd_requirement"],
    },
    mappedReference: {
      type: String,
    },
  },
  { _id: false },
);

const scoreCriterionSchema = new mongoose.Schema(
  {
    score: {
      type: Number,
      min: 0,
      max: 100,
    },
    evidence: {
      type: String,
    },
  },
  { _id: false },
);

const skillGapsSchema = new mongoose.Schema(
  {
    skill: {
      type: String,
      required: [true, "Skill is required"],
    },
    severity: {
      type: String,
      enum: ["low", "medium", "high"],
      required: [true, "severity is required"],
    },
    jdQuote: {
      type: String,
    },
    resumeEvidence: {
      type: String,
    },
    howToBridge: {
      type: String,
    },
  },
  { _id: false },
);

const preparationPlanSchema = new mongoose.Schema(
  {
    day: {
      type: Number,
      required: [true, "Day is required"],
    },
    focus: {
      type: String,
      required: [true, "Focus is required"],
    },
    timeBudget: {
      type: String,
    },
    deliverable: {
      type: String,
    },
    tasks: [
      {
        type: String,
        required: [true, "Task is required"],
      },
    ],
    completedTasks: {
      type: [Number],
      default: [],
    },
  },
  { _id: false },
);

const coachMessageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ["user", "assistant"],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    contextLabel: {
      type: String,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const tailoredResumeSchema = new mongoose.Schema(
  {
    header: {
      fullName: { type: String, default: "" },
      phone: { type: String, default: "" },
      email: { type: String, default: "" },
      linkedin: { type: String, default: "" },
      github: { type: String, default: "" },
      portfolio: { type: String, default: "" },
    },
    summary: { type: String, default: "" },
    education: [
      {
        institution: String,
        location: String,
        degree: String,
        dates: String,
      },
    ],
    experience: [
      {
        title: String,
        company: String,
        location: String,
        dates: String,
        bullets: [String],
      },
    ],
    projects: [
      {
        name: String,
        techStack: String,
        dates: String,
        bullets: [String],
      },
    ],
    skillGroups: [
      {
        category: String,
        skills: [String],
      },
    ],
    certifications: [String],
    atsKeywordsMatched: [String],
    improvementsMade: [String],
    generatedAt: { type: Date },
  },
  { _id: false },
);

const interviewReportSchema = new mongoose.Schema(
  {
    jobDescription: {
      type: String,
      required: [true, "Job description is required"],
    },
    resume: {
      type: String,
    },
    selfDescription: {
      type: String,
    },
    matchScore: {
      required: true,
      type: Number,
      min: 0,
      max: 100,
    },
    scoreBreakdown: {
      skillsMatch: scoreCriterionSchema,
      experienceMatch: scoreCriterionSchema,
      projectRelevance: scoreCriterionSchema,
      domainFit: scoreCriterionSchema,
    },
    technicalQuestions: [questionSchema],
    behavioralQuestions: [questionSchema],
    skillGaps: [skillGapsSchema],
    preparationPlan: [preparationPlanSchema],
    coachMessages: {
      type: [coachMessageSchema],
      default: [],
    },
    tailoredResume: tailoredResumeSchema,
    isSampleSeed: {
      type: Boolean,
      default: false,
    },
    demoExpiresAt: {
      type: Date,
      default: undefined,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "users",
      required: [true, "User is required"],
    },
    title: {
      type: String,
      required: [true, "job title is required"],
    },
  },
  { timestamps: true },
);

interviewReportSchema.index(
  { demoExpiresAt: 1 },
  { expireAfterSeconds: 0, sparse: true },
);

const interviewReportModel = mongoose.model(
  "InterviewReport",
  interviewReportSchema,
);

module.exports = interviewReportModel;
