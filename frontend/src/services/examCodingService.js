import api from './api';

/**
 * examCodingService
 * -----------------
 * Thin API wrapper for the integrated coding exam endpoints.
 * All routes live under /exam prefix on the FastAPI backend.
 */
const examCodingService = {

  /**
   * GET /exam/{examId}/next-question
   * Fetch the next pending coding question for this exam session.
   * Returns a CodingQuestionPublic payload (no hidden test cases).
   */
  getNextQuestion: async (examId) => {
    const res = await api.get(`/exam/${examId}/next-question`);
    return res.data;
  },

  /**
   * POST /exam/run-code
   * Run code against a custom stdin without submitting.
   * Powers the "Run ▶" button.
   */
  runCode: async ({ code, language, custom_input = '' }) => {
    const res = await api.post('/exam/run-code', { code, language, custom_input });
    return res.data;
  },

  /**
   * POST /exam/submit-code
   * Submit code for evaluation against hidden test cases.
   * Returns score, pass/fail per test, and a has_next_question flag.
   */
  submitCode: async ({ exam_id, question_id, code, language }) => {
    const res = await api.post('/exam/submit-code', { exam_id, question_id, code, language });
    return res.data;
  },

  /**
   * POST /exam/{examId}/next
   * Signal that candidate is ready to advance to the next coding question.
   * Returns { has_next, message, question }.
   */
  advanceQuestion: async (examId) => {
    const res = await api.post(`/exam/${examId}/next`);
    return res.data;
  },
};

export default examCodingService;
