import axios from 'axios'

export const API_ORIGIN = import.meta.env.VITE_API_URL || 'http://localhost:5000'

const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
})

export default api
