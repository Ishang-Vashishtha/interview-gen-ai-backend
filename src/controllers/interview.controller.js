const mongoose = require("mongoose");
const pdfParse = require("pdf-parse");
const {
  generateInterviewReport,
  generateTailoredResumeData,
  generateResumePdf,
  evaluateCandidateAnswer,
  generateCoachReplyStream,
  generateCoachSuggestions,
} = require("../services/ai.service");
const { buildJakeLatexCode } = require("../utils/resumeTemplate");
const interviewReportModel = require("../models/interviewReport.model");
const {
  resume: sampleResumeText,
  jobDescription: sampleJobDescription,
  selfDescription: sampleSelfDescription,
} = require("../services/temp");
const {
  MAX_JOB_DESCRIPTION_CHARS,
  MAX_SELF_DESCRIPTION_CHARS,
  MAX_RESUME_TEXT_CHARS,
  MAX_RESUME_PAGES,
  MAX_USER_ANSWER_CHARS,
  MAX_COACH_MESSAGE_CHARS,
  MAX_RESUME_REVISION_CHARS,
  sanitizeText,
  sanitizeWithLimit,
} = require("../utils/textSanitizer");
const {
  checkReportGenerationRateLimit,
  checkCachedResumeRateLimit,
} = require("../middlewares/rateLimit.middleware");
const { DEMO_SESSION_TTL_MS } = require("../services/demoSeed.service");

/**
 * @description Controller to generate interview report based on user self description, resume and job description.
 */
async function generateInterviewReportController(req, res) {
  try {
    const { text: jobDescription, error: jdError } = sanitizeWithLimit(
      req.body.jobDescription,
      MAX_JOB_DESCRIPTION_CHARS,
      "Job description",
    );
    if (jdError) {
      return res.status(400).json({ message: jdError });
    }

    const { text: selfDescription, error: sdError } = sanitizeWithLimit(
      req.body.selfDescription,
      MAX_SELF_DESCRIPTION_CHARS,
      "Self-description",
    );
    if (sdError) {
      return res.status(400).json({ message: sdError });
    }

    if (!jobDescription) {
      return res.status(400).json({
        message: "Job description is required.",
      });
    }

    if (!req.file && !selfDescription) {
      return res.status(400).json({
        message: "Please upload a resume PDF or provide a self-description.",
      });
    }

    let resumeText = "";
    if (req.file) {
      let parser = null;
      try {
        parser = new pdfParse.PDFParse(Uint8Array.from(req.file.buffer));
        const info = await parser.getInfo();
        const totalPages = info?.total ?? 0;

        if (totalPages > MAX_RESUME_PAGES) {
          return res.status(400).json({
            message: `Resume PDF must be ${MAX_RESUME_PAGES} pages or fewer (uploaded ${totalPages} pages).`,
          });
        }

        const resumeContent = await parser.getText();
        const contentPages = resumeContent?.total ?? totalPages;
        if (contentPages > MAX_RESUME_PAGES) {
          return res.status(400).json({
            message: `Resume PDF must be ${MAX_RESUME_PAGES} pages or fewer.`,
          });
        }

        resumeText = sanitizeText(resumeContent?.text || "");
        if (resumeText.length > MAX_RESUME_TEXT_CHARS) {
          resumeText = resumeText.slice(0, MAX_RESUME_TEXT_CHARS).trim();
        }
      } catch (parseError) {
        console.error("Failed to parse resume PDF:", parseError);
        return res.status(400).json({
          message:
            "Could not extract text from the uploaded PDF. Please try another PDF or provide a self-description.",
        });
      } finally {
        if (parser?.destroy) {
          await parser.destroy().catch(() => {});
        }
      }

      if (!resumeText && !selfDescription) {
        return res.status(400).json({
          message:
            "No readable text found in the PDF. Please upload a text-based PDF or enter a self-description.",
        });
      }
    }

    const interviewReportByAI = await generateInterviewReport({
      resume: resumeText,
      selfDescription,
      jobDescription,
    });

    const interviewReport = await interviewReportModel.create({
      user: req.user.id,
      resume: resumeText,
      selfDescription,
      jobDescription,
      ...interviewReportByAI,
      ...(req.user?.isDemo
        ? { demoExpiresAt: new Date(Date.now() + DEMO_SESSION_TTL_MS) }
        : {}),
    });

    return res.status(201).json({
      message: "Interview Report generated successfully",
      interviewReport,
    });
  } catch (error) {
    console.error("Error generating interview report:", error);
    const errPayload = getAiErrorPayload(
      error,
      "Report generation failed. Try again.",
    );
    return res.status(errPayload.status).json({
      message: errPayload.message,
    });
  }
}

