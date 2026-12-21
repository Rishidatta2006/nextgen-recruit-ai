import axios from 'axios';

/**
 * Centralized Axios instance.
 * API base URL is read from the VITE_API_BASE_URL environment variable.
 *
 * Development (Vite proxy):         VITE_API_BASE_URL=/api
 * Production  (.env.production):    VITE_API_BASE_URL=https://api.yourdomain.com
 *
 * Defaults to same-origin '/api' so Vite proxies to FastAPI in development.
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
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

