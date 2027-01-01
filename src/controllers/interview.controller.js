const mongoose = require("mongoose");
const pdfParse = require("pdf-parse");
const {
  generateInterviewReport,
  generateResumePdf,
} = require("../services/ai.service");
const interviewReportModel = require("../models/interviewReport.model");
const {
  MAX_JOB_DESCRIPTION_CHARS,
  MAX_SELF_DESCRIPTION_CHARS,
  MAX_RESUME_TEXT_CHARS,
  MAX_RESUME_PAGES,
  sanitizeText,
  sanitizeWithLimit,
} = require("../utils/textSanitizer");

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
    });

    return res.status(201).json({
      message: "Interview Report generated successfully",
      interviewReport,
    });
  } catch (error) {
    console.error("Error generating interview report:", error);
    return res.status(502).json({
      message:
        "Failed to generate interview report. The AI service may be busy—please try again.",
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

    const deletedReport = await interviewReportModel.findOneAndDelete({
      _id: interviewId,
      user: req.user.id,
    });

    if (!deletedReport) {
      return res.status(404).json({
        message: "Interview report not found.",
      });
    }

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
        "-resume -selfDescription -jobDescription -__v -technicalQuestions -behavioralQuestions -skillGaps -preparationPlan -scoreBreakdown",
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

/**
 * @description Controller to generate resume PDF based on user self description, resume content and job description.
 */
async function generateResumePdfController(req, res) {
  try {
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

    const pdfBuffer = await generateResumePdf({
      resume,
      jobDescription,
      selfDescription,
    });

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename=resume_${interviewReportId}.pdf`,
    });

    return res.send(pdfBuffer);
  } catch (error) {
    console.error("Error generating resume PDF:", error);
    return res.status(502).json({
      message: "Failed to generate resume PDF. Please try again.",
    });
  }
}

module.exports = {
  generateInterviewReportController,
  getInterviewReportByIdController,
  deleteInterviewReportController,
  getAllInterviewReportsController,
  generateResumePdfController,
};