/**
 * @description Controller to get interview report by interviewId.
 */
async function getInterviewReportByIdController(req, res) {
  try {
    const { interviewId } = req.params;

    if (!mongoose.isValidObjectId(interviewId)) {
      return res.status(400).json({
        message: "Invalid interview report ID.",
      });
    }

    const interviewReport = await interviewReportModel.findOne({
      _id: interviewId,
      user: req.user.id,
    });

    if (!interviewReport) {
      return res.status(404).json({
        message: "Interview report not found.",
      });
    }

    return res.status(200).json({
      message: "Interview report fetched successfully.",
      interviewReport,
    });
  } catch (error) {
    console.error("Error fetching interview report:", error);
    return res.status(500).json({
      message: "Failed to fetch interview report.",
    });
  }
}

/**
 * @description Controller to delete an interview report (including stored resume/self-description) by interviewId.
 */
async function deleteInterviewReportController(req, res) {
  try {
    const { interviewId } = req.params;

    if (!mongoose.isValidObjectId(interviewId)) {
      return res.status(400).json({
        message: "Invalid interview report ID.",
      });
    }

    const existingReport = await interviewReportModel
      .findOne({
        _id: interviewId,
        user: req.user.id,
      })
      .select("isSampleSeed");

    if (!existingReport) {
      return res.status(404).json({
        message: "Interview report not found.",
      });
    }

    if (req.user?.isDemo && existingReport.isSampleSeed) {
      return res.status(403).json({
        message:
          "The seeded sample report cannot be deleted in Demo Mode. You can delete custom reports you create.",
      });
    }

    await interviewReportModel.deleteOne({
      _id: interviewId,
      user: req.user.id,
    });

    return res.status(200).json({
      message: "Interview report and stored resume data deleted successfully.",
      deletedId: interviewId,
    });
  } catch (error) {
    console.error("Error deleting interview report:", error);
    return res.status(500).json({
      message: "Failed to delete interview report.",
    });
  }
}

/**
 * @description Controller to get all interview reports of logged in user.
 */
async function getAllInterviewReportsController(req, res) {
  try {
    const interviewReports = await interviewReportModel
      .find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .select(
        "-resume -selfDescription -jobDescription -__v -technicalQuestions -behavioralQuestions -skillGaps -preparationPlan -scoreBreakdown -tailoredResume -coachMessages",
      );

    return res.status(200).json({
      message: "Interview reports fetched successfully.",
      interviewReports,
    });
  } catch (error) {
    console.error("Error fetching all interview reports:", error);
    return res.status(500).json({
      message: "Failed to fetch interview reports.",
    });
  }
}

