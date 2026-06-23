import axios from 'axios';

/**
 * Centralized Axios instance.
 * API base URL is read from the VITE_API_BASE_URL environment variable.
 *
 * Development (.env.development):   VITE_API_BASE_URL=http://127.0.0.1:8000
 * Production  (.env.production):    VITE_API_BASE_URL=https://api.yourdomain.com
 *
 * Falls back to http://127.0.0.1:8000 if the variable is not set (dev convenience only).
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
}, (error) => {
  return Promise.reject(error);
});

export default api;

