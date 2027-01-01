const express = require("express");
const authMiddleware = require("../middlewares/auth.middleware");
const interviewController = require("../controllers/interview.controller");
const upload = require("../middlewares/file.middleware");
const {
  reportGenerationRateLimiter,
  aiInteractiveRateLimiter,
} = require("../middlewares/rateLimit.middleware");

const interviewRouter = express.Router();

/**
 * @route POST /api/interview
 * @description Generate new interview report on the basis of user self description, resume, and job description
 * @access Private
 */
interviewRouter.post(
  "/",
  authMiddleware.authUser,
  reportGenerationRateLimiter,
  upload.single("resume"),
  interviewController.generateInterviewReportController,
);

/**
 * @route GET /api/interview/report/:interviewId
 * @description Get interview report by interviewId
 * @access Private
 */
interviewRouter.get(
  "/report/:interviewId",
  authMiddleware.authUser,
  interviewController.getInterviewReportByIdController,
);

/**
 * @route DELETE /api/interview/report/:interviewId
 * @description Delete an interview report and its stored resume/self-description by interviewId
 * @access Private
 */
interviewRouter.delete(
  "/report/:interviewId",
  authMiddleware.authUser,
  interviewController.deleteInterviewReportController,
);

/**
 * @route POST /api/interview/report/:interviewId/evaluate-answer
 * @description Evaluate candidate's practice answer for a specific question and update the tailored model answer
 * @access Private
 */
interviewRouter.post(
  "/report/:interviewId/evaluate-answer",
  authMiddleware.authUser,
  aiInteractiveRateLimiter,
  interviewController.evaluateAnswerController,
);

/**
 * @route PATCH /api/interview/report/:interviewId/roadmap-progress
 * @description Toggle task completion in the 7-day preparation roadmap
 * @access Private
 */
interviewRouter.patch(
  "/report/:interviewId/roadmap-progress",
  authMiddleware.authUser,
  interviewController.updateRoadmapProgressController,
);

/**
 * @route POST /api/interview/report/:interviewId/coach/stream
 * @description Stream follow-up coach reply via Server-Sent Events (SSE)
 * @access Private
 */
interviewRouter.post(
  "/report/:interviewId/coach/stream",
  authMiddleware.authUser,
  aiInteractiveRateLimiter,
  interviewController.streamCoachController,
);

/**
 * @route POST /api/interview/report/:interviewId/coach
 * @description Ask follow-up question to the grounded interview coach
 * @access Private
 */
interviewRouter.post(
  "/report/:interviewId/coach",
  authMiddleware.authUser,
  aiInteractiveRateLimiter,
  interviewController.askCoachController,
);

/**
 * @route DELETE /api/interview/report/:interviewId/coach
 * @description Clear follow-up coach conversation history for a report
 * @access Private
 */
interviewRouter.delete(
  "/report/:interviewId/coach",
  authMiddleware.authUser,
  interviewController.clearCoachHistoryController,
);

/**
 * @route GET /api/interview/
 * @description Get all interview reports of logged in user
 * @access Private
 */
interviewRouter.get(
  "/",
  authMiddleware.authUser,
  interviewController.getAllInterviewReportsController,
);

/**
 * @route POST /api/interview/resume/pdf/:interviewReportId
 * @description Generate resume PDF on the basis of user self description, resume content, and job description
 * @access Private
 */
interviewRouter.post(
  "/resume/pdf/:interviewReportId",
  authMiddleware.authUser,
  reportGenerationRateLimiter,
  interviewController.generateResumePdfController,
);

module.exports = interviewRouter;
