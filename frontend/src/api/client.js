import axios from 'axios';

const API_BASE = '/api';

const client = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Add auth token to requests
client.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle auth errors
client.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// Auth API
export const authAPI = {
  register: (data) => client.post('/v1/auth/register', data),
  login: (data) => client.post('/v1/auth/login', data),
  me: () => client.get('/v1/auth/me'),
  createApiKey: (name) => client.post('/v1/auth/api-keys', { name }),
  getApiKeys: () => client.get('/v1/auth/api-keys'),
  deleteApiKey: (keyId) => client.delete(`/v1/auth/api-keys/${keyId}`)
};

// Jobs API
export const jobsAPI = {
  create: (data) => client.post('/v1/jobs/video', data),
  list: (params) => client.get('/v1/jobs', { params }),
  get: (jobId) => client.get(`/v1/jobs/${jobId}`),
  retry: (jobId) => client.post(`/v1/jobs/${jobId}/retry`),
  cancel: (jobId) => client.post(`/v1/jobs/${jobId}/cancel`),
  getLogs: (jobId) => client.get(`/v1/jobs/${jobId}/logs`),
  getManifest: (jobId) => client.get(`/v1/jobs/${jobId}/manifest`),
  getQueueStats: () => client.get('/v1/jobs/queues/stats')
};

// Brands API
export const brandsAPI = {
  create: (data) => client.post('/v1/brands', data),
  list: (params) => client.get('/v1/brands', { params }),
  get: (brandId) => client.get(`/v1/brands/${brandId}`),
  update: (brandId, data) => client.put(`/v1/brands/${brandId}`, data),
  delete: (brandId) => client.delete(`/v1/brands/${brandId}`)
};

// Templates API
export const templatesAPI = {
  create: (data) => client.post('/v1/templates', data),
  list: (params) => client.get('/v1/templates', { params }),
  get: (id) => client.get(`/v1/templates/${id}`),
  update: (id, data) => client.put(`/v1/templates/${id}`, data),
  delete: (id) => client.delete(`/v1/templates/${id}`)
};

// Assets API
export const assetsAPI = {
  getUploadUrl: (data) => client.post('/v1/assets/upload-url', data),
  register: (data) => client.post('/v1/assets/register', data),
  list: (params) => client.get('/v1/assets', { params }),
  get: (assetId) => client.get(`/v1/assets/${assetId}`),
  getDownloadUrl: (assetId) => client.get(`/v1/assets/${assetId}/download`),
  delete: (assetId) => client.delete(`/v1/assets/${assetId}`)
};

// Agents API
export const agentsAPI = {
  productResearch: (data) => client.post('/v1/agents/product-research', data),
  competitorAnalysis: (data) => client.post('/v1/agents/competitor-analysis', data),
  adBrief: (data) => client.post('/v1/agents/ad-brief', data),
  shopifyStructure: (data) => client.post('/v1/agents/shopify-structure', data),
  getRun: (runId) => client.get(`/v1/agents/runs/${runId}`),
  listRuns: (params) => client.get('/v1/agents/runs', { params })
};

// Health API
export const healthAPI = {
  check: () => client.get('/health'),
  metrics: () => client.get('/metrics')
};

export default client;