function getAiErrorPayload(error, fallbackMessage) {
  const raw = [
    error?.message,
    typeof error?.details === "string"
      ? error.details
      : error?.details
        ? JSON.stringify(error.details)
        : "",
  ]
    .filter(Boolean)
    .join(" ");
  const status = Number(error?.status || error?.statusCode || 0);

  const isPerMinuteQuota =
    /PerMinute|RequestsPerMinute|TokensPerMinute|RPM|TPM/i.test(raw) &&
    !/PerDay|RequestsPerDay|RPD/i.test(raw);
  const retryMatch =
    raw.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)s/i) ||
    raw.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  const retrySeconds = retryMatch ? Number(retryMatch[1]) : null;
  const isShortCooldown =
    isPerMinuteQuota || (retrySeconds !== null && retrySeconds <= 120);

  if (
    status === 503 ||
    /UNAVAILABLE|overloaded|high demand|model is overloaded/i.test(raw) ||
    isShortCooldown
  ) {
    return {
      status: status === 503 ? 503 : 429,
      message: "Coach is busy.",
    };
  }

  if (
    status === 429 ||
    /429|quota|RESOURCE_EXHAUSTED|PerDay|RequestsPerDay|RPD|rate.?limit/i.test(
      raw,
    )
  ) {
    return {
      status: 429,
      message: "Coach is resting now, try again.",
    };
  }

  return { status: 502, message: fallbackMessage };
}

function hasCachedTailoredResume(tailoredResume) {
  if (!tailoredResume) return false;
  return Boolean(
    tailoredResume.header?.fullName ||
      tailoredResume.summary ||
      tailoredResume.education?.length ||
      tailoredResume.experience?.length ||
      tailoredResume.projects?.length ||
      tailoredResume.skillGroups?.length ||
      tailoredResume.certifications?.length,
  );
}

/**
 * @description Controller to generate or return cached structured tailored resume + Jake's LaTeX code.
 */
async function generateTailoredResumeController(req, res) {
  try {
    if (req.user?.isDemo) {
      return res.status(403).json({
        message:
          "Tailored Resume & PDF export require a free verified account.",
      });
    }

    const { interviewId } = req.params;
    if (!mongoose.isValidObjectId(interviewId)) {
      return res.status(400).json({ message: "Invalid interview report ID." });
    }

    const interviewReport = await interviewReportModel.findOne({
      _id: interviewId,
      user: req.user.id,
    });

    if (!interviewReport) {
      return res.status(404).json({ message: "Interview report not found." });
    }

    const regenerate = Boolean(req.body?.regenerate);
    const { text: changeInstructions, error: revisionError } =
      sanitizeWithLimit(
        req.body?.changeInstructions,
        MAX_RESUME_REVISION_CHARS,
        "Change instructions",
      );
    if (revisionError) {
      return res.status(400).json({ message: revisionError });
    }

    let tailoredResume = interviewReport.tailoredResume;
    const isCached = hasCachedTailoredResume(tailoredResume);

    if (regenerate || !isCached) {
      const allowed = await checkReportGenerationRateLimit(req, res);
      if (!allowed) {
        return undefined;
      }

      const currentPlain = isCached
        ? typeof tailoredResume.toObject === "function"
          ? tailoredResume.toObject()
          : tailoredResume
        : null;

      const generated = await generateTailoredResumeData({
        resume: interviewReport.resume,
        jobDescription: interviewReport.jobDescription,
        selfDescription: interviewReport.selfDescription,
        currentTailoredResume: currentPlain,
        changeInstructions: regenerate ? changeInstructions : "",
      });

      interviewReport.tailoredResume = {
        ...generated,
        generatedAt: new Date(),
      };
      await interviewReport.save();
      tailoredResume = interviewReport.tailoredResume;
    } else {
      const allowed = await checkCachedResumeRateLimit(req, res);
      if (!allowed) {
        return undefined;
      }
    }

    const plainData =
      typeof tailoredResume.toObject === "function"
        ? tailoredResume.toObject()
        : tailoredResume;

    return res.status(200).json({
      message: "Tailored resume ready.",
      tailoredResume: plainData,
      latexCode: buildJakeLatexCode(plainData),
    });
  } catch (error) {
    console.error("Error generating tailored resume:", error);
    const errPayload = getAiErrorPayload(
      error,
      "Resume generation failed. Try again.",
    );
    return res.status(errPayload.status).json({
      message: errPayload.message,
    });
  }
}

