import api from './api';

export const codingService = {
  // Admin Endpoints
  createQuestion: async (data) => {
    const response = await api.post('/coding-questions', data);
    return response.data;
  },
  
  getQuestions: async () => {
    const response = await api.get('/coding-questions');
    return response.data;
  },

  getQuestion: async (id) => {
    const response = await api.get(`/coding-questions/${id}`);
    return response.data;
  },

  updateQuestion: async (id, data) => {
    const response = await api.put(`/coding-questions/${id}`, data);
    return response.data;
  },

  deleteQuestion: async (id) => {
    const response = await api.delete(`/coding-questions/${id}`);
    return response.data;
  },

  // Applicant Endpoints
  fetchAssignedQuestion: async () => {
    const response = await api.get('/coding-exam/question');
    return response.data;
  },

  submitCode: async (payload) => {
    const response = await api.post('/coding-exam/submit', payload);
    return response.data;
  },

  getSubmission: async (id) => {
    const response = await api.get(`/coding-exam/submission/${id}`);
    return response.data;
  }
};