/**
 * @description Controller to generate resume PDF based on user self description, resume content and job description.
 */
async function generateResumePdfController(req, res) {
  try {
    if (req.user?.isDemo) {
      return res.status(403).json({
        message:
          "PDF resume export is disabled in Demo Mode. Register a free account to download tailored PDFs.",
      });
    }

    const { interviewReportId } = req.params;

    if (!mongoose.isValidObjectId(interviewReportId)) {
      return res.status(400).json({
        message: "Invalid interview report ID.",
      });
    }

    const interviewReport = await interviewReportModel.findOne({
      _id: interviewReportId,
      user: req.user.id,
    });

    if (!interviewReport) {
      return res.status(404).json({
        message: "Interview report not found.",
      });
    }

    const { resume, jobDescription, selfDescription } = interviewReport;
    const isCached = hasCachedTailoredResume(interviewReport.tailoredResume);
    const allowed = isCached
      ? await checkCachedResumeRateLimit(req, res)
      : await checkReportGenerationRateLimit(req, res);
    if (!allowed) {
      return undefined;
    }
    const cachedPlain = isCached
      ? typeof interviewReport.tailoredResume.toObject === "function"
        ? interviewReport.tailoredResume.toObject()
        : interviewReport.tailoredResume
      : null;

    const { pdfBuffer, tailoredResume } = await generateResumePdf({
      tailoredResume: cachedPlain,
      resume,
      jobDescription,
      selfDescription,
    });

    if (!isCached && tailoredResume) {
      interviewReport.tailoredResume = {
        ...tailoredResume,
        generatedAt: new Date(),
      };
      await interviewReport.save();
    }

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename=resume_${interviewReportId}.pdf`,
    });

    return res.send(pdfBuffer);
  } catch (error) {
    console.error("Error generating resume PDF:", error);
    const errPayload = getAiErrorPayload(
      error,
      "PDF generation failed. Try again.",
    );
    return res.status(errPayload.status).json({
      message: errPayload.message,
    });
  }
}

/**
 * @description Controller to evaluate a user's practice answer and update the question's tailored model answer.
 */
async function evaluateAnswerController(req, res) {
  try {
    const { interviewId } = req.params;
    if (!mongoose.isValidObjectId(interviewId)) {
      return res.status(400).json({ message: "Invalid interview report ID." });
    }

    const { questionType, questionIndex } = req.body;
    if (questionType !== "technical" && questionType !== "behavioral") {
      return res
        .status(400)
        .json({ message: "questionType must be 'technical' or 'behavioral'." });
    }

    if (!Number.isInteger(questionIndex) || questionIndex < 0) {
      return res.status(400).json({ message: "Invalid questionIndex." });
    }

    const { text: userAnswer, error: answerError } = sanitizeWithLimit(
      req.body.userAnswer,
      MAX_USER_ANSWER_CHARS,
      "Your answer",
    );
    if (answerError) {
      return res.status(400).json({ message: answerError });
    }
    if (!userAnswer) {
      return res
        .status(400)
        .json({ message: "Please write an answer before evaluating." });
    }

    const interviewReport = await interviewReportModel.findOne({
      _id: interviewId,
      user: req.user.id,
    });

    if (!interviewReport) {
      return res.status(404).json({ message: "Interview report not found." });
    }

    const listKey =
      questionType === "technical"
        ? "technicalQuestions"
        : "behavioralQuestions";
    const questionItem = interviewReport[listKey]?.[questionIndex];

    if (!questionItem) {
      return res.status(404).json({ message: "Question not found." });
    }

    const baselineAnswer = questionItem.originalAnswer || questionItem.answer;

    const evaluation = await evaluateCandidateAnswer({
      resume: interviewReport.resume,
      selfDescription: interviewReport.selfDescription,
      jobDescription: interviewReport.jobDescription,
      question: questionItem.question,
      intention: questionItem.intention,
      baselineAnswer,
      userAnswer,
    });

    if (!questionItem.originalAnswer) {
      questionItem.originalAnswer = questionItem.answer;
    }
    questionItem.userAnswer = userAnswer;
    questionItem.answer = evaluation.improvedAnswer;
    questionItem.evaluation = {
      score: evaluation.score,
      strengths: evaluation.strengths,
      missingPoints: evaluation.missingPoints,
      evaluatedAt: new Date(),
    };

    await interviewReport.save();

    return res.status(200).json({
      message: "Answer evaluated and model answer updated.",
      questionType,
      questionIndex,
      updatedQuestion: questionItem,
    });
  } catch (error) {
    console.error("Error evaluating candidate answer:", error);
    const errPayload = getAiErrorPayload(
      error,
      "Answer evaluation failed. Try again.",
    );
    return res.status(errPayload.status).json({
      message: errPayload.message,
    });
  }
}

/**
 * @description Controller to toggle completion status for a roadmap task.
 */
async function updateRoadmapProgressController(req, res) {
  try {
    const { interviewId } = req.params;
    if (!mongoose.isValidObjectId(interviewId)) {
      return res.status(400).json({ message: "Invalid interview report ID." });
    }

    const { day, taskIndex, completed } = req.body;
    if (!Number.isInteger(day) || !Number.isInteger(taskIndex) || taskIndex < 0) {
      return res
        .status(400)
        .json({ message: "Valid integer day and taskIndex are required." });
    }
    if (typeof completed !== "boolean") {
      return res
        .status(400)
        .json({ message: "completed must be a boolean." });
    }

    const interviewReport = await interviewReportModel
      .findOne({
        _id: interviewId,
        user: req.user.id,
      })
      .select("preparationPlan");

    if (!interviewReport) {
      return res.status(404).json({ message: "Interview report not found." });
    }

    const dayEntry = (interviewReport.preparationPlan || []).find(
      (item) => item.day === day,
    );
    if (!dayEntry) {
      return res.status(404).json({ message: "Roadmap day not found." });
    }
    if (taskIndex >= (dayEntry.tasks || []).length) {
      return res.status(400).json({ message: "Task index out of range." });
    }

    const updateOperator = completed
      ? { $addToSet: { "preparationPlan.$.completedTasks": taskIndex } }
      : { $pull: { "preparationPlan.$.completedTasks": taskIndex } };

    const updatedReport = await interviewReportModel.findOneAndUpdate(
      {
        _id: interviewId,
        user: req.user.id,
        "preparationPlan.day": day,
      },
      updateOperator,
      { new: true },
    );

    return res.status(200).json({
      message: "Roadmap progress updated.",
      preparationPlan: updatedReport.preparationPlan,
    });
  } catch (error) {
    console.error("Error updating roadmap progress:", error);
    return res
      .status(500)
      .json({ message: "Failed to update roadmap progress." });
  }
}

/**
 * @description Controller to handle follow-up coach questions with pinned or inferred context.
 */
async function streamCoachController(req, res) {
  const sendSseEvent = (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const { interviewId } = req.params;
    if (!mongoose.isValidObjectId(interviewId)) {
      return res.status(400).json({ message: "Invalid interview report ID." });
    }

    const { text: message, error: msgError } = sanitizeWithLimit(
      req.body.message,
      MAX_COACH_MESSAGE_CHARS,
      "Coach message",
    );
    if (msgError) {
      return res.status(400).json({ message: msgError });
    }
    if (!message) {
      return res
        .status(400)
        .json({ message: "Please enter a question for the coach." });
    }

    const activeSection = ["technical", "behavioral", "roadmap"].includes(
      req.body.activeSection,
    )
      ? req.body.activeSection
      : "technical";

    const rawPinned = req.body.pinnedItem;
    const pinnedItem =
      rawPinned &&
      ["technical", "behavioral", "roadmap"].includes(rawPinned.type) &&
      Number.isInteger(rawPinned.index) &&
      rawPinned.index >= 0
        ? { type: rawPinned.type, index: rawPinned.index }
        : null;

    const interviewReport = await interviewReportModel.findOne({
      _id: interviewId,
      user: req.user.id,
    });

    if (!interviewReport) {
      return res.status(404).json({ message: "Interview report not found." });
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const streamResult = await generateCoachReplyStream({
      report: interviewReport,
      activeSection,
      pinnedItem,
      message,
      onDelta: (textChunk) => {
        sendSseEvent("delta", { text: textChunk });
      },
    });

    const userMsgEntry = {
      role: "user",
      content: message,
      contextLabel: streamResult.contextLabel,
      createdAt: new Date(),
    };
    const assistantMsgEntry = {
      role: "assistant",
      content: streamResult.reply,
      contextLabel: streamResult.contextLabel,
      createdAt: new Date(),
    };

    const updatedReport = await interviewReportModel.findOneAndUpdate(
      { _id: interviewId, user: req.user.id },
      {
        $push: {
          coachMessages: {
            $each: [userMsgEntry, assistantMsgEntry],
            $slice: -20,
          },
        },
      },
      { new: true },
    );

    const suggestedPrompts = await generateCoachSuggestions({
      contextLabel: streamResult.contextLabel,
      userMessage: message,
      reply: streamResult.reply,
    });

    sendSseEvent("done", {
      reply: streamResult.reply,
      contextLabel: streamResult.contextLabel,
      suggestedPrompts,
      coachMessages: updatedReport?.coachMessages || [],
    });
    return res.end();
  } catch (error) {
    console.error("Error streaming coach reply:", error);
    const errPayload = getAiErrorPayload(
      error,
      "Coach unavailable. Try again.",
    );
    if (res.headersSent) {
      sendSseEvent("error", {
        message: errPayload.message,
      });
      return res.end();
    }
    return res.status(errPayload.status).json({
      message: errPayload.message,
    });
  }
}

/**
 * @description Controller to clear follow-up coach history for a report.
 */
async function clearCoachHistoryController(req, res) {
  try {
    const { interviewId } = req.params;
    if (!mongoose.isValidObjectId(interviewId)) {
      return res.status(400).json({ message: "Invalid interview report ID." });
    }

    const interviewReport = await interviewReportModel.findOneAndUpdate(
      { _id: interviewId, user: req.user.id },
      { $set: { coachMessages: [] } },
      { new: true },
    );

    if (!interviewReport) {
      return res.status(404).json({ message: "Interview report not found." });
    }

    return res.status(200).json({
      message: "Coach conversation cleared.",
      coachMessages: [],
    });
  } catch (error) {
    console.error("Error clearing coach history:", error);
    return res
      .status(500)
      .json({ message: "Failed to clear coach conversation." });
  }
}

/**
 * @description Return sample JD and profile text from temp.js for Demo Mode only.
 */
function getSampleInputController(req, res) {
  if (!req.user?.isDemo) {
    return res.status(403).json({
      message: "Sample input loader is only available in Demo Mode.",
    });
  }

  const combinedProfile = `${sampleResumeText.trim()}\n\n${sampleSelfDescription.trim()}`
    .slice(0, MAX_SELF_DESCRIPTION_CHARS)
    .trim();

  return res.status(200).json({
    jobDescription: sampleJobDescription.trim().slice(0, MAX_JOB_DESCRIPTION_CHARS),
    selfDescription: combinedProfile,
  });
}

module.exports = {
  generateInterviewReportController,
  getInterviewReportByIdController,
  deleteInterviewReportController,
  getAllInterviewReportsController,
  generateTailoredResumeController,
  generateResumePdfController,
  evaluateAnswerController,
  updateRoadmapProgressController,
  streamCoachController,
  clearCoachHistoryController,
  getSampleInputController,
};
